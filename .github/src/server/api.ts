import type { IncomingMessage, ServerResponse } from 'node:http';
import { baseName, isSafeFilename, toFilename } from '../core/format/filenames';
import { parseJson, serialize } from '../core/format/serialize';
import { migrate } from '../core/format/migrations';
import type { WorkspaceListing } from '../core/format/summary';
import { isObject } from '../core/lib/path';
import { FILE_KINDS, kindFromValue, type FileKind } from '../core/model/common';
import { itemsOf, itemTitle, locatePath, campaignNav } from '../core/sections/registry';
import { hasErrors } from '../core/validation/issues';
import { findRefsTo } from '../core/validation/references';
import { validateDocument } from '../core/validation/validate';
import { FileStore, StoreError } from './fileStore';
import { summarize } from './summary';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_BODY_BYTES = 30 * 1024 * 1024;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export function hostnameOf(host: string | undefined): string | null {
  if (!host) return null;
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

/**
 * Esta API lê e escreve ficheiros no computador, por isso só aceita pedidos feitos
 * pela própria aplicação: Host em loopback (contra DNS rebinding), Origin igual ao
 * Host quando existe (contra outros sites), e JSON obrigatório nos pedidos com corpo
 * (o que obriga os browsers a pré-validar pedidos de outras origens, que falham).
 */
export function guard(req: IncomingMessage): void {
  const host = req.headers.host;
  const hostname = hostnameOf(host);
  if (!hostname || !LOOPBACK.has(hostname)) throw new HttpError(403, 'bad-host', 'A API só responde a pedidos feitos através de localhost.');
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let originHost: string | undefined;
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = undefined;
    }
    if (originHost !== host) throw new HttpError(403, 'bad-origin', 'Pedido recusado: origem não autorizada.');
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'bad-origin', 'Pedido recusado: origem não autorizada.');
}

export async function readJsonBody(req: IncomingMessage, maxBytes: number = MAX_BODY_BYTES): Promise<unknown> {
  if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'bad-content-type', 'Os pedidos têm de usar Content-Type: application/json.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, 'too-large', `O pedido excede ${Math.round(maxBytes / 1024 / 1024) || 1} MB.`);
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'bad-json', 'O corpo do pedido não é JSON válido.');
  }
}

function asKind(value: string | undefined): FileKind {
  if (value && (FILE_KINDS as readonly string[]).includes(value)) return value as FileKind;
  throw new HttpError(404, 'not-found', 'Tipo de ficheiro desconhecido (esperado "system" ou "campaign").');
}

export function bodyObject(body: unknown): Record<string, unknown> {
  if (!isObject(body)) throw new HttpError(400, 'bad-request', 'Corpo do pedido inválido.');
  return body;
}

interface Reply {
  status: number;
  json: unknown;
}
const ok = (json: unknown, status = 200): Reply => ({ status, json });

async function listing(store: FileStore): Promise<WorkspaceListing> {
  const collect = async (kind: FileKind) => {
    const out = [];
    for (const filename of await store.listNames(kind)) {
      try {
        const { data, size, modifiedAt } = await store.readBytes(kind, filename);
        out.push(summarize(kind, filename, data, { size, modifiedAt }));
      } catch (error) {
        if (error instanceof StoreError && error.code === 'too-large') {
          out.push({ filename, kind, size: 0, modifiedAt: '', status: 'too-large' as const, errorCount: 0, warningCount: 0, message: error.message });
        } else if (!(error instanceof StoreError && error.code === 'not-found')) throw error;
      }
    }
    return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  };
  const [systems, campaigns] = await Promise.all([collect('system'), collect('campaign')]);
  return { root: store.root, systems, campaigns };
}

