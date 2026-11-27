// Serialização estável: 2 espaços, newline final, ordem de chaves preservada.
// É a única função que decide como um documento vira texto, para que o estado
// "alterações não guardadas" (comparação de texto) seja fiável.

export function serialize(doc: unknown): string {
  return JSON.stringify(doc, null, 2) + '\n';
}

export interface ParseFailure {
  ok: false;
  message: string;
  line?: number;
  column?: number;
}
export type ParseResult = { ok: true; value: unknown } | ParseFailure;

export function parseJson(text: string): ParseResult {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // BOM do Notepad
  try {
    return { ok: true, value: JSON.parse(source) };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const location = locate(raw, source);
    return { ok: false, message: `JSON inválido: ${raw}`, ...(location ?? {}) };
  }
}

/**
 * Posição do primeiro erro de sintaxe. Os motores de JSON já não indicam a posição
 * de forma consistente (nem entre browsers, nem entre versões), por isso localizamos
 * nós: um verificador mínimo da gramática JSON que só corre depois de o parse falhar.
 */
function locate(_message: string, source: string): { line: number; column: number } | null {
  const offset = findErrorOffset(source);
  if (offset < 0) return null;
  const before = source.slice(0, offset);
  return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n') };
}

const NUMBER = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;

export function findErrorOffset(s: string): number {
  let i = 0;
  const ws = () => {
    while (i < s.length && (s[i] === ' ' || s[i] === '\t' || s[i] === '\n' || s[i] === '\r')) i++;
  };
  const fail = (): never => {
    throw i;
  };
  const string = () => {
    i++;
    while (i < s.length) {
      const c = s[i]!;
      if (c === '"') return void i++;
      if (c === '\\') i += 2;
      else if (c < ' ') fail();
      else i++;
    }
    fail();
  };
  const value = (): void => {
    ws();
    const c = s[i];
    if (c === '{') {
      i++;
      ws();
      if (s[i] === '}') return void i++;
      for (;;) {
        ws();
        if (s[i] !== '"') fail();
        string();
        ws();
        if (s[i] !== ':') fail();
        i++;
        value();
        ws();
        if (s[i] === ',') {
          i++;
          continue;
        }
        if (s[i] === '}') return void i++;
        fail();
      }
    }
    if (c === '[') {
      i++;
      ws();
      if (s[i] === ']') return void i++;
      for (;;) {
        value();
        ws();
        if (s[i] === ',') {
          i++;
          continue;
        }
        if (s[i] === ']') return void i++;
        fail();
      }
    }
    if (c === '"') return string();
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(s);
    if (m) return void (i += m[0].length);
    for (const literal of ['true', 'false', 'null']) if (s.startsWith(literal, i)) return void (i += literal.length);
    fail();
  };
  try {
    value();
    ws();
    return i < s.length ? i : -1;
  } catch (position) {
    return typeof position === 'number' ? position : -1;
  }
}
