import { promises as fs } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from './app';
import { GmAuth } from './auth';
import { FileStore } from './fileStore';

const TOKEN = 'segredo-do-mestre-para-testes';
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

let root: string;
let app: App;
let server: http.Server;
let port: number;
const open: Array<{ close(): void }> = [];

async function boot() {
  const store = new FileStore(root);
  app = createApp({ store, getPort: () => port, gmToken: TOKEN });
  await app.init();
  server = http.createServer((req, res) => void app.handle(req, res).then((h) => h || res.writeHead(404).end()));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
}
async function shutdown() {
  for (const stream of open.splice(0)) stream.close();
  await app.shutdown();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'rpg-gestor-live-'));
  await boot();
});
afterEach(async () => {
  await shutdown();
  await fs.rm(root, { recursive: true, force: true });
});

interface Reply {
  status: number;
  json: any;
  headers: http.IncomingHttpHeaders;
  raw: Buffer;
}
function call(method: string, urlPath: string, opts: { body?: unknown; cookie?: string; headers?: Record<string, string> } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = http.request(
      { host: '127.0.0.1', port, method, path: urlPath, headers: { ...(payload ? { 'Content-Type': 'application/json' } : {}), ...(opts.cookie ? { Cookie: opts.cookie } : {}), ...opts.headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks);
          let json: unknown = null;
          try {
            json = JSON.parse(raw.toString('utf8'));
          } catch {
            /* não é JSON */
          }
          resolve({ status: res.statusCode ?? 0, json, headers: res.headers, raw });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

interface Stream {
  status: number;
  events: Array<{ event: string; data: any }>;
  waitFor(event: string, predicate?: (data: any) => boolean, timeoutMs?: number): Promise<any>;
  ended: Promise<void>;
  close(): void;
}
function sse(urlPath: string, cookie: string): Promise<Stream> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, headers: { Cookie: cookie, Accept: 'text/event-stream' } }, (res) => {
      const events: Stream['events'] = [];
      let buffer = '';
      let cursor = 0;
      const waiters: Array<() => void> = [];
      const ended = new Promise<void>((done) => res.on('end', done).on('close', done));
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buffer += chunk;
        let at: number;
        while ((at = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, at);
          buffer = buffer.slice(at + 2);
          const event = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (event && data) events.push({ event, data: JSON.parse(data) });
        }
        waiters.splice(0).forEach((w) => w());
      });
      const stream: Stream = {
        status: res.statusCode ?? 0,
        events,
        ended,
        close: () => req.destroy(),
        async waitFor(event, predicate = () => true, timeoutMs = 2000) {
          const deadline = Date.now() + timeoutMs;
          for (;;) {
            for (; cursor < events.length; cursor++) {
              const e = events[cursor]!;
              if (e.event === event && predicate(e.data)) {
                cursor++;
                return e.data;
              }
            }
            const left = deadline - Date.now();
            if (left <= 0) throw new Error(`Evento "${event}" não chegou a tempo. Recebidos: ${events.map((e) => e.event).join(', ')}`);
            await new Promise<void>((r) => {
              waiters.push(r);
              setTimeout(r, left);
            });
          }
        },
      };
      open.push(stream);
      resolve(stream);
    });
    req.on('error', reject);
    req.end();
  });
}
/** Garante que, durante `ms`, NÃO chega nenhum evento que cumpra o critério. */
async function expectSilence(stream: Stream, event: string, predicate: (d: any) => boolean = () => true, ms = 250) {
  const before = stream.events.length;
  await new Promise((r) => setTimeout(r, ms));
  expect(stream.events.slice(before).filter((e) => e.event === event && predicate(e.data))).toEqual([]);
}

const GM = `rpg_gm=${TOKEN}`;
const gm = (method: string, p: string, body?: unknown) => call(method, p, { cookie: GM, ...(body !== undefined ? { body } : {}) });
const command = (c: unknown) => gm('POST', '/api/live/command', { command: c });

async function table() {
  await gm('POST', '/api/live/open', { campaignId: 'camp_1', campaignName: 'Cinzas' });
  await command({ type: 'scene.create', name: 'Taverna' });
  const info = await gm('GET', '/api/live');
  expect(info.json.open).toBe(true);
}
async function invite(name: string) {
  const created = await gm('POST', '/api/invites', { name });
  expect(created.status).toBe(201);
  const { token, id, code } = created.json.invite;
  return { token, id, code: code as string, cookie: `rpg_player=${encodeURIComponent(token)}` };
}
async function sceneId(): Promise<string> {
  const stream = await sse('/api/live/events', GM);
  const hello = await stream.waitFor('hello');
  stream.close();
  return hello.view.table.scenes[0].id;
}

