// Identificadores. Os ids de ficheiro são aleatórios; os ids de entradas da
// sistema são "slugs" legíveis (ex.: "espada-longa"), estáveis para sempre
// depois de criados — renomear uma entrada nunca muda o seu id.

const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

export function randomSuffix(length = 8): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

export function newFileId(prefix: 'sys' | 'camp'): string {
  return `${prefix}_${randomSuffix(10)}`;
}

export function newRandomId(prefix: string): string {
  return `${prefix}_${randomSuffix(6)}`;
}

export function slugify(text: string, maxLength = 48): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

/** Gera um slug que não colide com nenhum id em `taken`. */
export function uniqueSlug(base: string, taken: ReadonlySet<string>, fallback = 'entrada'): string {
  const slug = slugify(base) || fallback;
  if (!taken.has(slug)) return slug;
  for (let i = 2; ; i++) {
    const candidate = `${slug}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
}
