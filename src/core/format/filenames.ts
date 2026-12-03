import { slugify } from '../lib/id';
import type { FileKind } from '../model/common';

const RESERVED_WINDOWS = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Nome de ficheiro seguro para guardar: nome legível + sufixo do tipo. */
export function toFilename(name: string, kind: FileKind): string {
  const base = slugify(name, 60) || (kind === 'system' ? 'sistema' : 'campanha');
  return `${base}.${kind}.json`;
}

/** Remove a extensão .json e o sufixo .system/.campaign de um nome. */
export function baseName(filename: string): string {
  return filename.replace(/\.json$/i, '').replace(/\.(system|campaign)$/i, '');
}

/**
 * Valida um nome de ficheiro vindo do exterior. Permite espaços e acentos
 * (ficheiros criados à mão), mas recusa separadores de caminho, "..", nomes
 * reservados do Windows e caracteres de controlo.
 */
export function isSafeFilename(filename: string): boolean {
  if (typeof filename !== 'string' || filename.length === 0 || filename.length > 150) return false;
  if (!filename.toLowerCase().endsWith('.json')) return false;
  if (filename.startsWith('.') || filename.endsWith(' ') || filename.endsWith('.')) return false;
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(filename)) return false;
  if (filename.includes('..')) return false;
  if (RESERVED_WINDOWS.test(filename)) return false;
  return true;
}
