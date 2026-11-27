import { describe, expect, it } from 'vitest';
import { mergeServerValues, stableJson } from './sheetSync';

describe('sincronização das fichas', () => {
  it('stableJson ignora a ordem das chaves', () => {
    expect(stableJson({ a: 1, b: { d: 1, c: 2 } })).toBe(stableJson({ b: { c: 2, d: 1 }, a: 1 }));
    expect(stableJson([{ a: 1 }])).not.toBe(stableJson([{ a: 2 }]));
  });
  it('os valores do servidor entram na campanha; a estrutura do mestre fica', () => {
    const doc = { name: 'Aria', attributes: [{ ref: 'forca', value: 14 }], inventory: [{ id: 'i1', itemRef: 'espada', quantity: 1 }, { id: 'i2', name: 'Corda', quantity: 1 }], notes: 'do mestre' };
    const server = { name: 'Outro', attributes: [{ ref: 'forca', value: 16 }], inventory: [{ id: 'i1', itemRef: 'espada', quantity: 3 }], notes: 'x' };
    const merged = mergeServerValues(doc, server) as typeof doc;
    expect(merged.attributes[0]!.value).toBe(14); // atributos são do mestre: o servidor não os muda
    expect(merged.inventory[0]!.quantity).toBe(3);
    expect(merged.inventory[1]!.quantity).toBe(1);
    expect(merged.name).toBe('Aria');
    expect(merged.notes).toBe('do mestre');
    expect(doc.inventory[0]!.quantity).toBe(1); // não altera o original
  });
  it('linhas diferentes (mestre reordenou ou trocou) não recebem o valor de outra', () => {
    const doc = { currency: [{ ref: 'prata', value: 1 }] };
    expect(mergeServerValues(doc, { currency: [{ ref: 'ouro', value: 9 }] })).toBe(doc);
  });
});
