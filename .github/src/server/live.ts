import type { IncomingMessage, ServerResponse } from 'node:http';
import { isObject } from '../core/lib/path';
import { applyCommand, defaultDeps, viewFor, visibleMessage, type Deps, type Outcome } from '../core/table/reducer';
import type { Actor, Command, Presence, TableState, TableView } from '../core/table/types';
import type { InviteStore } from './invites';
import type { TableStore } from './tableStore';

export const GM_ACTOR: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
export const MAX_CONNECTIONS = 64;
const SAVE_DEBOUNCE_MS = 400;
const HEARTBEAT_MS = 20_000;
const RATE_WINDOW_MS = 1000;
const RATE_MAX = 25; // comandos por jogador por segundo (o cliente envia ≤10 movimentos/s)

interface Connection {
  actor: Actor;
  res: ServerResponse;
}

export type CommandResult = { ok: true } | { ok: false; error: string; status: number };

export interface LiveInfo {
  open: boolean;
  campaignId: string | null;
  campaignName: string;
  sharing: boolean;
  presence: Presence[];
  saveError: string | null;
}

/**
 * A mesa ao vivo. O servidor é a autoridade: valida cada comando, rola os dados, e envia a cada
 * ligação apenas a vista a que tem direito (viewFor). Nada escondido sai daqui para os jogadores.
 */
export class LiveTable {
  private table: TableState | null = null;
  campaignName = '';
  sharing = false;
  saveError: string | null = null;
  private readonly connections = new Set<Connection>();
  private readonly hits = new Map<string, number[]>();
  /** Última cena enviada a cada ligação: só se reenvia quando a vista dessa ligação mudou de facto. */
  private readonly lastScene = new WeakMap<Connection, string>();
  private saveTimer: NodeJS.Timeout | undefined;
  private heartbeat: NodeJS.Timeout | undefined;
  private dirty = false;

  constructor(
    private readonly tables: TableStore,
    private readonly invites: InviteStore,
    private readonly deps: Deps = defaultDeps,
  ) {}

  start(): void {
    this.heartbeat ??= setInterval(() => this.broadcastRaw(': ping\n\n'), HEARTBEAT_MS);
    this.heartbeat.unref();
  }

  get isOpen(): boolean {
    return this.table !== null;
  }
  get campaignId(): string | null {
    return this.table?.campaignId ?? null;
  }
  get connectionCount(): number {
    return this.connections.size;
  }

  info(): LiveInfo {
    return { open: this.isOpen, campaignId: this.campaignId, campaignName: this.campaignName, sharing: this.sharing, presence: this.presence(), saveError: this.saveError };
  }

  presence(): Presence[] {
    const online = new Set([...this.connections].map((c) => c.actor.id));
    return this.invites.list().map((i) => ({ id: i.id, name: i.name, online: online.has(i.id) }));
  }

  async open(campaignId: string, campaignName: string): Promise<void> {
    await this.flush();
    this.table = await this.tables.load(campaignId); // pode falhar (ficheiro danificado): nesse caso a mesa anterior mantém-se
    this.campaignName = campaignName;
    this.saveError = null;
    this.broadcastHello();
  }

  async close(): Promise<void> {
    await this.flush();
    this.table = null;
    this.broadcastHello();
  }

  setSharing(enabled: boolean): void {
    this.sharing = enabled;
    if (!enabled) {
      for (const connection of [...this.connections]) {
        if (connection.actor.role !== 'player') continue;
        this.send(connection, 'closed', { reason: 'O mestre fechou o acesso dos jogadores.' });
        connection.res.end();
        this.connections.delete(connection);
      }
    }
    this.broadcastPresence();
  }

  /** Corta já as ligações abertas de um jogador (convite revogado). A ficha dele não é tocada. */
  dropPlayer(playerId: string): void {
    for (const connection of [...this.connections]) {
      if (connection.actor.role !== 'player' || connection.actor.id !== playerId) continue;
      this.send(connection, 'closed', { reason: 'O teu convite foi revogado pelo mestre.' });
      connection.res.end();
      this.connections.delete(connection);
    }
    this.broadcastPresence();
  }