/** Quem usa uma entrada do sistema? Responde à pergunta "posso apagar isto?". */
async function impactOf(store: FileStore, systemId: string, entryId: string) {
  const nav = campaignNav();
  const results = [];
  for (const filename of await store.listNames('campaign')) {
    let text: string;
    try {
      text = (await store.read('campaign', filename)).text;
    } catch {
      continue;
    }
    const parsed = parseJson(text);
    if (!parsed.ok || !isObject(parsed.value) || !isObject(parsed.value.systemRef) || parsed.value.systemRef.id !== systemId) continue;
    const doc = parsed.value;
    const sites = findRefsTo(doc, entryId);
    if (sites.length === 0) continue;
    const places = new Set<string>();
    for (const site of sites) {
      const location = locatePath(nav, site.path);
      const item = nav.find((n) => n.id === location?.navId);
      if (!item) continue;
      if (item.type === 'collection' && location?.index !== undefined) {
        const target = itemsOf(doc, item.section)[location.index];
        places.add(`${item.label} › ${target ? itemTitle(target, item.section) : `n.º ${location.index + 1}`}`);
      } else places.add(item.label);
    }
    const meta = isObject(doc.meta) ? doc.meta : {};
    results.push({ filename, campaignName: typeof meta.name === 'string' ? meta.name : filename, count: sites.length, places: [...places].slice(0, 8) });
  }
  return results;
}

async function route(store: FileStore, req: IncomingMessage, url: URL): Promise<Reply> {
  const method = req.method ?? 'GET';
  let segments: string[];
  try {
    segments = url.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent);
  } catch {
    throw new HttpError(400, 'bad-request', 'Endereço inválido.');
  }
  const [resource, kindArg, filename, sub, subId] = segments;
  const wrongMethod = () => new HttpError(405, 'method-not-allowed', `Método ${method} não permitido neste endereço.`);

  if (resource === 'workspace' && segments.length === 1) {
    if (method !== 'GET') throw wrongMethod();
    return ok(await listing(store));
  }

  if (resource === 'references' && segments.length === 1) {
    if (method !== 'GET') throw wrongMethod();
    const systemId = url.searchParams.get('systemId');
    const entryId = url.searchParams.get('entryId');
    if (!systemId || !entryId) throw new HttpError(400, 'bad-request', 'Indica systemId e entryId.');
    return ok({ campaigns: await impactOf(store, systemId, entryId) });
  }

  if (resource === 'import' && segments.length === 1) {
    if (method !== 'POST') throw wrongMethod();
    const body = bodyObject(await readJsonBody(req));
    if (typeof body.text !== 'string') throw new HttpError(400, 'bad-request', 'Falta o conteúdo do ficheiro (text).');
    const parsed = parseJson(body.text);
    if (!parsed.ok) throw new HttpError(400, 'invalid-json', parsed.message, { line: parsed.line, column: parsed.column });
    if (!isObject(parsed.value)) throw new HttpError(400, 'invalid-json', 'A raiz do ficheiro tem de ser um objeto JSON.');
    const kind = kindFromValue(parsed.value.kind, parsed.value.formatVersion);
    if (!kind) throw new HttpError(400, 'unknown-kind', 'Este ficheiro não é um sistema nem uma campanha (falta "kind": "rpg-system" ou "rpg-campaign").');
    const meta = isObject(parsed.value.meta) ? parsed.value.meta : {};
    const label = typeof meta.name === 'string' && meta.name.trim() ? meta.name : baseName(typeof body.filename === 'string' ? body.filename : '');
    // O texto original é guardado tal como veio (sem reformatar), para não perder nada.
    const saved = await store.createUnique(kind, toFilename(label, kind), body.text);
    const migration = migrate(parsed.value);
    return ok({ kind, ...saved, issues: validateDocument(migration.doc, { expectedKind: kind }) }, 201);
  }

  if (resource === 'files') {
    const kind = asKind(kindArg);

    if (segments.length === 2) {
      if (method !== 'POST') throw wrongMethod();
      const body = bodyObject(await readJsonBody(req));
      const issues = validateDocument(body.doc, { expectedKind: kind });
      if (hasErrors(issues)) throw new HttpError(422, 'validation', 'O documento tem erros e não foi criado.', { issues });
      const meta = (body.doc as Record<string, unknown>).meta as Record<string, unknown>;
      const text = serialize(body.doc);
      if (typeof body.filename === 'string') {
        if (!isSafeFilename(body.filename)) throw new HttpError(400, 'bad-name', `Nome de ficheiro inválido: "${body.filename}".`);
        return ok({ ...(await store.create(kind, body.filename, text)), issues }, 201);
      }
      return ok({ ...(await store.createUnique(kind, toFilename(String(meta.name), kind), text)), issues }, 201);
    }

    if (filename && segments.length === 3) {
      if (method === 'GET') return ok({ filename, kind, ...(await store.read(kind, filename)) });
      if (method === 'DELETE') {
        let docId: string | undefined;
        try {
          const parsed = parseJson((await store.read(kind, filename)).text);
          if (parsed.ok && isObject(parsed.value) && typeof parsed.value.id === 'string') docId = parsed.value.id;
        } catch (error) {
          if (error instanceof StoreError && error.code === 'not-found') throw error; // ficheiros enormes ou ilegíveis também se eliminam
        }
        const { trashedAs } = await store.trash(kind, filename);
        const tableTrashed = kind === 'campaign' && docId && /^[A-Za-z0-9_-]{1,80}$/.test(docId) ? await store.trashAux('tables', `${docId}.table.json`) : false;
        return ok({ trashedAs, tableTrashed });
      }
      if (method === 'PUT') {
        const body = bodyObject(await readJsonBody(req));
        if (typeof body.baseEtag !== 'string') throw new HttpError(400, 'bad-request', 'Falta baseEtag (a versão do ficheiro que abriste).');
        const issues = validateDocument(body.doc, { expectedKind: kind });
        if (hasErrors(issues)) throw new HttpError(422, 'validation', 'O documento tem erros e não foi guardado.', { issues });
        const { etag } = await store.write(kind, filename, serialize(body.doc), body.baseEtag);
        return ok({ etag, issues });
      }
      throw wrongMethod();
    }

    if (filename && sub === 'backups' && method === 'GET') {
      if (segments.length === 4) return ok({ backups: await store.listBackups(kind, filename) });
      if (segments.length === 5 && subId) return ok({ text: await store.readBackup(kind, filename, subId) });
    }
  }
  throw new HttpError(404, 'not-found', 'Endereço desconhecido.');
}

