// Histórico de desfazer/refazer por "snapshots" (referências a projetos imutáveis), com limite.

export interface History<T> {
  past: readonly T[];
  future: readonly T[];
}

export const HISTORY_LIMIT = 80;
export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] });

/** Regista `before` como estado a que o undo volta e apaga o "refazer". */
export function pushHistory<T>(h: History<T>, before: T, limit = HISTORY_LIMIT): History<T> {
  const past = h.past.length >= limit ? [...h.past.slice(h.past.length - limit + 1), before] : [...h.past, before];
  return { past, future: [] };
}

export function undo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  const value = h.past[h.past.length - 1];
  if (h.past.length === 0 || value === undefined) return null;
  return { value, history: { past: h.past.slice(0, -1), future: [...h.future, current] } };
}

export function redo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  const value = h.future[h.future.length - 1];
  if (h.future.length === 0 || value === undefined) return null;
  return { value, history: { past: [...h.past, current], future: h.future.slice(0, -1) } };
}