describe('autenticação do mestre', () => {
  it('sem segredo, a API de ficheiros e a da mesa recusam; com segredo errado, o endereço do mestre recusa', async () => {
    expect((await call('GET', '/api/workspace')).json).toMatchObject({ error: 'not-gm' });
    expect((await call('GET', '/api/live')).status).toBe(403);
    expect((await call('GET', '/?gm=errado')).status).toBe(403);
    expect((await call('GET', '/api/workspace', { cookie: 'rpg_gm=errado' })).status).toBe(403);
  });

  it('o endereço do mestre troca o segredo por um cookie HttpOnly/SameSite=Strict e redireciona para /', async () => {
    const reply = await call('GET', `/?gm=${TOKEN}`);
    expect(reply.status).toBe(302);
    expect(reply.headers.location).toBe('/');
    const cookie = String(reply.headers['set-cookie']);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect((await call('GET', '/api/workspace', { cookie: `rpg_gm=${TOKEN}` })).status).toBe(200);
  });

  it('uma ligação que não vem da própria máquina nunca é o mestre, mesmo com Host e cookie certos', () => {
    const auth = new GmAuth(TOKEN);
    const req = (remote: string, host = 'localhost:5177', cookie = `rpg_gm=${TOKEN}`) => ({ socket: { remoteAddress: remote }, headers: { host, cookie } }) as never;
    expect(auth.isGm(req('127.0.0.1'))).toBe(true);
    expect(auth.isGm(req('::1'))).toBe(true);
    expect(auth.isGm(req('::ffff:127.0.0.1'))).toBe(true);
    expect(auth.isGm(req('192.168.1.23'))).toBe(false); // jogador na rede local a forjar o Host
    expect(auth.isGm(req('10.0.0.5'))).toBe(false);
    expect(auth.isGm(req('127.0.0.1', 'o-meu-tunel.exemplo.com'))).toBe(false); // túnel: chega por loopback mas com Host público
    expect(auth.isGm(req('127.0.0.1', 'localhost', ''))).toBe(false);
  });

  it('um cookie de jogador não dá acesso a nada do mestre', async () => {
    const pl = await invite('Rita');
    expect((await call('GET', '/api/workspace', { cookie: pl.cookie })).status).toBe(403);
    expect((await call('POST', '/api/live/command', { cookie: pl.cookie, body: { command: { type: 'scene.create', name: 'x' } } })).status).toBe(403);
    expect((await call('GET', '/api/invites', { cookie: pl.cookie })).status).toBe(403);
    expect((await call('POST', '/api/maps', { cookie: pl.cookie, body: { dataBase64: PNG_1X1.toString('base64') } })).status).toBe(403);
  });
});

