import { newRandomId } from '../lib/id';
import { rollDice, formatRoll, type RollOutcome } from './dice';
import { effectiveMax, modifiersOf, movementOf } from './conditions';
import { clampCharacter, cleanLimits } from './limits';
import { advanceRound, applyDamage, cleanOrder, roundView } from './rounds';
import { playerOwnsToken } from './ownership';
import { sheetValue } from './rolls';
import { applyPatch, checkPatch, cleanDice, cleanPatch, describePatch, publicSheet, sanitizeCollections, SHEET_LIMITS, systemNames } from './sheets';
import { AMBIENT_EFFECTS, BURST_EFFECTS } from './types';
import { SHEET_TABS, GM_OWNER } from './types';
import { cleanTables, lookup, shouldTrigger, type ChanceTable } from './chance';
import type { Actor, ChatMessage, Command, RoundEntry, Scene, Sheet, SheetCollection, SheetEvent, SheetPatch, SheetSave, TableState, TableView, Token, TokenBar } from './types';

export const MAX_LAYERS = 200;
/** Aceita só camadas bem formadas (a imagem tem de ser um ficheiro que o servidor guardou). */
export function cleanLayers(raw: unknown): import('./types').SceneLayer[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: import('./types').SceneLayer[] = [];
  for (const l of raw.slice(0, MAX_LAYERS)) {
    if (!l || typeof l !== 'object') continue;
    const v = l as Record<string, unknown>;
    if (typeof v.id !== 'string' || !v.id || seen.has(v.id) || !ASSET.test(String(v.asset))) continue;
    if (!isNum(v.x) || !isNum(v.y) || !isNum(v.width) || !isNum(v.height) || v.width < 1 || v.height < 1 || v.width > 40000 || v.height > 40000) continue;
    seen.add(v.id);
    out.push({ id: v.id.slice(0, 60), name: String(v.name ?? 'Camada').slice(0, 80), asset: String(v.asset), x: Math.round(v.x), y: Math.round(v.y), width: Math.round(v.width), height: Math.round(v.height), visible: v.visible !== false, opacity: isNum(v.opacity) ? clamp(v.opacity, 0, 1) : 1 });
  }
  return out;
}

export const LIMITS = { scenes: 50, tokensPerScene: 300, chat: 500, name: 60, text: 1000, owners: 20 } as const;
/** Pontos de restauro: no máximo por personagem, e de quanto em quanto tempo o programa guarda um sozinho. */
/** Cada alteração guarda um ponto automático; os automáticos apagam-se sozinhos passados 30 minutos. Os guardados à mão pelo mestre ficam. */
export const SAVE_LIMITS = { perCharacter: 100, autoKeepMs: 30 * 60 * 1000 } as const;
const COLOR = /^#[0-9a-f]{6}$/i;
const ASSET = /^[a-f0-9]{16,64}\.(png|jpg|webp|gif)$/;

export interface Deps {
  now(): Date;
  id(prefix: string): string;
  roll(expr: string): RollOutcome;
}
export const defaultDeps: Deps = { now: () => new Date(), id: newRandomId, roll: (expr) => rollDice(expr) };

export type Outcome =
  | {
      ok: true;
      state: TableState;
      /** os cenários mudaram (re-enviar a cena) */
      scenes: boolean;
      message?: ChatMessage;
      /** mensagens extra (ex.: o resultado de uma tabela de acaso que disparou) */
      extra?: ChatMessage[];
      /** as fichas mudaram (re-enviar a cada um as suas) */
      sheetsChanged?: boolean;
      /** o que mudou, para o mestre atualizar a campanha */
      sheet?: SheetEvent;
      /** várias fichas mudaram de uma vez (modo ronda) */
      sheets?: SheetEvent[];
      /** a ronda mudou (re-enviar a todos) */
      roundChanged?: boolean;
      /** os documentos ou o que se mostra mudaram */
      docsChanged?: boolean;
    }
  | { ok: false; error: string };

export function emptyTable(campaignId: string): TableState {
  return { version: 1, campaignId, scenes: [], activeSceneId: null, chat: [], sheets: [], sheetSystem: [], sheetDice: '1d20', sheetLimits: {}, saves: {} };
}

const fail = (error: string): Outcome => ({ ok: false, error });
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function mapScene(state: TableState, sceneId: string, fn: (scene: Scene) => Scene | string): Outcome {
  const index = state.scenes.findIndex((s) => s.id === sceneId);
  if (index < 0) return fail('Essa cena não existe.');
  const next = fn(state.scenes[index]!);
  if (typeof next === 'string') return fail(next);
  return { ok: true, scenes: true, state: { ...state, scenes: state.scenes.map((s, i) => (i === index ? next : s)) } };
}

function sanitizeToken(raw: Record<string, unknown>, scene: Scene, base?: Token): Token | string {
  const name = raw.name !== undefined ? text(raw.name, LIMITS.name) : base?.name ?? '';
  if (!name) return 'O token precisa de um nome.';
  const owners = raw.owners !== undefined ? (Array.isArray(raw.owners) ? raw.owners.filter((o): o is string => typeof o === 'string').slice(0, LIMITS.owners) : []) : base?.owners ?? [];
  return {
    id: base?.id ?? '',
    name,
    x: isNum(raw.x) ? clamp(raw.x, 0, scene.width) : base?.x ?? scene.width / 2,
    y: isNum(raw.y) ? clamp(raw.y, 0, scene.height) : base?.y ?? scene.height / 2,
    size: isNum(raw.size) ? clamp(raw.size, 0.25, 10) : base?.size ?? 1,
    color: typeof raw.color === 'string' && COLOR.test(raw.color) ? raw.color.toLowerCase() : base?.color ?? '#c0392b',
    hidden: typeof raw.hidden === 'boolean' ? raw.hidden : base?.hidden ?? false,
    owners,
    ...extras(raw, base),
  };
}

