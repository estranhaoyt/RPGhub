import { describe, expect, it } from 'vitest';
import { createCampaign, createSystem } from '../../core/doc/factories';
import { campaignNav, systemNav } from '../../core/sections/registry';
import { buildMenus, type MenuContext } from './menus';

const base = (over: Partial<MenuContext> = {}): MenuContext => {
  const doc = createCampaign({ name: 'X' }) as unknown as Record<string, unknown>;
  return { kind: 'campaign', doc, nav: campaignNav(), issueByNav: new Map(), desktop: false, dirty: false, readOnly: false, hasSystem: true, previewAsPlayer: false, ...over };
};

describe('menus do topo', () => {
  it('campanha: Mesa, Para todos, Só o mestre, Sistema, Ficheiro (por esta ordem)', () => {
    expect(buildMenus(base()).map((m) => m.id)).toEqual(['table', 'all', 'gm', 'system', 'file']);
  });
  it('a Mesa é o botão principal: clicar leva ao mapa', () => {
    expect(buildMenus(base())[0]!.action).toEqual({ type: 'nav', navId: 'live' });
  });
  it('«Para todos» e «Só o mestre» têm audiências e itens diferentes, sem repetições', () => {
    const [, all, gm] = buildMenus(base());
    expect(all!.audience).toBe('all');
    expect(gm!.audience).toBe('gm');
    const ids = (m: typeof all) => m!.groups.flatMap((g) => g.items.map((i) => i.id));
    expect(ids(all)).toContain('nav:characters');
    expect(ids(gm)).toContain('nav:npcs');
    expect(ids(gm)).toContain('nav:gmNotes');
    expect(ids(all).filter((id) => ids(gm).includes(id))).toEqual([]);
  });
  it('as ferramentas do mestre na Mesa ficam no grupo «Só o mestre»; o que é de todos fica à parte', () => {
    const groups = buildMenus(base())[0]!.groups;
    expect(groups.find((g) => g.audience === 'all')!.items.map((i) => i.id)).toContain('cmd:chat');
    expect(groups.find((g) => g.audience === 'gm')!.items.map((i) => i.id)).toEqual(expect.arrayContaining(['panel:scenes', 'panel:tokens', 'panel:players', 'panel:reference', 'cmd:preview']));
  });
  it('mostra contagens e marca problemas', () => {
    const doc = { ...(createCampaign({ name: 'X' }) as object), npcs: [{ id: 'n1', name: 'A' }, { id: 'n2', name: 'B' }] } as Record<string, unknown>;
    const gm = buildMenus(base({ doc, issueByNav: new Map([['npcs', 'error' as const]]) }))[2]!;
    const npcs = gm.groups[0]!.items.find((i) => i.id === 'nav:npcs')!;
    expect(npcs.count).toBe(2);
    expect(npcs.severity).toBe('error');
  });
  it('Guardar só está ativo com alterações; opções do programa só no desktop', () => {
    const file = (ctx: MenuContext) => buildMenus(ctx).find((m) => m.id === 'file')!.groups.flatMap((g) => g.items);
    expect(file(base()).find((i) => i.id === 'cmd:save')!.disabled).toBe(true);
    expect(file(base({ dirty: true })).find((i) => i.id === 'cmd:save')!.disabled).toBe(false);
    expect(file(base()).some((i) => i.id === 'cmd:quit')).toBe(false);
    expect(file(base({ desktop: true })).map((i) => i.id)).toEqual(expect.arrayContaining(['cmd:quit', 'cmd:fullscreen', 'cmd:openFolder']));
  });
  it('sem sistema, «Editar o sistema» fica desativado', () => {
    const system = buildMenus(base({ hasSystem: false })).find((m) => m.id === 'system')!;
    expect(system.groups[0]!.items.find((i) => i.id === 'cmd:editSystem')!.disabled).toBe(true);
  });
  it('sistema: «Para todos» (regras e categorias) e «Só o mestre» (criaturas, notas…)', () => {
    const doc = createSystem({ name: 'S' }) as unknown as Record<string, unknown>;
    const menus = buildMenus(base({ kind: 'system', doc, nav: systemNav(doc) }));
    expect(menus.map((m) => m.id)).toEqual(['all', 'gm', 'file']);
    expect(menus[0]!.groups.map((g) => g.id)).toEqual(['rules', 'categories']);
    expect(menus[1]!.groups[0]!.items.map((i) => i.id)).toContain('nav:gmNotes');
  });
});