describe('convites e entrada dos jogadores', () => {
  it('o jogador só entra com acesso ligado e convite válido; o cookie é HttpOnly', async () => {
    const pl = await invite('Rita');
    const closed = await call('POST', '/live/join', { body: { token: pl.token } });
    expect(closed.json).toMatchObject({ error: 'sharing-off' });
    await gm('POST', '/api/live/sharing', { enabled: true });
    expect((await call('POST', '/live/join', { body: { token: 'inventado' } })).status).toBe(401);
    const joined = await call('POST', '/live/join', { body: { token: pl.token } });
    expect(joined.status).toBe(200);
    expect(joined.json.player).toEqual({ id: pl.id, name: 'Rita' });
    expect(String(joined.headers['set-cookie'])).toContain('HttpOnly');
    expect((await call('GET', '/live/me', { cookie: pl.cookie })).json.player.name).toBe('Rita');
    expect((await call('GET', '/live/me')).status).toBe(401);
  });

  it('o código curto entra como o token, tolera minúsculas e traços, e tem limite de tentativas falhadas', async () => {
    const pl = await invite('Rita');
    expect(pl.code).toMatch(/^[A-Z2-9]{6}$/);
    expect((await call('GET', '/live/hello')).json).toMatchObject({ app: 'rpg-gestor', sharing: false });
    await gm('POST', '/api/live/sharing', { enabled: true });
    const spaced = `${pl.code.slice(0, 3)}-${pl.code.slice(3)}`.toLowerCase();
    const joined = await call('POST', '/live/join', { body: { code: spaced } });
    expect(joined.status).toBe(200);
    expect(joined.json.player).toEqual({ id: pl.id, name: 'Rita' });
    for (let i = 0; i < 8; i++) expect((await call('POST', '/live/join', { body: { code: 'ZZZZZZ' } })).status).toBe(401);
    expect((await call('POST', '/live/join', { body: { code: 'ZZZZZZ' } })).status).toBe(429);
    expect((await call('POST', '/live/join', { body: { code: pl.code } })).status).toBe(429); // bloqueado até passar o minuto
  });

  it('revogar o convite corta o acesso (inclusive a ligação aberta) e o token deixa de servir', async () => {
    await table();
    await gm('POST', '/api/live/sharing', { enabled: true });
    const pl = await invite('Rita');
    const stream = await sse('/live/events', pl.cookie);
    await stream.waitFor('hello');
    expect((await gm('DELETE', `/api/invites/${pl.id}`)).status).toBe(200);
    await stream.waitFor('closed');
    await stream.ended; // a ligação aberta é mesmo cortada
    expect((await call('GET', '/live/me', { cookie: pl.cookie })).status).toBe(401);
    expect((await call('POST', '/live/command', { cookie: pl.cookie, body: { command: { type: 'chat.say', text: 'oi' } } })).status).toBe(401);
    expect((await gm('DELETE', `/api/invites/${pl.id}`)).status).toBe(404);
  });

  it('pedidos de outro site são recusados (Origin diferente do Host)', async () => {
    await gm('POST', '/api/live/sharing', { enabled: true });
    const pl = await invite('Rita');
    expect((await call('POST', '/live/join', { body: { token: pl.token }, headers: { Origin: 'https://evil.example.com' } })).status).toBe(403);
    expect((await call('POST', '/live/command', { cookie: pl.cookie, body: { command: { type: 'chat.say', text: 'x' } }, headers: { Origin: 'https://evil.example.com' } })).status).toBe(403);
    expect((await call('POST', '/live/join', { body: { token: pl.token }, headers: { Origin: `http://127.0.0.1:${port}` } })).status).toBe(200);
  });

  it('os convites sobrevivem a um reinício do servidor; o endereço público fica guardado e é validado', async () => {
    const pl = await invite('Rita');
    expect((await gm('POST', '/api/network', { publicUrl: 'javascript:alert(1)' })).status).toBe(400);
    expect((await gm('POST', '/api/network', { publicUrl: 'https://meu-tunel.exemplo.com/qualquer/caminho' })).json.network.publicUrl).toBe('https://meu-tunel.exemplo.com');
    await shutdown();
    await boot();
    const list = (await gm('GET', '/api/invites')).json.invites;
    expect(list).toEqual([expect.objectContaining({ id: pl.id, name: 'Rita', token: pl.token })]);
    expect((await gm('GET', '/api/live')).json.network.publicUrl).toBe('https://meu-tunel.exemplo.com');
    if (process.platform !== 'win32') expect(((await fs.stat(path.join(root, '.invites.json'))).mode & 0o777).toString(8)).toBe('600');
  });
});

