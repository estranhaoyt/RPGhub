import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { serializeMapProject } from '../core/mapmaker/model';
import type { Actor } from '../core/table/types';
import { HttpError, bodyObject, createApiHandler, guard, readJsonBody, send, sendError } from './api';
import { AssetStore, MAX_ASSET_BYTES } from './assets';
import { GM_COOKIE, GmAuth, PLAYER_COOKIE, cookieHeader, isLoopbackAddress, isLoopbackHost, parseCookies, safeEqual } from './auth';
import type { FileStore } from './fileStore';
import { InviteStore, type Invite } from './invites';
import { MapStore } from './mapStore';
import { CharacterStore } from './characterStore';
import { GM_ACTOR, LiveTable } from './live';
import { CAMPAIGN_ID, TableStore } from './tableStore';

export interface AppOptions {
  store: FileStore;
  /** Porta em que o servidor está a escutar (para compor os endereços dos convites). */
  getPort(): number;
  /** Segredo do mestre (por omissão, aleatório a cada arranque). */
  gmToken?: string;
}

const GM_PREFIXES = ['/api/live', '/api/invites', '/api/network', '/api/maps', '/api/mapmaker', '/api/charfiles'];
const MAPMAKER_BODY_BYTES = 6 * 1024 * 1024; // um mapa do criador tem no máximo ~5 MB
const MAP_UPLOAD_BYTES = Math.ceil((MAX_ASSET_BYTES * 4) / 3) + 4096; // base64 + envelope
const PLAYER_BODY_BYTES = 64 * 1024;
const COOKIE_MAX_AGE = 60 * 60 * 24 * 90;

/** O mapa viaja como JSON simples (arrays em vez de typed arrays). */
const serializeMapForApi = (m: Parameters<typeof serializeMapProject>[0]): unknown => JSON.parse(serializeMapProject(m));

export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  return out;
}

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true; // clientes que não são browsers
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || host === req.headers['x-forwarded-host'];
  } catch {
    return false;
  }
}

