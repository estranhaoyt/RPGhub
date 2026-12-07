import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { atomicWriteFile, errno } from './atomic';

export const MAX_ASSET_BYTES = 15 * 1024 * 1024;
export const ASSET_NAME = /^[a-f0-9]{32}\.(png|jpg|webp|gif)$/;
const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' } as const;
export type ImageType = keyof typeof MIME;

/** Identifica a imagem pelos primeiros bytes (não confia no nome nem no tipo declarado). SVG é recusado de propósito. */
export function detectImage(data: Uint8Array): ImageType | null {
  const is = (offset: number, ...bytes: number[]) => bytes.every((b, i) => data[offset + i] === b);
  if (is(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (is(0, 0xff, 0xd8, 0xff)) return 'jpg';
  if (is(0, 0x47, 0x49, 0x46, 0x38) && (data[4] === 0x37 || data[4] === 0x39) && data[5] === 0x61) return 'gif';
  if (is(0, 0x52, 0x49, 0x46, 0x46) && is(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
  return null;
}

/** Imagens de mapa, guardadas pelo hash do conteúdo (a mesma imagem nunca ocupa espaço duas vezes). */
export class AssetStore {
  private readonly dir: string;
  constructor(root: string) {
    this.dir = path.join(root, 'assets');
  }

  async save(data: Buffer): Promise<{ asset: string; bytes: number }> {
    if (data.length === 0) throw new Error('Ficheiro vazio.');
    if (data.length > MAX_ASSET_BYTES) throw new Error(`A imagem excede ${MAX_ASSET_BYTES / 1024 / 1024} MB.`);
    const type = detectImage(data);
    if (!type) throw new Error('Formato não suportado. Usa PNG, JPEG, WebP ou GIF.');
    const asset = `${createHash('sha256').update(data).digest('hex').slice(0, 32)}.${type}`;
    await fs.mkdir(this.dir, { recursive: true });
    const target = path.join(this.dir, asset);
    try {
      await fs.access(target);
    } catch {
      await atomicWriteFile(target, data);
    }
    return { asset, bytes: data.length };
  }

  async read(name: string): Promise<{ data: Buffer; mime: string } | null> {
    if (!ASSET_NAME.test(name)) return null;
    try {
      return { data: await fs.readFile(path.join(this.dir, name)), mime: MIME[name.split('.')[1] as ImageType] };
    } catch (error) {
      if (errno(error) === 'ENOENT') return null;
      throw error;
    }
  }
}