describe('mesa ao vivo — o que cada um vê e pode fazer', () => {
  async function setup() {
    await table();
    const scene = await sceneId();
    const rita = await invite('Rita');
    const joao = await invite('João');
    await command({ type: 'token.add', sceneId: scene, token: { name: 'Aria', x: 100, y: 100, owners: [rita.id] } });
    await command({ type: 'token.add', sceneId: scene, token: { name: 'Bruto', x: 300, y: 300, owners: [joao.id] } });
    await command({ type: 'token.add', sceneId: scene, token: { name: 'EMBOSCADA-SECRETA', x: 500, y: 500, hidden: true } });
    await gm('POST', '/api/live/sharing', { enabled: true });
    const gmStream = await sse('/api/live/events', GM);
    const ritaStream = await sse('/live/events', rita.cookie);
    const joaoStream = await sse('/live/events', joao.cookie);
    const gmHello = await gmStream.waitFor('hello');
    const ritaHello = await ritaStream.waitFor('hello');
    await joaoStream.waitFor('hello');
    const tokens: Record<string, any> = Object.fromEntries(gmHello.view.table.scenes[0].tokens.map((t: any) => [t.name, t]));
    return { scene, rita, joao, gmStream, ritaStream, joaoStream, ritaHello, tokens };
  }
  const move = (cookie: string, sceneId: string, tokenId: string, x: number, y: number) =>
    call('POST', '/live/command', { cookie, body: { command: { type: 'token.move', sceneId, tokenId, x, y } } });

  it('o jogador recebe a cena sem o token escondido; o texto secreto nunca passa pela rede', async () => {
    const { ritaStream, ritaHello } = await setup();
    expect(ritaHello.view.kind).toBe('player');
    expect(ritaHello.view.scene.tokens.map((t: any) => t.name)).toEqual(['Aria', 'Bruto']);
    expect(JSON.stringify(ritaStream.events)).not.toContain('SECRETA');
  });

  it('o jogador move o seu token, e mestre e jogadores veem o movimento; não move o dos outros', async () => {
    const { scene, rita, tokens, joaoStream, gmStream } = await setup();
    expect((await move(rita.cookie, scene, tokens.Aria.id, 180, 190)).status).toBe(200);
    const atGm = await gmStream.waitFor('scene', (d) => d.scenes[0].tokens[0].x === 180);
    expect(atGm.scenes[0].tokens[0]).toMatchObject({ name: 'Aria', x: 180, y: 190 });
    const atJoao = await joaoStream.waitFor('scene', (d) => d.scene.tokens[0].x === 180);
    expect(atJoao.scene.tokens.map((t: any) => t.name)).not.toContain('EMBOSCADA-SECRETA');

    const denied = await move(rita.cookie, scene, tokens.Bruto.id, 1, 1);
    expect(denied.status).toBe(422);
    expect(denied.json.message).toContain('Não podes');
    expect((await move(rita.cookie, scene, tokens['EMBOSCADA-SECRETA'].id, 1, 1)).status).toBe(422);
  });

  it('um jogador não consegue criar cenas, mexer em tokens alheios nem mostrar os escondidos', async () => {
    const { scene, rita, tokens } = await setup();
    const attempts: unknown[] = [
      { type: 'scene.create', name: 'x' },
      { type: 'scene.activate', sceneId: null },
      { type: 'token.add', sceneId: scene, token: { name: 'falso' } },
      { type: 'token.update', sceneId: scene, tokenId: tokens['EMBOSCADA-SECRETA'].id, patch: { hidden: false } },
      { type: 'token.remove', sceneId: scene, tokenId: tokens.Bruto.id },
      { type: 'chat.clear' },
      { type: 'nao.existe' },
      'texto',
      null,
    ];
    for (const c of attempts) {
      const reply = await call('POST', '/live/command', { cookie: rita.cookie, body: { command: c } });
      expect([400, 422], JSON.stringify(c)).toContain(reply.status);
    }
    const gmStream = await sse('/api/live/events', GM);
    const state = (await gmStream.waitFor('hello')).view.table;
    expect(state.scenes).toHaveLength(1);
    expect(state.scenes[0].tokens).toHaveLength(3);
    expect(state.scenes[0].tokens.find((t: any) => t.name === 'EMBOSCADA-SECRETA').hidden).toBe(true);
  });

  it('dados: rolados no servidor, visíveis a todos; sussurros ao mestre e rolagens secretas do mestre não chegam aos outros', async () => {
    const { rita, ritaStream, joaoStream, gmStream } = await setup();
    await call('POST', '/live/command', { cookie: rita.cookie, body: { command: { type: 'dice.roll', expr: '2d6+3' } } });
    const seenByJoao = await joaoStream.waitFor('chat', (d) => d.message.kind === 'roll');
    expect(seenByJoao.message.text).toMatch(/^2d6\+3 = \[\d, \d\] \+ 3 = \d+$/);
    expect(seenByJoao.message.roll.total).toBeGreaterThanOrEqual(5);
    expect(seenByJoao.message.roll.total).toBeLessThanOrEqual(15);
    await gmStream.waitFor('chat', (d) => d.message.kind === 'roll');

    await call('POST', '/live/command', { cookie: rita.cookie, body: { command: { type: 'chat.say', text: 'segredo da Rita', to: 'gm' } } });
    await gmStream.waitFor('chat', (d) => d.message.text === 'segredo da Rita');
    await ritaStream.waitFor('chat', (d) => d.message.text === 'segredo da Rita'); // quem escreve vê o seu sussurro
    await expectSilence(joaoStream, 'chat', (d) => d.message.text === 'segredo da Rita');

    await command({ type: 'dice.roll', expr: '1d20', to: 'gm' });
    await gmStream.waitFor('chat', (d) => d.message.from.role === 'gm');
    await expectSilence(joaoStream, 'chat', (d) => d.message.from.role === 'gm');
    await expectSilence(ritaStream, 'chat', (d) => d.message.from.role === 'gm');

    expect((await call('POST', '/live/command', { cookie: rita.cookie, body: { command: { type: 'dice.roll', expr: 'banana' } } })).status).toBe(422);
  });

  it('o mestre revela e volta a esconder um token: o jogador recebe o que muda, e só isso', async () => {
    const { scene, ritaStream, tokens } = await setup();
    const secret = tokens['EMBOSCADA-SECRETA'];
    await command({ type: 'token.update', sceneId: scene, tokenId: secret.id, patch: { hidden: false } });
    const revealed = await ritaStream.waitFor('scene', (d) => d.scene.tokens.length === 3);
    expect(revealed.scene.tokens.map((t: any) => t.name)).toContain('EMBOSCADA-SECRETA');
    await command({ type: 'token.update', sceneId: scene, tokenId: secret.id, patch: { hidden: true } });
    const hiddenAgain = await ritaStream.waitFor('scene', (d) => d.scene.tokens.length === 2);
    expect(JSON.stringify(hiddenAgain)).not.toContain('SECRETA');
  });

  it('uma cena inativa nunca chega aos jogadores; passa a chegar quando o mestre a ativa', async () => {
    const { ritaStream, gmStream } = await setup();
    await command({ type: 'scene.create', name: 'MASMORRA-OCULTA' });
    const created = await gmStream.waitFor('scene', (d) => d.scenes.length === 2);
    await expectSilence(ritaStream, 'scene');
    expect(JSON.stringify(ritaStream.events)).not.toContain('MASMORRA');

    await command({ type: 'scene.activate', sceneId: created.scenes[1].id });
    const switched = await ritaStream.waitFor('scene', (d) => d.scene?.name === 'MASMORRA-OCULTA');
    expect(switched.activeSceneId).toBe(created.scenes[1].id);
    expect(JSON.stringify(switched)).not.toContain('Taverna');
  });

  it('presença: o mestre vê quem entra e quem sai', async () => {
    const { rita, ritaStream, gmStream } = await setup();
    const online = await gmStream.waitFor('presence', (d) => d.presence.find((p: any) => p.id === rita.id)?.online === true);
    expect(online.presence.map((p: any) => p.name).sort()).toEqual(['João', 'Rita']);
    ritaStream.close();
    const offline = await gmStream.waitFor('presence', (d) => d.presence.find((p: any) => p.id === rita.id)?.online === false);
    expect(offline.presence.find((p: any) => p.name === 'João').online).toBe(true);
  });

  it('desligar o acesso dos jogadores fecha as suas ligações e impede novas; o mestre continua', async () => {
    const { rita, ritaStream, gmStream } = await setup();
    await gm('POST', '/api/live/sharing', { enabled: false });
    await ritaStream.waitFor('closed');
    await ritaStream.ended;
    expect((await call('GET', '/live/events', { cookie: rita.cookie })).status).toBe(403);
    expect((await call('POST', '/live/command', { cookie: rita.cookie, body: { command: { type: 'chat.say', text: 'oi' } } })).status).toBe(403);
    expect((await command({ type: 'chat.say', text: 'o mestre continua' })).status).toBe(200);
    await gmStream.waitFor('chat', (d) => d.message.text === 'o mestre continua');
  });

  it('limita o ritmo de comandos de cada jogador', async () => {
    const { scene, rita, tokens } = await setup();
    const statuses = await Promise.all(Array.from({ length: 40 }, (_, i) => move(rita.cookie, scene, tokens.Aria.id, 100 + i, 100).then((r) => r.status)));
    expect(statuses.filter((s) => s === 200).length).toBeLessThanOrEqual(25);
    expect(statuses).toContain(429);
  });

  it('sem mesa aberta, os comandos dos jogadores dão 409', async () => {
    await gm('POST', '/api/live/sharing', { enabled: true });
    const rita = await invite('Rita');
    expect((await call('POST', '/live/command', { cookie: rita.cookie, body: { command: { type: 'chat.say', text: 'oi' } } })).status).toBe(409);
  });
});

