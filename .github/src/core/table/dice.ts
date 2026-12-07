// Dados: NdM, com "keep/drop" (kh/kl/dh/dl) e modificadores. Ex.: 2d6+3, 4d6dl1, 2d20kh1+5.
// O sorteio usa o gerador criptográfico e acontece sempre no servidor (os clientes não escolhem o resultado).

export interface DiceTerm {
  kind: 'dice';
  sign: 1 | -1;
  count: number;
  sides: number;
  rolls: number[];
  /** Quais dos dados contam para o total (kh/kl/dh/dl descartam alguns). */
  kept: boolean[];
}
export interface ConstTerm {
  kind: 'const';
  sign: 1 | -1;
  value: number;
}
export interface RollResult {
  expr: string;
  terms: Array<DiceTerm | ConstTerm>;
  total: number;
}
export type RollOutcome = { ok: true; result: RollResult } | { ok: false; error: string };

export const MAX_DICE_PER_TERM = 100;
export const MAX_DICE_TOTAL = 200;
export const MAX_SIDES = 1000;
const MAX_CONST = 100000;

/** Inteiro uniforme em 1..max, sem enviesamento (rejeição). */
export function secureInt(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(buffer);
  while (buffer[0]! >= limit);
  return (buffer[0]! % max) + 1;
}

const TERM = /^(?:(\d*)d(\d+)(?:(kh|kl|dh|dl)(\d+))?|(\d+))/i;

export function rollDice(input: string, randomInt: (max: number) => number = secureInt): RollOutcome {
  const source = input.replace(/\s+/g, '').toLowerCase();
  if (!source) return { ok: false, error: 'Indica o que rolar, por exemplo 1d20+5.' };
  if (source.length > 100) return { ok: false, error: 'Expressão demasiado longa.' };

  const terms: RollResult['terms'] = [];
  let rest = source;
  let sign: 1 | -1 = 1;
  let first = true;
  let totalDice = 0;
  while (rest.length > 0) {
    if (!first || rest[0] === '+' || rest[0] === '-') {
      const op = rest[0];
      if (op !== '+' && op !== '-') return { ok: false, error: `Esperava + ou - antes de "${rest.slice(0, 6)}".` };
      sign = op === '-' ? -1 : 1;
      rest = rest.slice(1);
    }
    first = false;
    const match = TERM.exec(rest);
    if (!match) return { ok: false, error: `Não percebi "${rest.slice(0, 8)}". Exemplo válido: 2d6+3.` };
    rest = rest.slice(match[0].length);
    if (match[5] !== undefined) {
      const value = Number(match[5]);
      if (value > MAX_CONST) return { ok: false, error: 'Modificador demasiado grande.' };
      terms.push({ kind: 'const', sign, value });
      continue;
    }
    const count = match[1] === '' || match[1] === undefined ? 1 : Number(match[1]);
    const sides = Number(match[2]);
    if (count < 1 || count > MAX_DICE_PER_TERM) return { ok: false, error: `Número de dados entre 1 e ${MAX_DICE_PER_TERM}.` };
    if (sides < 2 || sides > MAX_SIDES) return { ok: false, error: `Os dados têm entre 2 e ${MAX_SIDES} faces.` };
    totalDice += count;
    if (totalDice > MAX_DICE_TOTAL) return { ok: false, error: `No máximo ${MAX_DICE_TOTAL} dados por rolagem.` };
    const rolls = Array.from({ length: count }, () => randomInt(sides));
    const kept = rolls.map(() => true);
    if (match[3]) {
      const n = Number(match[4]);
      if (n < 1 || n >= count) return { ok: false, error: `"${match[3]}${n}" tem de ficar entre 1 e ${count - 1} com ${count} dados.` };
      // ordena índices por valor; mantém ou descarta os n mais altos/baixos
      const order = rolls.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value || a.index - b.index);
      const lowest = order.slice(0, n).map((o) => o.index);
      const highest = order.slice(count - n).map((o) => o.index);
      const keep = (indexes: number[]) => rolls.forEach((_, i) => (kept[i] = indexes.includes(i)));
      if (match[3] === 'kh') keep(highest);
      else if (match[3] === 'kl') keep(lowest);
      else if (match[3] === 'dh') rolls.forEach((_, i) => (kept[i] = !highest.includes(i)));
      else rolls.forEach((_, i) => (kept[i] = !lowest.includes(i)));
    }
    terms.push({ kind: 'dice', sign, count, sides, rolls, kept });
  }
  if (terms.length === 0) return { ok: false, error: 'Expressão vazia.' };
  if (!terms.some((t) => t.kind === 'dice')) return { ok: false, error: 'Inclui pelo menos um dado (por exemplo 1d20).' };

  const total = terms.reduce((sum, term) => sum + term.sign * (term.kind === 'const' ? term.value : term.rolls.filter((_, i) => term.kept[i]).reduce((a, b) => a + b, 0)), 0);
  return { ok: true, result: { expr: source, terms, total } };
}

/** "2d6+3 = [4, 5] + 3 = 12" (dados descartados aparecem riscados com ~). */
export function formatRoll(result: RollResult): string {
  const parts = result.terms.map((term, i) => {
    const op = i === 0 ? (term.sign < 0 ? '-' : '') : term.sign < 0 ? ' - ' : ' + ';
    if (term.kind === 'const') return `${op}${term.value}`;
    return `${op}[${term.rolls.map((v, j) => (term.kept[j] ? String(v) : `~${v}~`)).join(', ')}]`;
  });
  return `${result.expr} = ${parts.join('')} = ${result.total}`;
}