  async shutdown(): Promise<void> {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const connection of this.connections) connection.res.end();
    this.connections.clear();
    await this.flush();
  }

  /** Abre um fluxo SSE para esta ligação. Devolve false se já há ligações a mais. */
  connect(actor: Actor, req: IncomingMessage, res: ServerResponse): boolean {
    if (this.connections.size >= MAX_CONNECTIONS) return false;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    res.write('retry: 3000\n\n');
    const connection: Connection = { actor, res };
    this.connections.add(connection);
    this.send(connection, 'hello', this.hello(actor));
    this.lastScene.set(connection, JSON.stringify(this.scenePayload(actor)));
    req.on('close', () => {
      this.connections.delete(connection);
      this.broadcastPresence();
    });
    this.broadcastPresence();
    return true;
  }

  command(actor: Actor, command: unknown): CommandResult {
    if (!this.table) return { ok: false, error: 'A mesa não está aberta.', status: 409 };
    if (!isObject(command) || typeof command.type !== 'string') return { ok: false, error: 'Comando inválido.', status: 400 };
    if (actor.role === 'player') {
      if (!this.sharing) return { ok: false, error: 'O mestre fechou o acesso dos jogadores.', status: 403 };
      if (!this.allow(actor.id)) return { ok: false, error: 'Estás a enviar comandos depressa demais.', status: 429 };
    }
    const outcome = applyCommand(this.table, actor, command as unknown as Command, this.deps);
    if (!outcome.ok) return { ok: false, error: outcome.error, status: 422 };
    this.table = outcome.state;
    this.fanOut(outcome, (command as { type: string }).type);
    this.dirty = true;
    this.scheduleSave();
    return { ok: true };
  }

  async flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    if (!this.table || !this.dirty) return;
    this.dirty = false;
    try {
      await this.tables.save(this.table);
      this.saveError = null;
    } catch (error) {
      this.dirty = true;
      this.saveError = `Não consegui guardar a mesa: ${(error as Error).message}`;
      console.error('[mesa]', this.saveError);
    }
  }

  // ---- interno ----------------------------------------------------------------
  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DEBOUNCE_MS);
    this.saveTimer.unref();
  }

  private allow(id: string): boolean {
    const now = Date.now();
    const recent = (this.hits.get(id) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= RATE_MAX) {
      this.hits.set(id, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(id, recent);
    return true;
  }

  private view(actor: Actor): TableView | null {
    return this.table ? viewFor(this.table, actor) : null;
  }

  private hello(actor: Actor) {
    return { you: { id: actor.id, name: actor.name, role: actor.role }, tableOpen: this.isOpen, campaignName: this.campaignName, view: this.view(actor), presence: this.presence() };
  }

  private scenePayload(actor: Actor) {
    const view = this.view(actor);
    if (!view) return null;
    return view.kind === 'gm' ? { scenes: view.table.scenes, activeSceneId: view.table.activeSceneId } : { scene: view.scene, activeSceneId: view.activeSceneId };
  }

  private fanOut(outcome: Extract<Outcome, { ok: true }>, type: string): void {
    for (const connection of this.connections) {
      if (outcome.scenes) {
        const payload = this.scenePayload(connection.actor);
        const key = JSON.stringify(payload);
        if (payload && this.lastScene.get(connection) !== key) {
          this.lastScene.set(connection, key);
          this.send(connection, 'scene', payload);
        }
      }
      if (outcome.message && visibleMessage(outcome.message, connection.actor)) this.send(connection, 'chat', { message: outcome.message });
      for (const extra of outcome.extra ?? []) if (visibleMessage(extra, connection.actor)) this.send(connection, 'chat', { message: extra });
      if (outcome.sheetsChanged && this.table) {
        // O mestre recebe todas as fichas e o que mudou (para atualizar a campanha); cada jogador só as suas.
        const view = viewFor(this.table, connection.actor);
        if (view.kind === 'gm') this.send(connection, 'sheet', { sheets: view.table.sheets ?? [], sheetSystem: view.table.sheetSystem ?? [], sheetDice: view.table.sheetDice ?? '1d20', sheetLimits: view.table.sheetLimits ?? {}, saves: view.table.saves ?? {}, event: outcome.sheet ?? outcome.sheets?.[0] ?? null, ...(outcome.sheets ? { events: outcome.sheets } : {}) });
        else this.send(connection, 'sheet', { sheets: view.sheets, others: view.others, sheetSystem: view.sheetSystem, sheetDice: view.sheetDice, sheetLimits: view.sheetLimits, event: null });
      }
      if (outcome.roundChanged && this.table) {
        const view = viewFor(this.table, connection.actor);
        this.send(connection, 'round', { round: view.kind === 'gm' ? { ...(view.table.round ?? {}), currentId: view.table.round?.active ? view.table.round.order[view.table.round.current]?.id ?? null : null } : view.round });
      }
      if (outcome.docsChanged && this.table) {
        const view = viewFor(this.table, connection.actor);
        this.send(connection, 'docs', view.kind === 'gm' ? { docs: view.table.docs ?? [], spotlight: view.table.spotlight ?? null } : { docs: view.docs, spotlight: view.spotlight });
      }
      if (type === 'chat.clear') this.send(connection, 'chat-cleared', {});
    }
  }

  private broadcastHello(): void {
    for (const connection of this.connections) {
      this.send(connection, 'hello', this.hello(connection.actor));
      this.lastScene.set(connection, JSON.stringify(this.scenePayload(connection.actor)));
    }
  }
  private broadcastPresence(): void {
    const presence = this.presence();
    for (const connection of this.connections) this.send(connection, 'presence', { presence });
  }
  private broadcastRaw(chunk: string): void {
    for (const connection of [...this.connections]) {
      try {
        connection.res.write(chunk);
      } catch {
        this.connections.delete(connection);
      }
    }
  }
  private send(connection: Connection, event: string, data: unknown): void {
    try {
      connection.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      this.connections.delete(connection);
    }
  }
}