describe('revogar ou eliminar um jogador não apaga o personagem', () => {
  async function withSheet() {
    await table();
    await gm('POST', '/api/live/sharing', { enabled: true });
    const rita = await invite('Rita');
    await command({ type: 'sheet.assign', characterId: 'char_rita', playerId: rita.id, character: { name: 'Aria', hp: 12 } });
    return rita;
  }
  const sheetsOf = async () => {
    const stream = await sse('/api/live/events', GM);
    const hello = await stream.waitFor('hello');
    stream.close();
    return hello.view.table.sheets as Array<{ characterId: string; playerId: string; character: any }>;
  };

  it('revogar o convite deixa a ficha intacta (com os mesmos valores) e o mestre continua a vê-la', async () => {
    const rita = await withSheet();
    expect((await gm('DELETE', `/api/invites/${rita.id}`)).status).toBe(200);
    const sheets = await sheetsOf();
    expect(sheets).toHaveLength(1);
    expect(sheets[0]).toMatchObject({ characterId: 'char_rita', character: { name: 'Aria', hp: 12 } });
  });

  it('a ficha sobrevive também a um reinício do servidor e pode ser entregue a outro convite', async () => {
    const rita = await withSheet();
    await gm('DELETE', `/api/invites/${rita.id}`);
    await shutdown();
    await boot();
    await gm('POST', '/api/live/open', { campaignId: 'camp_1', campaignName: 'Cinzas' });
    expect(await sheetsOf()).toHaveLength(1);
    await gm('POST', '/api/live/sharing', { enabled: true });
    const novo = await invite('Rita (nova)');
    expect((await command({ type: 'sheet.assign', characterId: 'char_rita', playerId: novo.id, character: { name: 'Aria', hp: 12 } })).status).toBe(200);
    const stream = await sse('/live/events', novo.cookie);
    const hello = await stream.waitFor('hello');
    expect(hello.view.sheets.map((x: any) => x.characterId)).toEqual(['char_rita']);
  });
});