export function send(res: ServerResponse, status: number, json: unknown): void {
  const payload = JSON.stringify(json);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

export function sendError(res: ServerResponse, error: unknown): void {
  if (error instanceof HttpError) send(res, error.status, { error: error.code, message: error.message, ...error.details });
  else if (error instanceof StoreError) send(res, error.status, { error: error.code, message: error.message, ...error.details });
  else {
    console.error('[api] erro inesperado:', error);
    send(res, 500, { error: 'internal', message: 'Erro interno ao aceder aos ficheiros. Vê o terminal para mais detalhes.' });
  }
}

export interface ApiOptions {
  /** Se indicado, todos os pedidos à API de ficheiros têm de passar por aqui (ex.: segredo do mestre). */
  authorize?(req: IncomingMessage): boolean;
}

/** Devolve true se o pedido era para a API (e foi tratado); false para deixar passar ao resto. */
export function createApiHandler(store: FileStore, options: ApiOptions = {}) {
  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return false;
    try {
      guard(req);
      if (options.authorize && !options.authorize(req)) {
        throw new HttpError(403, 'not-gm', 'Esta é a área do mestre: só se abre no computador onde o programa corre, pelo endereço que ele mostra no terminal ao arrancar. Se és jogador, usa o link de convite que o mestre te enviou.');
      }
      send(res, ...(await route(store, req, url).then((r) => [r.status, r.json] as const)));
    } catch (error) {
      sendError(res, error);
    }
    return true;
  };
}