export function createApp(options: AppOptions) {
  const { store } = options;
  const gm = new GmAuth(options.gmToken);
  const invites = new InviteStore(path.join(store.root, '.invites.json'));
  const tables = new TableStore(store.root);
  const assets = new AssetStore(store.root);
  const mapStore = new MapStore(store.root);
  const charStore = new CharacterStore(store.root);
  const live = new LiveTable(tables, invites);
  const fileApi = createApiHandler(store, { authorize: (req) => gm.isGm(req) });

  const requireGm = (req: IncomingMessage): void => {
    guard(req);
    if (!gm.isGm(req)) throw new HttpError(403, 'not-gm', 'Esta é a área do mestre: só se abre no computador onde o programa corre, pelo endereço que ele mostra no terminal ao arrancar. Se és jogador, usa o link de convite que o mestre te enviou.');
  };

  const playerOf = (req: IncomingMessage): { invite: Invite; actor: Actor } | null => {
    const invite = invites.find(parseCookies(req.headers.cookie)[PLAYER_COOKIE]);
    return invite ? { invite, actor: { role: 'player', id: invite.id, name: invite.name } } : null;
  };
  const requirePlayer = (req: IncomingMessage) => {
    if (!sameOrigin(req)) throw new HttpError(403, 'bad-origin', 'Pedido recusado: origem não autorizada.');
    const player = playerOf(req);
    if (!player) throw new HttpError(401, 'no-invite', 'O teu convite não é válido ou foi revogado. Pede um novo link ao mestre.');
    return player;
  };

  const networkInfo = () => ({ port: options.getPort(), lan: lanAddresses(), publicUrl: invites.publicUrl });
  const gmInfo = () => ({ ...live.info(), invites: invites.list(), network: networkInfo() });

  /** O mestre abre o programa por /?gm=SEGREDO: o servidor troca o segredo por um cookie e limpa o endereço. */
  function bootstrap(req: IncomingMessage, res: ServerResponse, url: URL): void {
    const given = url.searchParams.get('gm') ?? '';
    if (!isLoopbackAddress(req.socket.remoteAddress) || !isLoopbackHost(req.headers.host) || !safeEqual(given, gm.token)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Link do mestre inválido. Usa o endereço que o programa mostrou no terminal.');
      return;
    }
    res.writeHead(302, { 'Set-Cookie': cookieHeader(GM_COOKIE, gm.token, { sameSite: 'Strict', maxAgeSeconds: COOKIE_MAX_AGE }), Location: '/', 'Cache-Control': 'no-store' }).end();
  }

  async function gmRoutes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    requireGm(req);
    const method = req.method ?? 'GET';
    const p = url.pathname;
    const wrong = () => new HttpError(405, 'method-not-allowed', `Método ${method} não permitido neste endereço.`);

    if (p === '/api/live') {
      if (method !== 'GET') throw wrong();
      return send(res, 200, gmInfo());
    }
    if (p === '/api/live/events') {
      if (method !== 'GET') throw wrong();
      if (!live.connect(GM_ACTOR, req, res)) throw new HttpError(503, 'busy', 'Demasiadas ligações.');
      return;
    }
    if (p === '/api/live/open') {
      if (method !== 'POST') throw wrong();
      const body = bodyObject(await readJsonBody(req, PLAYER_BODY_BYTES));
      if (typeof body.campaignId !== 'string' || !CAMPAIGN_ID.test(body.campaignId)) throw new HttpError(400, 'bad-request', 'Campanha inválida (o id só pode ter letras, números, _ e -).');
      await live.open(body.campaignId, typeof body.campaignName === 'string' ? body.campaignName.slice(0, 80) : '');
      return send(res, 200, gmInfo());
    }
    if (p === '/api/live/close') {
      if (method !== 'POST') throw wrong();
      await live.close();
      return send(res, 200, gmInfo());
    }
    if (p === '/api/live/sharing') {
      if (method !== 'POST') throw wrong();
      const body = bodyObject(await readJsonBody(req, PLAYER_BODY_BYTES));
      live.setSharing(body.enabled === true);
      return send(res, 200, gmInfo());
    }
    if (p === '/api/live/command') {
      if (method !== 'POST') throw wrong();
      const body = bodyObject(await readJsonBody(req, PLAYER_BODY_BYTES));
      const result = live.command(GM_ACTOR, body.command);
      return send(res, result.ok ? 200 : result.status, result.ok ? { ok: true } : { error: 'command-failed', message: result.error });
    }
    if (p === '/api/invites') {
      if (method === 'GET') return send(res, 200, { invites: invites.list() });
      if (method !== 'POST') throw wrong();
      const body = bodyObject(await readJsonBody(req, PLAYER_BODY_BYTES));
      try {
        const invite = await invites.create(String(body.name ?? ''));
        return send(res, 201, { invite, invites: invites.list() });
      } catch (error) {
        throw new HttpError(400, 'bad-request', (error as Error).message);
      }
    }
    const inviteId = /^\/api\/invites\/([A-Za-z0-9_-]+)$/.exec(p)?.[1];
    if (inviteId) {
      if (method !== 'DELETE') throw wrong();
      if (!(await invites.revoke(inviteId))) throw new HttpError(404, 'not-found', 'Esse convite não existe.');
      live.dropPlayer(inviteId); // o jogador revogado perde já a ligação aberta (a ficha fica)
      return send(res, 200, { invites: invites.list() });
    }
    if (p === '/api/network') {
      if (method !== 'POST') throw wrong();
      const body = bodyObject(await readJsonBody(req, PLAYER_BODY_BYTES));
      let publicUrl: string | null = null;
      if (typeof body.publicUrl === 'string' && body.publicUrl.trim()) {
        try {
          const parsed = new URL(body.publicUrl.trim());
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('protocolo');
          publicUrl = parsed.origin;
        } catch {
          throw new HttpError(400, 'bad-request', 'Endereço inválido. Exemplo: https://o-teu-tunel.exemplo.com');
        }
      }
      await invites.setPublicUrl(publicUrl);
      return send(res, 200, gmInfo());
    }
    if (p === '/api/mapmaker') {
      if (method !== 'GET') throw wrong();
      return send(res, 200, { maps: await mapStore.list() });
    }
    const mapmakerId = /^\/api\/mapmaker\/([^/]+)$/.exec(p)?.[1];
    if (mapmakerId) {
      const id = decodeURIComponent(mapmakerId);
      if (method === 'GET') {
        const found = await mapStore.get(id);
        if (!found) throw new HttpError(404, 'not-found', 'Esse mapa não existe.');
        return send(res, 200, { map: serializeMapForApi(found) });
      }
      if (method === 'PUT') {
        const body = bodyObject(await readJsonBody(req, MAPMAKER_BODY_BYTES));
        const saved = await mapStore.put(id, body.map ?? body);
        return send(res, 200, { map: serializeMapForApi(saved) });
      }
      if (method === 'DELETE') {
        if (!(await mapStore.delete(id))) throw new HttpError(404, 'not-found', 'Esse mapa não existe.');
        return send(res, 200, { ok: true });
      }
      throw wrong();
    }
    if (p === '/api/charfiles') {
      if (method !== 'GET') throw wrong();
      return send(res, 200, { characters: await charStore.list() });
    }
    const charId = /^\/api\/charfiles\/([^/]+)$/.exec(p)?.[1];
    if (charId) {
      const id = decodeURIComponent(charId);
      if (method === 'GET') {
        const found = await charStore.get(id);
        if (!found) throw new HttpError(404, 'not-found', 'Essa ficha não existe.');
        return send(res, 200, { character: found });
      }
      if (method === 'PUT') {
        const body = bodyObject(await readJsonBody(req, MAPMAKER_BODY_BYTES));
        return send(res, 200, { character: await charStore.put(id, body.character ?? body) });
      }
      if (method === 'DELETE') {
        if (!(await charStore.delete(id))) throw new HttpError(404, 'not-found', 'Essa ficha não existe.');
        return send(res, 200, { ok: true });
      }
      throw wrong();
    }
    if (p === '/api/maps') {
      if (method !== 'POST') throw wrong();
      const body = bodyObject(await readJsonBody(req, MAP_UPLOAD_BYTES));
      if (typeof body.dataBase64 !== 'string') throw new HttpError(400, 'bad-request', 'Falta a imagem (dataBase64).');
      try {
        return send(res, 201, await assets.save(Buffer.from(body.dataBase64, 'base64')));
      } catch (error) {
        throw new HttpError(400, 'bad-image', (error as Error).message);
      }
    }
    throw new HttpError(404, 'not-found', 'Endereço desconhecido.');
  }

  const failures = new Map<string, number[]>();

  async function playerRoutes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const method = req.method ?? 'GET';
    const p = url.pathname;
    const wrong = () => new HttpError(405, 'method-not-allowed', `Método ${method} não permitido neste endereço.`);

    // Público e sem segredos: serve para confirmar que o endereço é mesmo uma mesa e se já aceita jogadores.
    if (p === '/live/hello') {
      if (method !== 'GET') throw wrong();
      return send(res, 200, { app: 'rpg-gestor', campaignName: live.campaignName, tableOpen: live.isOpen, sharing: live.sharing });
    }
    if (p === '/live/join') {
      if (method !== 'POST') throw wrong();
      if (!sameOrigin(req)) throw new HttpError(403, 'bad-origin', 'Pedido recusado: origem não autorizada.');
      const body = bodyObject(await readJsonBody(req, PLAYER_BODY_BYTES));
      const given = typeof body.token === 'string' ? body.token : typeof body.code === 'string' ? body.code : undefined;
      const who = req.socket.remoteAddress ?? '?';
      const recent = (failures.get(who) ?? []).filter((t) => Date.now() - t < 60_000);
      if (recent.length >= 8) throw new HttpError(429, 'slow-down', 'Demasiadas tentativas. Espera um minuto e volta a tentar.');
      const invite = invites.find(given) ?? invites.findByCode(given);
      if (!invite) {
        failures.set(who, [...recent, Date.now()]);
        throw new HttpError(401, 'no-invite', 'Este código não é válido ou foi revogado. Confirma-o com o mestre.');
      }
      failures.delete(who);
      if (!live.sharing) throw new HttpError(403, 'sharing-off', 'O mestre ainda não abriu a mesa aos jogadores. Tenta outra vez daqui a pouco.');
      const secure = req.headers['x-forwarded-proto'] === 'https';
      res.setHeader('Set-Cookie', cookieHeader(PLAYER_COOKIE, invite.token, { sameSite: 'Lax', maxAgeSeconds: COOKIE_MAX_AGE, secure }));
      return send(res, 200, { player: { id: invite.id, name: invite.name }, tableOpen: live.isOpen, campaignName: live.campaignName });
    }
    const { actor, invite } = requirePlayer(req);
    if (p === '/live/me') {
      if (method !== 'GET') throw wrong();
      return send(res, 200, { player: { id: invite.id, name: invite.name }, sharing: live.sharing, tableOpen: live.isOpen, campaignName: live.campaignName });
    }
    if (!live.sharing) throw new HttpError(403, 'sharing-off', 'O mestre fechou o acesso dos jogadores.');
    if (p === '/live/events') {
      if (method !== 'GET') throw wrong();
      if (!live.connect(actor, req, res)) throw new HttpError(503, 'busy', 'A mesa está cheia.');
      return;
    }
    if (p === '/live/command') {
      if (method !== 'POST') throw wrong();
      const body = bodyObject(await readJsonBody(req, PLAYER_BODY_BYTES));
      const result = live.command(actor, body.command);
      return send(res, result.ok ? 200 : result.status, result.ok ? { ok: true } : { error: 'command-failed', message: result.error });
    }
    throw new HttpError(404, 'not-found', 'Endereço desconhecido.');
  }

  async function mapFile(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method-not-allowed', 'Só GET.');
    const isGm = gm.isGm(req);
    if (!isGm && !(playerOf(req) && live.sharing)) throw new HttpError(403, 'forbidden', 'Sem acesso a este mapa.');
    const found = await assets.read(decodeURIComponent(url.pathname.slice('/maps/'.length)));
    if (!found) throw new HttpError(404, 'not-found', 'Imagem não encontrada.');
    // O nome é o hash do conteúdo: nunca muda, por isso pode ficar em cache. A CSP impede que a imagem execute o que quer que seja.
    res.writeHead(200, {
      'Content-Type': found.mime,
      'Content-Length': found.data.length,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    res.end(req.method === 'HEAD' ? undefined : found.data);
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const p = url.pathname;
    try {
      if (p === '/' && url.searchParams.has('gm')) return bootstrap(req, res, url), true;
      if (p.startsWith('/live/')) return await playerRoutes(req, res, url), true;
      if (p.startsWith('/maps/')) return await mapFile(req, res, url), true;
      if (GM_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`))) return await gmRoutes(req, res, url), true;
      return await fileApi(req, res);
    } catch (error) {
      if (!res.headersSent) sendError(res, error);
      else res.end();
      return true;
    }
  }

  return {
    handle,
    gm,
    live,
    invites,
    /** Carrega o que está em disco (convites). Chamar uma vez antes de aceitar pedidos. */
    async init(): Promise<void> {
      await store.init();
      await invites.load();
      live.start();
    },
    async shutdown(): Promise<void> {
      await live.shutdown();
    },
    gmUrl: (port: number) => `http://localhost:${port}/?gm=${gm.token}`,
  };
}

export type App = ReturnType<typeof createApp>;