describe('modo ronda em direto (mestre + dois jogadores)', () => {
  it('ordem, vez, condições na própria ronda, entradas escondidas e quem pode passar a vez', async () => {
    await table();
    const scene = await sceneId();
    const rita = await invite('Rita');
    const joao = await invite('João');
    await command({
      type: 'sheet.system',
      collections: [{ key: 'conds', label: 'Condições', role: 'conditions', entries: [{ id: 'veneno', name: 'Veneno', duration: 2, turnEffects: [{ when: 'start', kind: 'damage', resource: 'Vida', amount: '3' }] }] }],
    });
    const mk = (id: string, name: string, conditions: unknown[] = []) => ({ id, name, resources: [{ name: 'Vida', current: 10, max: 10 }], conditions });
    await command({ type: 'sheet.assign', characterId: 'pc_rita', playerId: rita.id, character: mk('pc_rita', 'Aria', [{ ref: 'veneno', value: 1 }]) });
    await command({ type: 'sheet.assign', characterId: 'pc_joao', playerId: joao.id, character: mk('pc_joao', 'Bruto') });
    await command({ type: 'token.add', sceneId: scene, token: { name: 'Aria', characterId: 'pc_rita', owners: [rita.id] } });
    await command({ type: 'token.add', sceneId: scene, token: { name: 'Bruto', characterId: 'pc_joao', owners: [joao.id] } });
    await command({ type: 'token.add', sceneId: scene, token: { name: 'LOBO-SECRETO', hidden: true } });
    await gm('POST', '/api/live/sharing', { enabled: true });
    const gmStream = await sse('/api/live/events', GM);
    const ritaStream = await sse('/live/events', rita.cookie);
    const joaoStream = await sse('/live/events', joao.cookie);
    const gmHello = await gmStream.waitFor('hello');
    await ritaStream.waitFor('hello');
    await joaoStream.waitFor('hello');
    const toks = gmHello.view.table.scenes[0].tokens as Array<{ id: string; name: string }>;
    const tok = (n: string) => toks.find((t) => t.name === n)!.id;
    const asPlayer = (c: { cookie: string }, cmd: unknown) => call('POST', '/live/command', { cookie: c.cookie, body: { command: cmd } });

    // Um jogador não configura nem liga a ronda.
    expect((await asPlayer(rita, { type: 'round.start' })).status).toBeGreaterThanOrEqual(400);
    await command({ type: 'round.config', order: [
      { id: 'e1', name: 'Aria', tokenId: tok('Aria'), characterId: 'pc_rita' },
      { id: 'e2', name: 'Bruto', tokenId: tok('Bruto'), characterId: 'pc_joao' },
      { id: 'e3', name: 'LOBO-SECRETO', tokenId: tok('LOBO-SECRETO'), hidden: true },
    ] });
    expect((await command({ type: 'round.start' })).status).toBe(200);
    const r1 = await ritaStream.waitFor('round', (d) => d.round?.active === true);
    expect(r1.round.currentId).toBe('e1');
    expect(r1.round.order.map((e: any) => e.name)).toEqual(['Aria', 'Bruto']);
    expect(JSON.stringify(ritaStream.events)).not.toContain('SECRETO');
    expect(JSON.stringify(joaoStream.events)).not.toContain('SECRETO');

    // O veneno agiu no início da ronda da Aria (10 → 7), e só nela.
    const sheetsNow = async () => (await sse('/api/live/events', GM).then(async (st) => { const h = await st.waitFor('hello'); st.close(); return h.view.table.sheets; })) as Array<{ characterId: string; character: any }>;
    const hp = (sheets: Array<{ characterId: string; character: any }>, id: string) => sheets.find((x) => x.characterId === id)!.character.resources[0].current;
    let sheets = await sheetsNow();
    expect(hp(sheets, 'pc_rita')).toBe(7);
    expect(hp(sheets, 'pc_joao')).toBe(10);

    // O João não pode passar a vez da Aria; a Aria pode.
    expect((await asPlayer(joao, { type: 'round.next' })).status).toBeGreaterThanOrEqual(400);
    expect((await asPlayer(rita, { type: 'round.next' })).status).toBe(200);
    const r2 = await joaoStream.waitFor('round', (d) => d.round?.currentId === 'e2');
    expect(r2.round.currentId).toBe('e2');
    // Vez do João: a Aria já não pode passar.
    expect((await asPlayer(rita, { type: 'round.next' })).status).toBeGreaterThanOrEqual(400);

    // Passa pelo escondido e volta à Aria: nova ronda, veneno outra vez (7 → 4); ao fim da duração (2) desaparece.
    await command({ type: 'round.next' }); // → Lobo (escondido)
    await command({ type: 'round.next' }); // → Aria, ronda 2
    sheets = await sheetsNow();
    expect(hp(sheets, 'pc_rita')).toBe(4);
    const ritaView = await ritaStream.waitFor('round', (d) => d.round?.number === 2);
    expect(ritaView.round.number).toBe(2);
    await command({ type: 'round.next' });
    await command({ type: 'round.next' });
    await command({ type: 'round.next' }); // → Aria, ronda 3
    sheets = await sheetsNow();
    expect(sheets.find((x) => x.characterId === 'pc_rita')!.character.conditions).toEqual([]);
    expect(hp(sheets, 'pc_rita')).toBe(4);

    expect((await command({ type: 'round.stop' })).status).toBe(200);
    const off = await ritaStream.waitFor('round', (d) => d.round?.active === false);
    expect(off.round.active).toBe(false);
  });
});

