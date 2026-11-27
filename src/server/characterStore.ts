import { promises as fs } from 'node:fs';
import path from 'node:path';
import { CHARACTER_FILE_ID, parseCharacterFile, type CharacterFile } from '../core/characterfile';
import { atomicWriteFile, errno } from './atomic';
import { StoreError } from './fileStore';

const MAX_BYTES = 1_000_000;

/** Fichas do criador de fichas: <pasta>/fichas/<id>.character.json (uma por ficheiro, validada, gravação atómica). */
export class CharacterStore {
  readonly dir: string;
  constructor(root: string) {
    this.dir = path.join(root, 'fichas');
  }

  private pathOf(id: string): string {
    if (typeof id !== 'string' || !CHARACTER_FILE_ID.test(id)) throw new StoreError('bad-name', 'Identificador de ficha inválido (só letras minúsculas, números, _ e -).', 400);
    return path.join(this.dir, `${id}.character.json`);
  }

  async list(): Promise<CharacterFile[]> {
    let names: string[];
    try {
      names = await fs.readdir(this.dir);
    } catch (error) {
      if (errno(error) === 'ENOENT') return [];
      throw error;
    }
    const out: CharacterFile[] = [];
    for (const name of names) {
      if (!name.endsWith('.character.json')) continue;
      try {
        const parsed = parseCharacterFile(JSON.parse(await fs.readFile(path.join(this.dir, name), 'utf8')));
        if ('file' in parsed) out.push(parsed.file);
      } catch {
        /* ficheiro ilegível: ignora-o */
      }
    }
    return out.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')) || String(a.character.name).localeCompare(String(b.character.name), 'pt'));
  }

  async get(id: string): Promise<CharacterFile | null> {
    try {
      const parsed = parseCharacterFile(JSON.parse(await fs.readFile(this.pathOf(id), 'utf8')));
      if ('error' in parsed) throw new StoreError('io', `A ficha ${id} está danificada: ${parsed.error}`, 422);
      return parsed.file;
    } catch (error) {
      if (errno(error) === 'ENOENT') return null;
      throw error;
    }
  }

  async put(id: string, value: unknown): Promise<CharacterFile> {
    const file = this.pathOf(id);
    const parsed = parseCharacterFile(value);
    if ('error' in parsed) throw new StoreError('io', `Ficha inválida: ${parsed.error}`, 400);
    const saved: CharacterFile = { ...parsed.file, id, updatedAt: new Date().toISOString() };
    const text = JSON.stringify(saved, null, 2);
    if (Buffer.byteLength(text) > MAX_BYTES) throw new StoreError('too-large', 'A ficha é demasiado grande.', 413);
    await fs.mkdir(this.dir, { recursive: true });
    await atomicWriteFile(file, text);
    return saved;
  }

  async delete(id: string): Promise<boolean> {
    const file = this.pathOf(id);
    try {
      await fs.stat(file);
    } catch (error) {
      if (errno(error) === 'ENOENT') return false;
      throw error;
    }
    const trash = path.join(path.dirname(this.dir), '.trash', 'fichas');
    try {
      await fs.mkdir(trash, { recursive: true });
      await fs.rename(file, path.join(trash, `${id}.${Date.now()}.json`));
    } catch {
      await fs.rm(file, { force: true });
    }
    return true;
  }
}
