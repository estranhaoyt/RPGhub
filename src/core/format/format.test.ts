import { describe, expect, it } from 'vitest';
import { parseJson, serialize } from './serialize';
import { migrate, type Migration } from './migrations';
import { isSafeFilename, toFilename } from './filenames';

describe('serialize / parseJson', () => {
  it('serializa com 2 espaços e newline final, preservando a ordem das chaves', () => {
    const text = serialize({ b: 1, a: { z: 1, y: [1, 2] } });
    expect(text).toBe('{\n  "b": 1,\n  "a": {\n    "z": 1,\n    "y": [\n      1,\n      2\n    ]\n  }\n}\n');
  });

  it('faz ida e volta sem perder nada, incluindo campos desconhecidos', () => {
    const doc = { x: { desconhecido: [1, { deep: true }] }, texto: 'acentuação — ✓' };
    const parsed = parseJson(serialize(doc));
    expect(parsed).toEqual({ ok: true, value: doc });
  });

  it('aceita BOM (Notepad)', () => {
    expect(parseJson('\ufeff{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });

  it('indica linha e coluna em JSON inválido', () => {
    const result = parseJson('{\n  "a": 1,\n  "b": \n}');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('JSON inválido');
      expect(result.line).toBe(4);
    }
  });
});

describe('localização de erros JSON', () => {
  const where = (text: string) => {
    const r = parseJson(text);
    return r.ok ? null : { line: r.line, column: r.column };
  };
  it('vírgula a mais, chaveta em falta, aspas por fechar e fim inesperado', () => {
    expect(where('{"a": 1,}')).toEqual({ line: 1, column: 9 });
    expect(where('{\n "a": [1, 2\n}')).toEqual({ line: 3, column: 1 });
    expect(where('{"a": "texto\n}')).toEqual({ line: 1, column: 13 });
    expect(where('{"a": 1')).toEqual({ line: 1, column: 8 });
    expect(where('{"a": 1} lixo')).toEqual({ line: 1, column: 10 });
  });
  it('não dá falsos positivos em JSON válido com escapes e números', () => {
    expect(parseJson('{"a": "x\\"y\\\\", "b": [-1.5e+3, 0, true, null]}').ok).toBe(true);
  });
});

describe('migrate', () => {
  const doc = { formatVersion: 1, nested: { a: 1 } };

  it('não faz nada quando o ficheiro já está na versão atual', () => {
    expect(migrate(doc, [], 1)).toEqual({ ok: true, doc });
  });

  it('recusa formatos mais recentes sem os alterar', () => {
    const result = migrate({ formatVersion: 9 }, [], 1);
    expect(result).toMatchObject({ ok: false, tooNew: true });
  });

  it('aplica migrações em cadeia, sem mutar a entrada', () => {
    const registry: Migration[] = [
      { from: 0, to: 1, up: (d) => ({ ...d, renomeado: d.antigo, antigo: undefined }) },
      { from: 1, to: 2, up: (d) => ({ ...d, extra: true }) },
    ];
    const input = { formatVersion: 0, antigo: 'x', keep: { me: 1 } };
    const snapshot = structuredClone(input);
    const result = migrate(input, registry, 2);
    expect(input).toEqual(snapshot);
    expect(result).toMatchObject({ ok: true, migratedFrom: 0, doc: { formatVersion: 2, renomeado: 'x', extra: true, keep: { me: 1 } } });
  });

  it('falha com mensagem clara se faltar um passo', () => {
    const result = migrate({ formatVersion: 0 }, [], 1);
    expect(result).toMatchObject({ ok: false, tooNew: false });
  });

  it('deixa a validação reportar um formatVersion em falta', () => {
    expect(migrate({}, [], 1)).toEqual({ ok: true, doc: {} });
  });
});

describe('filenames', () => {
  it('gera nomes seguros com sufixo do tipo', () => {
    expect(toFilename('A Queda de Ébano!', 'system')).toBe('a-queda-de-ebano.system.json');
    expect(toFilename('???', 'campaign')).toBe('campanha.campaign.json');
  });

  it('recusa nomes perigosos', () => {
    for (const bad of ['../x.json', 'a/b.json', 'a\\b.json', 'con.json', 'NUL.campaign.json', '.oculto.json', 'sem-extensao', 'a:b.json', 'x..json']) {
      expect(isSafeFilename(bad), bad).toBe(false);
    }
    expect(isSafeFilename('Minha Sistema — v2.system.json')).toBe(true);
  });
});