/** Imagem, ficha ligada e barras: campos opcionais que só existem quando têm valor. */
function extras(raw: Record<string, unknown>, base?: Token): Partial<Token> {
  const out: Partial<Token> = {};
  const image = raw.image === undefined ? base?.image : raw.image === null ? undefined : ASSET.test(String(raw.image)) ? String(raw.image) : base?.image;
  if (image) out.image = image;
  const shape = raw.shape === 'figure' || raw.shape === 'circle' ? raw.shape : base?.shape;
  if (shape === 'figure') out.shape = 'figure';
  const characterId = raw.characterId === undefined ? base?.characterId : raw.characterId === null ? undefined : text(raw.characterId, 60) || undefined;
  if (characterId) out.characterId = characterId;
  const showBars = typeof raw.showBars === 'boolean' ? raw.showBars : base?.showBars;
  if (showBars === false) out.showBars = false;
  if (base?.bars && characterId === base.characterId) out.bars = base.bars; // recalculadas logo a seguir
  const movement = raw.movement === undefined ? base?.movement : raw.movement === null ? undefined : isNum(raw.movement) ? clamp(Math.round(raw.movement * 2) / 2, 0, 1000) : base?.movement;
  if (movement !== undefined) out.movement = movement;
  const off = typeof raw.off === 'boolean' ? raw.off : base?.off;
  if (off) out.off = true;
  const npcId = raw.npcId === undefined ? base?.npcId : raw.npcId === null ? undefined : text(raw.npcId, 60) || undefined;
  if (npcId) out.npcId = npcId;
  if (base?.origin) out.origin = base.origin;
  if (base?.reach !== undefined) out.reach = base.reach; // recalculado logo a seguir
  return out;
}


const cellOf = (fog: { size: number }, x: number, y: number): string => `${Math.floor(x / fog.size)},${Math.floor(y / fog.size)}`;
const FOG_CELLS = 40000;

/** Revela as células à volta de um ponto (visão de um token de jogador). */
function revealAround(fog: import('./types').SceneFog, x: number, y: number): import('./types').SceneFog {
  if (!fog.on || fog.vision <= 0) return fog;
  const cx = Math.floor(x / fog.size);
  const cy = Math.floor(y / fog.size);
  const set = new Set(fog.cells);
  const r = fog.vision;
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      if (dx * dx + dy * dy <= r * r + r && cx + dx >= 0 && cy + dy >= 0) set.add(`${cx + dx},${cy + dy}`);
    }
  }
  return set.size === fog.cells.length || set.size > FOG_CELLS ? fog : { ...fog, cells: [...set] };
}

/** Cria o token de um personagem/NPC na cena se ainda não existir (escondido, olho fechado). */
function ensureTokens(scene: Scene, items: Array<{ characterId?: string; npcId?: string; name: string; image?: string | null; color?: string }>, owners: Record<string, string | undefined>, deps: Deps): Scene {
  let tokens = scene.tokens;
  let n = 0;
  for (const item of items) {
    if (tokens.length >= LIMITS.tokensPerScene) break;
    const has = tokens.some((t) => (item.characterId && t.characterId === item.characterId) || (item.npcId && t.npcId === item.npcId));
    if (has) continue;
    const name = text(item.name, LIMITS.name) || 'Token';
    const spot = 1 + n++;
    const owner = item.characterId ? owners[item.characterId] : undefined;
    const token: Token = {
      id: deps.id('tok'),
      name,
      x: clamp(scene.grid.size * (1.5 + spot), 0, scene.width),
      y: clamp(scene.grid.size * 1.5, 0, scene.height),
      size: 1,
      color: item.color && COLOR.test(item.color) ? item.color.toLowerCase() : owner ? '#2e86c1' : '#c0392b',
      hidden: true,
      off: true,
      owners: owner ? [owner] : [],
      ...(item.image && ASSET.test(item.image) ? { image: item.image } : {}),
      ...(item.characterId ? { characterId: item.characterId } : {}),
      ...(item.npcId ? { npcId: item.npcId } : {}),
    };
    token.origin = { x: token.x, y: token.y };
    tokens = [...tokens, token];
  }
  return tokens === scene.tokens ? scene : { ...scene, tokens };
}

/** Barras de um token: um recurso da ficha com máximo (vida, stamina, foco…) vira uma barra. */
export function barsOf(sheet: Sheet | undefined, collections: readonly SheetCollection[] = [], limits?: import('./types').SheetLimits): TokenBar[] | undefined {
  const resources = sheet && Array.isArray(sheet.character.resources) ? (sheet.character.resources as Array<Record<string, unknown>>) : [];
  const mods = sheet ? modifiersOf(sheet.character, collections, limits) : undefined;
  const bars = resources
    .filter((r) => typeof r.name === 'string' && isNum(r.max) && r.max > 0)
    .map((r) => ({ label: String(r.name).slice(0, 30), max: mods ? effectiveMax(String(r.name), r.max as number, mods) : (r.max as number), current: isNum(r.current) ? Math.max(0, r.current) : 0 }))
    .filter((b) => b.max > 0)
    .slice(0, 4)
    .map((b) => ({ label: b.label, current: Math.min(b.current, b.max), max: b.max }));
  return bars.length ? bars : undefined;
}

/** Mantém as barras dos tokens ligados a fichas em dia (o servidor é quem decide, os jogadores só leem). */
function syncBars(state: TableState): TableState {
  let changed = false;
  const scenes = state.scenes.map((scene) => {
    let touched = false;
    const tokens = scene.tokens.map((t) => {
      if (!t.characterId && !t.bars && t.reach === undefined && t.movement === undefined) return t;
      const sheet = t.characterId ? sheetsOf(state).find((s) => s.characterId === t.characterId) : undefined;
      const bars = t.characterId ? barsOf(sheet, state.sheetSystem ?? [], state.sheetLimits) : undefined;
      // Movimento por turno em casas: o do mestre (no token) ou o da ficha com as condições; sem nenhum, não há limite.
      const cells = isNum(t.movement) ? t.movement : sheet ? movementOf(sheet.character, state.sheetSystem ?? [], state.sheetLimits) : undefined;
      const reach = cells === undefined ? undefined : cells * scene.grid.size;
      if (JSON.stringify(bars) === JSON.stringify(t.bars) && reach === t.reach) return t;
      touched = true;
      const { bars: _old, reach: _oldReach, ...rest } = t;
      return { ...rest, ...(bars ? { bars } : {}), ...(reach !== undefined ? { reach } : {}) };
    });
    if (!touched) return scene;
    changed = true;
    return { ...scene, tokens };
  });
  return changed ? { ...state, scenes } : state;
}

