import { describe, expect, it } from 'vitest';
import { createSystem } from '../doc/factories';
import { audienceOf, splitByAudience } from './audience';
import { campaignNav, systemNav } from './registry';

describe('audiência: para todos / só mestre', () => {
  it('campanha: o que a mesa conhece vs. preparação e segredos', () => {
    const { all, gm } = splitByAudience('campaign', campaignNav(), {});
    expect(all.map((i) => i.id)).toEqual(['characters', 'shared', 'locations', 'quests', 'journal', 'history']);
    expect(gm.map((i) => i.id)).toEqual(['npcs', 'encounters', 'gmNotes', 'worldState']);
  });
  it('campanha: configuração e mesa ficam fora dos dois grupos', () => {
    const ids = Object.values(splitByAudience('campaign', campaignNav(), {})).flat().map((i) => i.id);
    expect(ids).not.toContain('meta');
    expect(ids).not.toContain('live');
  });
  it('nenhum item de navegação fica sem classificação nem aparece nos dois', () => {
    const nav = campaignNav().filter((i) => i.id !== 'meta' && i.id !== 'live');
    const { all, gm } = splitByAudience('campaign', campaignNav(), {});
    expect(all.length + gm.length).toBe(nav.length);
  });
  it('sistema: criaturas, NPCs, tabelas, categorias e notas do mestre são do mestre; o resto é de todos', () => {
    const doc = createSystem({ name: 'S' }) as unknown as Record<string, unknown>;
    const nav = systemNav(doc);
    const { all, gm } = splitByAudience('system', nav, doc);
    const gmIds = gm.map((i) => i.id);
    expect(gmIds).toEqual(expect.arrayContaining(['coll:creatures', 'coll:npcs', 'coll:tables', 'categories', 'gmNotes']));
    expect(all.map((i) => i.id)).toEqual(expect.arrayContaining(['meta', 'rules', 'houseRules', 'coll:items', 'coll:skills']));
    expect(all.map((i) => i.id)).not.toContain('gmNotes');
  });
  it('categorias personalizadas decidem pela função, não pelo nome', () => {
    const doc = { collections: { monstros: { label: 'Monstros', role: 'creatures', entries: [] }, armas: { label: 'Armas', role: 'items', entries: [] } } };
    const nav = systemNav(doc);
    expect(audienceOf('system', nav.find((n) => n.id === 'coll:monstros')!, doc)).toBe('gm');
    expect(audienceOf('system', nav.find((n) => n.id === 'coll:armas')!, doc)).toBe('all');
  });
});
