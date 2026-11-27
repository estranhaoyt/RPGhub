// "Dados do sistema": campos livres definidos pelo utilizador (dano, peso, fórmulas, ...).
// O tipo é inferido do que se escreve; aspas forçam texto ("5" é texto, 5 é número).

export function parseLooseValue(text: string): unknown {
  const t = text.trim();
  if (t === '') return '';
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(t) && String(Number(t)) === t) return Number(t); // só números canónicos: "007" fica texto
  if ((t.startsWith('"') && t.endsWith('"') && t.length >= 2) || t.startsWith('{') || t.startsWith('[')) {
    try {
      const value: unknown = JSON.parse(t);
      if (typeof value === 'string' || (typeof value === 'object' && value !== null)) return value;
    } catch {
      /* JSON incompleto enquanto se escreve: fica como texto */
    }
  }
  return text;
}

export function formatLooseValue(value: unknown): string {
  if (typeof value === 'string') return parseLooseValue(value) !== value ? JSON.stringify(value) : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}
