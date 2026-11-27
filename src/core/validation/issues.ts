import type { Path } from '../lib/path';

/** error = impede guardar; warning = aviso (guarda-se na mesma); info = informação. */
export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  severity: Severity;
  code: string;
  path: Path;
  message: string;
}

export function pathToString(path: Path): string {
  if (path.length === 0) return '(ficheiro)';
  return path.map((key, i) => (typeof key === 'number' ? `[${key + 1}]` : `${i ? '.' : ''}${key}`)).join('');
}

export const hasErrors = (issues: readonly Issue[]) => issues.some((i) => i.severity === 'error');
export const countBy = (issues: readonly Issue[], severity: Severity) => issues.filter((i) => i.severity === severity).length;