const sheetsOf = (state: TableState): Sheet[] => state.sheets ?? [];

/** Guarda os valores de uma ficha como ponto de restauro (os mais antigos automáticos saem primeiro quando enche). */
function addSave(state: TableState, characterId: string, character: Record<string, unknown>, label: string, kind: SheetSave['kind'], deps: Deps): TableState {
  const list = [...(state.saves?.[characterId] ?? [])];
  list.push({ id: deps.id('sav'), at: deps.now().toISOString(), label: label.slice(0, LIMITS.name), kind, character: JSON.parse(JSON.stringify(character)) as Record<string, unknown> });
  while (list.length > SAVE_LIMITS.perCharacter) {
    const auto = list.findIndex((s) => s.kind === 'auto');
    list.splice(auto >= 0 ? auto : 0, 1);
  }
  return { ...state, saves: { ...(state.saves ?? {}), [characterId]: list } };
}

/** Antes de cada alteração à ficha guarda os valores de antes (ponto automático). Não guarda se nada mudou. */
function autoSaveBefore(state: TableState, sheet: Sheet, deps: Deps, label = 'Antes de uma alteração'): TableState {
  return addSave(state, sheet.characterId, sheet.character, label, 'auto', deps);
}

const clampedPublish = (character: Record<string, unknown>, sheet: Sheet, state: TableState) => clampCharacter({ ...character, id: sheet.characterId }, state.sheetSystem, state.sheetLimits);
/** O mestre alterou a ficha: guarda o estado anterior (só se algo mudou). */
function publishSave(state: TableState, sheet: Sheet, next: Record<string, unknown>, deps: Deps): TableState {
  return JSON.stringify(next) === JSON.stringify(sheet.character) ? state : autoSaveBefore(state, sheet, deps, 'Antes de uma alteração do mestre');
}

/** Apaga os pontos automáticos com mais de 30 minutos. */
export function pruneSaves(state: TableState, now: Date): TableState {
  if (!state.saves) return state;
  const limit = now.getTime() - SAVE_LIMITS.autoKeepMs;
  let changed = false;
  const saves: Record<string, SheetSave[]> = {};
  for (const [id, list] of Object.entries(state.saves)) {
    const kept = list.filter((x) => x.kind !== 'auto' || new Date(x.at).getTime() >= limit);
    if (kept.length !== list.length) changed = true;
    saves[id] = kept;
  }
  return changed ? { ...state, saves } : state;
}

/** Move o dono dos tokens de um personagem: tira o jogador anterior e põe o novo (se houver). */
function retargetOwners(state: TableState, characterId: string, from: string | undefined, to: string | undefined): TableState {
  let changed = false;
  const scenes = state.scenes.map((scene) => {
    let touched = false;
    const tokens = scene.tokens.map((t) => {
      if (t.characterId !== characterId) return t;
      const owners = [...t.owners.filter((o) => o !== from), ...(to && !t.owners.includes(to) ? [to] : [])];
      if (owners.length === t.owners.length && owners.every((o, i) => o === t.owners[i])) return t;
      touched = true;
      return { ...t, owners };
    });
    if (!touched) return scene;
    changed = true;
    return { ...scene, tokens };
  });
  return changed ? { ...state, scenes } : state;
}

/** Aviso só para o mestre (aparece na conversa dele e como notificação). */
function notice(deps: Deps, textValue: string): ChatMessage {
  return { id: deps.id('msg'), at: deps.now().toISOString(), kind: 'notice', from: { id: 'server', name: 'Fichas', role: 'server' }, to: 'gm', text: textValue.slice(0, LIMITS.text) };
}

/** Mensagem do modo ronda (para todos; o mestre pode restringir). */
/** Rola uma tabela de acaso e devolve a mensagem com o resultado (nada se o dado for inválido). */
function chanceMessage(state: TableState, table: ChanceTable, deps: Deps): ChatMessage | null {
  const outcome = deps.roll(table.dice);
  if (!outcome.ok) return null;
  const total = outcome.result.total;
  const entry = lookup(table, total);
  let what = 'sem resultado para este valor';
  if (entry) {
    const named = entry.ref ? (state.sheetSystem ?? []).flatMap((col) => col.entries).find((e) => e.id === entry.ref)?.name : undefined;
    what = named && !entry.text.toLowerCase().includes(named.toLowerCase()) ? `${named} — ${entry.text}` : entry.text;
  }
  return { id: deps.id('msg'), at: deps.now().toISOString(), kind: 'notice', from: { id: 'server', name: table.name, role: 'server' }, to: table.secret ? 'gm' : 'all', text: `${table.dice} = ${total} → ${what}`.slice(0, LIMITS.text) };
}

function roundMessage(deps: Deps): ChatMessage {
  return { id: deps.id('msg'), at: deps.now().toISOString(), kind: 'notice', from: { id: 'server', name: 'Ronda', role: 'server' }, to: 'all', text: '' };
}

function replaceSheet(state: TableState, sheet: Sheet): TableState {
  return { ...state, sheets: sheetsOf(state).map((s) => (s.characterId === sheet.characterId ? sheet : s)) };
}

function push(state: TableState, message: ChatMessage): TableState {
  return { ...state, chat: [...state.chat, message].slice(-LIMITS.chat) };
}

/** Aplica um comando verificando as permissões de quem o envia. Função pura: não altera `state`. */
function pruneOutcome(o: Outcome, deps: Deps): Outcome {
  return o.ok ? { ...o, state: pruneSaves(o.state, deps.now()) } : o;
}

export function applyCommand(state: TableState, actor: Actor, command: Command, deps: Deps = defaultDeps): Outcome {
  const outcome = pruneOutcome(applyOne(pruneSaves(state, deps.now()), actor, command, deps), deps);
  if (!outcome.ok || !(outcome.sheetsChanged || command.type.startsWith('token.') || command.type.startsWith('scene.'))) return outcome;
  const synced = syncBars(outcome.state);
  return synced === outcome.state ? outcome : { ...outcome, state: synced, scenes: true };
}

