import { describe, expect, it } from 'vitest';
import { cleanTunnelUrl, handle, type Env, type KV } from './handler';

function fakeKv(): KV & { store: Map<string, { v: string; meta?: unknown }> } {
  const store = new Map<string, { v: string; meta?: unknown }>();
  return {
    store,
    async get(k) { return store.get(k)?.v ?? null; },
    async put(k, v, o) { store.set(k, { v, meta: o?.metadata }); },
    async delete(k) { store.delete(k); },
    async list({ prefix }) { return { keys: [...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([name, e]) => ({ name, metadata: e.meta })) }; },
  };
}
const req = (method: string, path: string, body?: unknown) => new Request(`https://d.example${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const SECRET = 'a'.repeat(32);

describe('diretório de salas', () => {
  it('regista, resolve e remove uma sala', async () => {
    const env: Env = { ROOMS: fakeKv() };
    expect((await handle(req('PUT', '/rooms/mesa-do-rui', { secret: SECRET, url: 'https://lobo-azul.trycloudflare.com/x', name: 'Mesa do Rui', visible: true }), env)).status).toBe(200);
    const got = await (await handle(req('GET', '/rooms/mesa-do-rui'), env)).json();
    expect(got).toMatchObject({ url: 'https://lobo-azul.trycloudflare.com', name: 'Mesa do Rui' });
    expect(await (await handle(req('GET', '/rooms'), env)).json()).toEqual({ rooms: [{ id: 'mesa-do-rui', name: 'Mesa do Rui' }] });
    await handle(req('DELETE', '/rooms/mesa-do-rui', { secret: SECRET }), env);
    expect((await handle(req('GET', '/rooms/mesa-do-rui'), env)).status).toBe(404);
  });
  it('salas invisíveis não aparecem na lista mas resolvem pelo nome', async () => {
    const env: Env = { ROOMS: fakeKv() };
    await handle(req('PUT', '/rooms/privada', { secret: SECRET, url: 'https://a-b.trycloudflare.com', visible: false }), env);
    expect(await (await handle(req('GET', '/rooms'), env)).json()).toEqual({ rooms: [] });
    expect((await handle(req('GET', '/rooms/privada'), env)).status).toBe(200);
  });
  it('outra pessoa não pode tomar o nome nem apagar a sala', async () => {
    const env: Env = { ROOMS: fakeKv() };
    await handle(req('PUT', '/rooms/mesa', { secret: SECRET, url: 'https://a-b.trycloudflare.com' }), env);
    const other = 'b'.repeat(32);
    expect((await handle(req('PUT', '/rooms/mesa', { secret: other, url: 'https://evil.example.com' }), env)).status).toBe(403);
    await handle(req('DELETE', '/rooms/mesa', { secret: other }), env);
    expect((await handle(req('GET', '/rooms/mesa'), env)).status).toBe(200);
  });
  it('valida endereços e nomes', async () => {
    expect(cleanTunnelUrl('http://a.b.com')).toBeNull();
    expect(cleanTunnelUrl('https://127.0.0.1')).toBeNull();
    expect(cleanTunnelUrl('https://localhost')).toBeNull();
    expect(cleanTunnelUrl('https://a.b.com:8443')).toBeNull();
    expect(cleanTunnelUrl('https://A.B.com/path?x')).toBe('https://a.b.com');
    const env: Env = { ROOMS: fakeKv() };
    expect((await handle(req('GET', '/rooms/AB'), env)).status).toBe(404);
    expect((await handle(req('PUT', '/rooms/mesa', { secret: 'curto', url: 'https://a.b.com' }), env)).status).toBe(400);
  });
});