describe('persistência da mesa', () => {
  it('o estado (cenas, tokens escondidos, conversa) sobrevive a um reinício; os jogadores continuam sem ver o escondido', async () => {
    await table();
    const scene = await sceneId();
    await command({ type: 'token.add', sceneId: scene, token: { name: 'EMBOSCADA-SECRETA', hidden: true } });
    await command({ type: 'chat.say', text: 'mensagem guardada' });
    await app.live.flush();
    expect((await fs.readdir(path.join(root, 'tables')))).toEqual(['camp_1.table.json']);
    await shutdown();
    await boot();
    await gm('POST', '/api/live/open', { campaignId: 'camp_1', campaignName: 'Cinzas' });
    await gm('POST', '/api/live/sharing', { enabled: true });
    const rita = await invite('Rita');
    const stream = await sse('/live/events', rita.cookie);
    const hello = await stream.waitFor('hello');
    expect(hello.view.scene.name).toBe('Taverna');
    expect(hello.view.chat.map((m: any) => m.text)).toContain('mensagem guardada');
    expect(JSON.stringify(hello)).not.toContain('SECRETA');
    const gmStream = await sse('/api/live/events', GM);
    expect(JSON.stringify(await gmStream.waitFor('hello'))).toContain('SECRETA');
  });

  it('um ficheiro de mesa danificado não é sobreposto: abrir falha com explicação e a mesa anterior mantém-se', async () => {
    await table();
    await fs.mkdir(path.join(root, 'tables'), { recursive: true });
    await fs.writeFile(path.join(root, 'tables', 'camp_2.table.json'), '{ partido');
    const reply = await gm('POST', '/api/live/open', { campaignId: 'camp_2', campaignName: 'Outra' });
    expect(reply.status).toBe(422);
    expect(reply.json.message).toContain('danificado');
    expect(await fs.readFile(path.join(root, 'tables', 'camp_2.table.json'), 'utf8')).toBe('{ partido');
    expect((await gm('GET', '/api/live')).json.campaignId).toBe('camp_1');
  });

  it('recusa identificadores de campanha que tentam sair da pasta', async () => {
    for (const id of ['../x', 'a/b', '', 'a b', 'x'.repeat(100)]) {
      expect((await gm('POST', '/api/live/open', { campaignId: id })).status, id).toBe(400);
    }
  });
});