function applyOne(state: TableState, actor: Actor, command: Command, deps: Deps): Outcome {
  const gm = actor.role === 'gm';
  const needGm = (): Outcome => fail('Só o mestre pode fazer isto.');
  const c = command as Record<string, any>;

  switch (command.type) {
    case 'chat.say':
    case 'dice.roll': {
      const to = c.to === 'gm' ? 'gm' : 'all';
      const base = { id: deps.id('msg'), at: deps.now().toISOString(), from: { id: actor.id, name: actor.name, role: actor.role }, to } as const;
      let message: ChatMessage;
      if (command.type === 'chat.say') {
        const body = text(command.text, LIMITS.text);
        if (!body) return fail('Mensagem vazia.');
        message = { ...base, kind: 'say', text: body };
      } else {
        const outcome = deps.roll(String(command.expr ?? ''));
        if (!outcome.ok) return fail(outcome.error);
        const label = text(c.label, 60);
        message = { ...base, kind: 'roll', text: label ? `${label}: ${formatRoll(outcome.result)}` : formatRoll(outcome.result), roll: outcome.result };
      }
      let next = push(state, message);
      const extra: ChatMessage[] = [];
      // Tabelas de acaso que disparam sozinhas (Wild/Chaos Magic): por chance ou por dado natural.
      if (message.kind === 'roll' && message.roll) {
        const label = text(c.label, 60);
        let fired = 0;
        for (const table of state.chance ?? []) {
          if (fired >= 3) break;
          if (!shouldTrigger(table, message.roll, label, typeof c.ref === 'string' ? c.ref : undefined, () => { const r = deps.roll('1d100'); return r.ok ? r.result.total : 101; })) continue;
          const result = chanceMessage(state, table, deps);
          if (!result) continue;
          fired++;
          extra.push(result);
          next = push(next, result);
        }
      }
      return { ok: true, scenes: false, state: next, message, ...(extra.length ? { extra } : {}) };
    }
    case 'doc.add': {
      if (!gm) return needGm();
      const title = text(c.title, LIMITS.name) || 'Documento';
      const pages = (Array.isArray(c.pages) ? c.pages : []).filter((p): p is string => typeof p === 'string' && ASSET.test(p)).slice(0, 60);
      if (pages.length === 0) return fail('O documento precisa de pelo menos uma página (imagem).');
      if ((state.docs ?? []).length >= 100) return fail('No máximo 100 documentos.');
      return { ok: true, scenes: false, docsChanged: true, state: { ...state, docs: [...(state.docs ?? []), { id: deps.id('doc'), title, pages, holder: null }] } };
    }
    case 'doc.remove': {
      if (!gm) return needGm();
      const docs = (state.docs ?? []).filter((d) => d.id !== c.docId);
      return { ok: true, scenes: false, docsChanged: true, state: { ...state, docs, spotlight: state.spotlight === c.docId ? null : state.spotlight ?? null } };
    }
    case 'doc.give': {
      if (!gm) return needGm();
      const doc = (state.docs ?? []).find((d) => d.id === c.docId);
      if (!doc) return fail('Esse documento não existe.');
      const holder = typeof c.playerId === 'string' && c.playerId ? c.playerId.slice(0, 80) : null;
      return { ok: true, scenes: false, docsChanged: true, state: { ...state, docs: (state.docs ?? []).map((d) => (d.id === doc.id ? { ...d, holder } : d)) } };
    }
    case 'doc.show': {
      const doc = (state.docs ?? []).find((d) => d.id === c.docId);
      if (!doc) return fail('Esse documento não existe.');
      if (!gm && doc.holder !== actor.id) return fail('Só quem tem o documento o pode mostrar.');
      const message: ChatMessage = { ...roundMessage(deps), from: { id: 'server', name: 'Documentos', role: 'server' }, text: `${actor.name} mostra «${doc.title}».` };
      return { ok: true, scenes: false, docsChanged: true, message, state: push({ ...state, spotlight: doc.id }, message) };
    }
    case 'doc.hide': {
      const doc = (state.docs ?? []).find((d) => d.id === state.spotlight);
      if (!state.spotlight) return fail('Não há nada a ser mostrado.');
      if (!gm && doc?.holder !== actor.id) return fail('Só quem mostra o documento o pode esconder.');
      return { ok: true, scenes: false, docsChanged: true, state: { ...state, spotlight: null } };
    }
    case 'round.config': {
      if (!gm) return needGm();
      const order = cleanOrder(c.order);
      const prev = state.round;
      const currentId = prev?.order[prev.current]?.id;
      const found = currentId ? order.findIndex((e) => e.id === currentId) : -1;
      const round = { active: prev?.active === true && order.length > 0, number: prev?.number ?? 1, order, current: found >= 0 ? found : 0 };
      return { ok: true, scenes: false, roundChanged: true, state: { ...state, round } };
    }
    case 'round.stop': {
      if (!gm) return needGm();
      if (!state.round?.active) return fail('O modo ronda já está desligado.');
      const message: ChatMessage = { ...roundMessage(deps), text: 'O modo ronda terminou.' };
      return { ok: true, scenes: false, roundChanged: true, message, state: push({ ...state, round: { ...state.round, active: false } }, message) };
    }
    case 'round.start':
    case 'round.next': {
      const round = state.round;
      if (command.type === 'round.start') {
        if (!gm) return needGm();
      } else {
        if (!round?.active) return fail('O modo ronda não está ligado.');
        const cur = round.order[round.current];
        const mine = !!cur && actor.role === 'player' && ((!!cur.characterId && sheetsOf(state).some((s) => s.characterId === cur.characterId && s.playerId === actor.id)) || state.scenes.some((sc) => sc.tokens.some((t) => t.id === cur.tokenId && t.owners.includes(actor.id))));
        if (!gm && !mine) return fail('Só o mestre ou quem está a jogar pode passar a vez.');
      }
      const out = advanceRound(state, deps, command.type === 'round.start');
      if ('error' in out) return fail(out.error);
      const involvesHidden = !!state.round?.order.some((e) => e.hidden && (e.id === state.round?.order[out.state.round!.current]?.id || e.id === state.round?.order[state.round.current]?.id));
      const message: ChatMessage = { ...roundMessage(deps), to: involvesHidden ? 'gm' : 'all', text: out.text.slice(0, LIMITS.text) };
      const events: SheetEvent[] = out.touched.map((t) => ({ kind: 'patch' as const, characterId: t.characterId, playerId: t.playerId, patches: [{ path: ['resources'], value: t.character.resources ?? [] }, { path: ['conditions'], value: t.character.conditions ?? [] }] }));
      return { ok: true, scenes: true, sheetsChanged: out.touched.length > 0, roundChanged: true, message, ...(events.length ? { sheets: events } : {}), state: push(out.state, message) };
    }
    case 'round.roll': {
      const round = state.round;
      if (!round?.order.length) return fail('Não há ninguém na ordem de jogo.');
      const ownerOf = (e: RoundEntry): string | undefined => {
        const sheet = e.characterId ? sheetsOf(state).find((x) => x.characterId === e.characterId) : undefined;
        if (sheet) return sheet.playerId;
        for (const sc of state.scenes) for (const t of sc.tokens) if (t.id === e.tokenId && t.owners.length) return t.owners[0];
        return undefined;
      };
      const wanted = typeof c.entryId === 'string' ? c.entryId : undefined;
      let targets: RoundEntry[];
      if (gm) {
        // O mestre rola os monstros e NPCs; cada jogador rola o seu personagem (ou o mestre rola um à força, indicando-o).
        targets = wanted ? round.order.filter((e) => e.id === wanted) : round.order.filter((e) => !ownerOf(e));
        if (!targets.length) return fail(wanted ? 'Essa entrada não existe.' : 'Não há NPCs ou monstros por rolar: os jogadores rolam a sua iniciativa.');
      } else {
        const mine = round.order.find((e) => e.id === wanted && ownerOf(e) === actor.id);
        if (!mine) return fail('Só podes rolar a iniciativa do teu personagem.');
        if (mine.initiative !== undefined) return fail('Já rolaste a tua iniciativa. Pede ao mestre para a limpar se for preciso rolar outra vez.');
        targets = [mine];
      }
      const expr = cleanDice(c.expr) ?? state.sheetDice ?? '1d20';
      const results = new Map<string, number>();
      for (const entry of targets) {
        const sheet = entry.characterId ? sheetsOf(state).find((x) => x.characterId === entry.characterId) : undefined;
        const bonus = sheet ? sheetValue(sheet.character, 'iniciativa') ?? 0 : 0;
        const out = deps.roll(bonus ? `${expr}${bonus > 0 ? '+' : ''}${bonus}` : expr);
        results.set(entry.id, out.ok ? out.result.total : 0);
      }
      const currentId = round.order[round.current]?.id;
      const withInit = round.order.map((e) => (results.has(e.id) ? { ...e, initiative: results.get(e.id)! } : e));
      const rolled = withInit.filter((e) => e.initiative !== undefined).sort((x, y) => y.initiative! - x.initiative!);
      const order = [...rolled, ...withInit.filter((e) => e.initiative === undefined)];
      const current = currentId ? Math.max(0, order.findIndex((e) => e.id === currentId)) : 0;
      const shown = targets.filter((e) => !e.hidden).map((e) => `${e.name} ${results.get(e.id)}`).join(' · ');
      const message: ChatMessage = { ...roundMessage(deps), to: targets.every((e) => e.hidden) ? 'gm' : 'all', text: shown ? `Iniciativa: ${shown}` : 'Iniciativa dos escondidos rolada.' };
      return { ok: true, scenes: false, roundChanged: true, message, state: push({ ...state, round: { ...round, order, current } }, message) };
    }
    case 'sheet.visibility': {
      const sheet = sheetsOf(state).find((s) => s.characterId === c.characterId && s.playerId === actor.id);
      if (!sheet) return fail('Essa ficha não é tua.');
      const wanted = Array.isArray(c.hidden) ? (c.hidden as unknown[]) : [];
      const hidden = SHEET_TABS.filter((t) => wanted.includes(t));
      return { ok: true, scenes: false, sheetsChanged: true, state: replaceSheet(state, { ...sheet, hidden }) };
    }
    case 'sheet.edit': {
      if (gm) return fail('O mestre edita a ficha na própria campanha.');
      const sheet = sheetsOf(state).find((s) => s.characterId === c.characterId && s.playerId === actor.id);
      if (!sheet) return fail('Essa ficha não é tua.');
      const patches: unknown = c.patches;
      if (!Array.isArray(patches) || patches.length === 0 || patches.length > 30) return fail('Alteração inválida.');
      const names = systemNames(state.sheetSystem);
      const rules = { collections: state.sheetSystem ?? [], limits: state.sheetLimits ?? {} };
      let character = sheet.character;
      const applied: SheetPatch[] = [];
      const lines: string[] = [];
      for (const raw of patches as SheetPatch[]) {
        if (!raw || typeof raw !== 'object') return fail('Alteração inválida.');
        const checked = checkPatch(character, raw, rules);
        if (!checked.ok) return fail(checked.error);
        const patch = cleanPatch(raw);
        lines.push(describePatch(character, patch, names));
        character = applyPatch(character, patch);
        applied.push(patch);
      }
      if (JSON.stringify(character).length > SHEET_LIMITS.json) return fail('A ficha ficou demasiado grande.');
      const shown = lines.slice(0, 4).join('; ') + (lines.length > 4 ? `; e mais ${lines.length - 4}` : '');
      const message = notice(deps, `${actor.name} alterou «${String(character.name ?? '')}»: ${shown}`);
      return {
        ok: true,
        scenes: false,
        sheetsChanged: true,
        message,
        sheet: { kind: 'patch', characterId: sheet.characterId, playerId: actor.id, playerName: actor.name, patches: applied, summary: message.text },
        state: push(replaceSheet(autoSaveBefore(state, sheet, deps), { ...sheet, character }), message),
      };
    }
    case 'chat.clear':
      return gm ? { ok: true, scenes: false, state: { ...state, chat: [] } } : needGm();
    case 'token.move': {
      return mapScene(state, command.sceneId, (scene) => {
        const token = scene.tokens.find((t) => t.id === command.tokenId);
        if (!token) return 'Esse token não existe.';
        if (!gm && !(playerOwnsToken(token, actor.id, sheetsOf(state)) && !token.hidden && scene.id === state.activeSceneId)) return 'Não podes mover esse token.';
        if (!isNum(command.x) || !isNum(command.y)) return 'Posição inválida.';
        let x = clamp(command.x, 0, scene.width);
        let y = clamp(command.y, 0, scene.height);
        const origin = token.origin ?? { x: token.x, y: token.y };
        // Os jogadores só se movem dentro do círculo de movimento (centrado onde o token começou o turno).
        if (!gm && isNum(token.reach)) {
          const distance = Math.hypot(x - origin.x, y - origin.y);
          if (distance > token.reach) {
            const k = token.reach / distance;
            x = origin.x + (x - origin.x) * k;
            y = origin.y + (y - origin.y) * k;
          }
        }
        // Quando o mestre move um token, é a nova posição que passa a ser o início do turno.
        const moved = { ...token, x, y, origin: gm ? { x, y } : origin };
        const fog = scene.fog && token.owners.length > 0 && !token.hidden ? revealAround(scene.fog, x, y) : scene.fog;
        return { ...scene, ...(fog ? { fog } : {}), tokens: scene.tokens.map((t) => (t.id === token.id ? moved : t)) };
      });
    }
  }

  if (!gm) return needGm();

  switch (command.type) {
    case 'chance.sync': {
      const tables = cleanTables(c.tables);
      return { ok: true, scenes: false, state: { ...state, chance: tables } };
    }
    case 'chance.roll': {
      const table = (state.chance ?? []).find((t) => t.id === c.tableId);
      if (!table) return fail('Essa tabela de acaso não existe (grava a campanha e volta a abrir a mesa).');
      if (table.entries.length === 0) return fail('Esta tabela ainda não tem resultados.');
      const message = chanceMessage(state, table, deps);
      if (!message) return fail(`O dado «${table.dice}» da tabela não é válido.`);
      return { ok: true, scenes: false, state: push(state, message), message };
    }
    case 'sheet.assign': {
      const character = c.character as Record<string, unknown> | undefined;
      if (typeof c.characterId !== 'string' || typeof c.playerId !== 'string' || !character || typeof character !== 'object') return fail('Ficha inválida.');
      if (JSON.stringify(character).length > SHEET_LIMITS.json) return fail('A ficha é demasiado grande.');
      const sheet: Sheet = { characterId: c.characterId, playerId: c.playerId, character: clampCharacter({ ...character, id: c.characterId }, state.sheetSystem, state.sheetLimits) };
      // Atribuir um personagem que já tinha dono passa-o para o novo jogador (o personagem nunca fica «perdido» no jogador antigo).
      const previous = sheetsOf(state).find((s) => s.characterId === sheet.characterId);
      const others = sheetsOf(state).filter((s) => s.characterId !== sheet.characterId);
      const base = addSave(state, sheet.characterId, sheet.character, previous && previous.playerId !== sheet.playerId ? 'Ao passar para outro jogador' : 'Ao atribuir a um jogador', 'auto', deps);
      const toGm = sheet.playerId === GM_OWNER;
      let moved = retargetOwners({ ...base, sheets: [...others, sheet] }, sheet.characterId, previous?.playerId, toGm ? undefined : sheet.playerId);
      // Ficha de NPC: o token que já existe passa a apontar para ela (senão nascia um token repetido).
      const npcId = typeof c.npcId === 'string' ? c.npcId : undefined;
      if (npcId) moved = { ...moved, scenes: moved.scenes.map((scene) => ({ ...scene, tokens: scene.tokens.map((t) => (t.npcId === npcId && !t.characterId ? { ...t, characterId: sheet.characterId } : t)) })) };
      // O jogador fica associado ao token do personagem (cria-o, escondido, se ainda não existir).
      const image = typeof sheet.character.image === 'string' ? sheet.character.image : null;
      moved = { ...moved, scenes: moved.scenes.map((scene) => ensureTokens(scene, [{ characterId: sheet.characterId, ...(npcId ? { npcId } : {}), name: String(sheet.character.name ?? 'Personagem'), image }], { [sheet.characterId]: toGm ? undefined : sheet.playerId }, deps)) };
      return { ok: true, scenes: moved.scenes !== base.scenes, sheetsChanged: true, sheet: { kind: 'assigned', characterId: sheet.characterId, playerId: sheet.playerId }, state: moved };
    }
    case 'sheet.unassign': {
      const sheet = sheetsOf(state).find((s) => s.characterId === c.characterId);
      if (!sheet) return fail('Essa ficha não está atribuída.');
      const base = addSave(state, sheet.characterId, sheet.character, 'Ao tirar a ficha ao jogador', 'auto', deps);
      const moved = retargetOwners({ ...base, sheets: sheetsOf(state).filter((s) => s !== sheet) }, sheet.characterId, sheet.playerId, undefined);
      return { ok: true, scenes: moved.scenes !== base.scenes, sheetsChanged: true, sheet: { kind: 'unassigned', characterId: sheet.characterId, playerId: sheet.playerId }, state: moved };
    }
    case 'sheet.save': {
      const sheet = sheetsOf(state).find((s) => s.characterId === c.characterId);
      const character = (c.character && typeof c.character === 'object' ? c.character : sheet?.character) as Record<string, unknown> | undefined;
      if (typeof c.characterId !== 'string' || !character) return fail('Não há valores para guardar: o personagem não existe.');
      if (JSON.stringify(character).length > SHEET_LIMITS.json) return fail('A ficha é demasiado grande.');
      return { ok: true, scenes: false, sheetsChanged: true, state: addSave(state, c.characterId, character, text(c.label, LIMITS.name) || 'Ponto de restauro', 'manual', deps) };
    }
    case 'sheet.save.delete': {
      const list = state.saves?.[String(c.characterId)] ?? [];
      if (!list.some((s) => s.id === c.saveId)) return fail('Esse ponto de restauro já não existe.');
      return { ok: true, scenes: false, sheetsChanged: true, state: { ...state, saves: { ...(state.saves ?? {}), [String(c.characterId)]: list.filter((s) => s.id !== c.saveId) } } };
    }
    case 'sheet.publish': {
      const sheet = sheetsOf(state).find((s) => s.characterId === c.characterId);
      const character = c.character as Record<string, unknown> | undefined;
      if (!sheet || !character || typeof character !== 'object') return fail('Essa ficha não está atribuída.');
      if (JSON.stringify(character).length > SHEET_LIMITS.json) return fail('A ficha é demasiado grande.');
      return { ok: true, scenes: false, sheetsChanged: true, sheet: { kind: 'published', characterId: sheet.characterId, playerId: sheet.playerId }, state: replaceSheet(publishSave(state, sheet, clampedPublish(character, sheet, state), deps), { ...sheet, character: clampedPublish(character, sheet, state) }) };
    }
    case 'sheet.damage': {
      const sheet = sheetsOf(state).find((s) => s.characterId === c.characterId);
      if (!sheet) return fail('Essa ficha não está atribuída a um jogador.');
      if (!isNum(c.amount) || c.amount < 0) return fail('Dano inválido.');
      const result = applyDamage(sheet.character, state.sheetSystem ?? [], state.sheetLimits, c.amount, typeof c.resource === 'string' ? c.resource : undefined, c.ignoreArmor === true);
      if (!result) return fail('Esse personagem não tem esse recurso (vida…).');
      const who = String(sheet.character.name ?? 'Personagem');
      const message = notice(deps, `${who} sofre ${result.taken} de dano em ${result.resource}${result.blocked ? ` (a armadura travou ${result.blocked})` : ''}: ${result.current}/${result.max}.`);
      return { ok: true, scenes: false, sheetsChanged: true, message, sheet: { kind: 'published', characterId: sheet.characterId, playerId: sheet.playerId }, state: push(replaceSheet(state, { ...sheet, character: result.character }), message) };
    }
    case 'token.ensure':
      return mapScene(state, command.sceneId, (scene) => {
        if (!Array.isArray(command.items)) return 'Pedido inválido.';
        const owners: Record<string, string | undefined> = {};
        for (const sh of sheetsOf(state)) owners[sh.characterId] = sh.playerId;
        return ensureTokens(scene, command.items.slice(0, 200), owners, deps);
      });
    case 'fog.set':
      return mapScene(state, command.sceneId, (scene) => {
        const old = scene.fog;
        const vision = isNum(command.vision) ? clamp(Math.round(command.vision), 0, 20) : old?.vision ?? 3;
        if (!command.on) return { ...scene, ...(old ? { fog: { ...old, on: false, vision } } : {}) };
        let fog = { on: true, size: old?.size ?? Math.max(10, Math.round(scene.grid.size)), vision, cells: old?.cells ?? [] };
        for (const t of scene.tokens) if (t.owners.length > 0 && !t.hidden) fog = revealAround(fog, t.x, t.y);
        return { ...scene, fog };
      });
    case 'fog.paint':
      return mapScene(state, command.sceneId, (scene) => {
        if (!scene.fog) return 'Liga primeiro o nevoeiro.';
        if (!Array.isArray(command.cells)) return 'Pedido inválido.';
        const valid = command.cells.filter((k): k is string => typeof k === 'string' && /^\d{1,3},\d{1,3}$/.test(k)).slice(0, 5000);
        const set = new Set(scene.fog.cells);
        for (const k of valid) {
          if (command.reveal) set.add(k);
          else set.delete(k);
        }
        return { ...scene, fog: { ...scene.fog, cells: [...set].slice(0, FOG_CELLS) } };
      });
    case 'fog.all':
      return mapScene(state, command.sceneId, (scene) => {
        if (!scene.fog) return 'Liga primeiro o nevoeiro.';
        const cols = Math.ceil(scene.width / scene.fog.size);
        const rows = Math.ceil(scene.height / scene.fog.size);
        const cells: string[] = [];
        if (command.reveal && cols * rows <= FOG_CELLS) for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) cells.push(`${x},${y}`);
        return { ...scene, fog: { ...scene.fog, cells } };
      });
    case 'sheet.system':
      {
      // Se o sistema mudou os limites, as fichas já atribuídas passam logo para dentro deles.
      const collections = sanitizeCollections(c.collections);
      const limits = cleanLimits(c.limits);
      const sheets = sheetsOf(state).map((sh) => {
        const clamped = clampCharacter(sh.character, collections, limits);
        return clamped === sh.character ? sh : { ...sh, character: clamped };
      });
      return { ok: true, scenes: false, sheetsChanged: true, state: { ...state, sheets, sheetSystem: collections, sheetDice: cleanDice(c.testDice) ?? '1d20', sheetLimits: limits } };
    }
    case 'scene.create': {
      const name = text(command.name, LIMITS.name);
      if (!name) return fail('A cena precisa de um nome.');
      if (state.scenes.length >= LIMITS.scenes) return fail(`No máximo ${LIMITS.scenes} cenas.`);
      const scene: Scene = {
        id: deps.id('scn'),
        name,
        width: isNum(command.width) ? clamp(Math.round(command.width), 100, 20000) : 2000,
        height: isNum(command.height) ? clamp(Math.round(command.height), 100, 20000) : 1500,
        grid: { size: 70, show: true },
        tokens: [],
      };
      return { ok: true, scenes: true, state: { ...state, scenes: [...state.scenes, scene], activeSceneId: state.activeSceneId ?? scene.id } };
    }
    case 'scene.activate': {
      if (command.sceneId !== null && !state.scenes.some((s) => s.id === command.sceneId)) return fail('Essa cena não existe.');
      return { ok: true, scenes: true, state: { ...state, activeSceneId: command.sceneId } };
    }
    case 'scene.delete': {
      if (!state.scenes.some((s) => s.id === command.sceneId)) return fail('Essa cena não existe.');
      const scenes = state.scenes.filter((s) => s.id !== command.sceneId);
      return { ok: true, scenes: true, state: { ...state, scenes, activeSceneId: state.activeSceneId === command.sceneId ? scenes[0]?.id ?? null : state.activeSceneId } };
    }
    case 'scene.update':
      return mapScene(state, command.sceneId, (scene) => {
        const p = command.patch ?? {};
        let next: Scene = { ...scene };
        if (p.name !== undefined) {
          const name = text(p.name, LIMITS.name);
          if (!name) return 'A cena precisa de um nome.';
          next.name = name;
        }
        if (isNum(p.width)) next.width = clamp(Math.round(p.width), 100, 20000);
        if (isNum(p.height)) next.height = clamp(Math.round(p.height), 100, 20000);
        if (p.grid) next.grid = { size: isNum(p.grid.size) ? clamp(Math.round(p.grid.size), 10, 500) : scene.grid.size, show: typeof p.grid.show === 'boolean' ? p.grid.show : scene.grid.show };
        if (p.image === null) {
          const { image: _removed, ...rest } = next;
          next = rest;
        } else if (p.image) {
          const { asset, width, height } = p.image;
          if (!ASSET.test(String(asset)) || !isNum(width) || !isNum(height) || width < 1 || height < 1 || width > 20000 || height > 20000) return 'Imagem inválida.';
          next = { ...next, image: { asset, width: Math.round(width), height: Math.round(height) }, width: Math.round(width), height: Math.round(height) };
        }
        return next;
      });
    case 'scene.layers':
      return mapScene(state, command.sceneId, (scene) => {
        const layers = cleanLayers(command.layers);
        const { layers: _old, ...rest } = scene;
        return layers.length ? { ...rest, layers } : rest;
      });
    case 'scene.effects':
      return mapScene(state, command.sceneId, (scene) => {
        const wanted = Array.isArray(command.effects) ? command.effects : [];
        const effects = AMBIENT_EFFECTS.filter((e) => wanted.includes(e));
        const { effects: _old, ...rest } = scene;
        return effects.length ? { ...rest, effects: [...effects] } : rest;
      });
    case 'scene.burst':
      return mapScene(state, command.sceneId, (scene) => {
        if (!(BURST_EFFECTS as readonly string[]).includes(command.kind)) return 'Efeito desconhecido.';
        // Sem posição, o efeito aparece no centro do mapa.
        const x = isNum(command.x) ? clamp(command.x, 0, scene.width) : scene.width / 2;
        const y = isNum(command.y) ? clamp(command.y, 0, scene.height) : scene.height / 2;
        const size = isNum(command.size) ? clamp(Math.round(command.size * 2) / 2, 1, 6) : 2;
        return { ...scene, burst: { n: (scene.burst?.n ?? 0) + 1, kind: command.kind, x, y, size } };
      });
    case 'token.resetMovement':
      return mapScene(state, command.sceneId, (scene) => {
        if (command.tokenId && !scene.tokens.some((t) => t.id === command.tokenId)) return 'Esse token não existe.';
        return { ...scene, tokens: scene.tokens.map((t) => (!command.tokenId || t.id === command.tokenId ? { ...t, origin: { x: t.x, y: t.y } } : t)) };
      });
    case 'token.add':
      return mapScene(state, command.sceneId, (scene) => {
        if (scene.tokens.length >= LIMITS.tokensPerScene) return `No máximo ${LIMITS.tokensPerScene} tokens por cena.`;
        const token = sanitizeToken(command.token as Record<string, unknown>, scene);
        if (typeof token === 'string') return token;
        return { ...scene, tokens: [...scene.tokens, { ...token, id: deps.id('tok'), origin: { x: token.x, y: token.y } }] };
      });
    case 'token.update':
      return mapScene(state, command.sceneId, (scene) => {
        const current = scene.tokens.find((t) => t.id === command.tokenId);
        if (!current) return 'Esse token não existe.';
        const token = sanitizeToken(command.patch as Record<string, unknown>, scene, current);
        if (typeof token === 'string') return token;
        // Se o mestre pôs o token noutro sítio, é aí que começa o turno.
        const placed = token.x !== current.x || token.y !== current.y ? { ...token, origin: { x: token.x, y: token.y } } : token;
        return { ...scene, tokens: scene.tokens.map((t) => (t.id === current.id ? placed : t)) };
      });
    case 'token.remove':
      return mapScene(state, command.sceneId, (scene) => {
        if (!scene.tokens.some((t) => t.id === command.tokenId)) return 'Esse token não existe.';
        return { ...scene, tokens: scene.tokens.filter((t) => t.id !== command.tokenId) };
      });
    default:
      return fail('Comando desconhecido.');
  }
}

/** Filtra o estado para quem o vai receber. É a única barreira entre o segredo do mestre e os jogadores. */
export function viewFor(state: TableState, actor: Actor): TableView {
  if (actor.role === 'gm') return { kind: 'gm', table: state };
  const active = state.scenes.find((s) => s.id === state.activeSceneId) ?? null;
  return {
    kind: 'player',
    activeSceneId: active?.id ?? null,
    scene: active ? { ...active, tokens: active.tokens.filter((t) => !t.hidden && (!active.fog?.on || t.owners.includes(actor.id) || new Set(active.fog.cells).has(cellOf(active.fog, t.x, t.y)))), ...(active.layers ? { layers: active.layers.filter((l) => l.visible) } : {}) } : null,
    chat: state.chat.filter((m) => visibleMessage(m, actor)),
    sheets: sheetsOf(state).filter((s) => s.playerId === actor.id),
    others: sheetsOf(state).filter((s) => s.playerId !== actor.id && s.playerId !== GM_OWNER).map((s) => publicSheet(s, state.sheetSystem ?? [])),
    sheetSystem: state.sheetSystem ?? [],
    sheetDice: state.sheetDice ?? '1d20',
    sheetLimits: state.sheetLimits ?? {},
    round: roundView(state.round),
    docs: (state.docs ?? []).filter((d) => d.holder === actor.id || d.id === state.spotlight),
    spotlight: state.spotlight ?? null,
  };
}

export function visibleMessage(message: ChatMessage, actor: Actor): boolean {
  return actor.role === 'gm' || message.to === 'all' || message.from.id === actor.id;
}