describe('imagens de mapa', () => {
  it('o mestre envia um PNG; os jogadores (com acesso) veem-no; quem não tem convite não', async () => {
    const up = await gm('POST', '/api/maps', { dataBase64: PNG_1X1.toString('base64') });
    expect(up.status).toBe(201);
    expect(up.json.asset).toMatch(/^[a-f0-9]{32}\.png$/);
    expect((await gm('POST', '/api/maps', { dataBase64: PNG_1X1.toString('base64') })).json.asset).toBe(up.json.asset); // mesmo conteúdo, mesmo ficheiro

    await gm('POST', '/api/live/sharing', { enabled: true });
    const rita = await invite('Rita');
    const mine = await call('GET', `/maps/${up.json.asset}`, { cookie: rita.cookie });
    expect(mine.status).toBe(200);
    expect(mine.headers['content-type']).toBe('image/png');
    expect(mine.headers['x-content-type-options']).toBe('nosniff');
    expect(mine.headers['content-security-policy']).toContain("default-src 'none'");
    expect(mine.raw.equals(PNG_1X1)).toBe(true);
    expect((await call('GET', `/maps/${up.json.asset}`)).status).toBe(403);
    await gm('POST', '/api/live/sharing', { enabled: false });
    expect((await call('GET', `/maps/${up.json.asset}`, { cookie: rita.cookie })).status).toBe(403);
    expect((await call('GET', `/maps/${up.json.asset}`, { cookie: GM })).status).toBe(200);
  });

  it('só aceita imagens verdadeiras (pelos bytes, não pelo nome): recusa SVG, HTML, executáveis e vazio', async () => {
    const attempts: Array<[string, Buffer]> = [
      ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
      ['html', Buffer.from('<html><script>alert(1)</script></html>')],
      ['exe', Buffer.from('MZ\x90\x00\x03\x00\x00\x00')],
      ['vazio', Buffer.alloc(0)],
      ['png falso', Buffer.from('isto não é um png.png')],
    ];
    for (const [label, data] of attempts) {
      const reply = await gm('POST', '/api/maps', { dataBase64: data.toString('base64') });
      expect(reply.status, label).toBe(400);
    }
    expect(await fs.readdir(path.join(root, 'assets')).catch(() => [])).toEqual([]);
  });

  it('nomes de imagem com caminhos não saem da pasta', async () => {
    for (const name of ['..%2F..%2F.invites.json', '..%2Fsystems%2Fx.json', 'inventado.png', '%2e%2e%2f.invites.json']) {
      const reply = await call('GET', `/maps/${name}`, { cookie: GM });
      expect([403, 404], name).toContain(reply.status);
      expect(reply.raw.toString()).not.toContain('token');
    }
  });
});
