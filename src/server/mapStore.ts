import { promises as fs } from 'node:fs';
import path from 'node:path';
import { MAP_ID, MAX_MAP_BYTES, parseMapProject, serializeMapProject, summarizeMap, type MapProject, type MapSummary } from '../core/mapmaker/model';
import { atomicWriteFile, errno } from './atomic';
import { StoreError } from './fileStore';

/**
 * Mapas do criador de mapas: <pasta>/mapas/<id>.json (um ficheiro por mapa, validado e com
 * gravação atómica). O id só pode ter [a-z0-9_-] (até 64), por isso nunca sai da pasta.
 */
export class MapStore {
  readonly dir: string;
  private readonly cache = new Map<string, { key: string; summary: MapSummary | null }>();

  constructor(root: string) {
    this.dir = path.join(root, 'mapas');
  }

  private pathOf(id: string): string {
    if (typeof id !== 'string' || !MAP_ID.test(id)) throw new StoreError('bad-name', 'Identificador de mapa inválido (só letras minúsculas, números, _ e -, até 64 caracteres).', 400);
    return path.join(this.dir, `${id}.json`);
  }

  async list(): Promise<MapSummary[]> {
    let names: string[];
    try {
      names = await fs.readdir(this.dir);
    } catch (error) {
      if (errno(error) === 'ENOENT') return [];
      throw error;
    }
    const out: MapSummary[] = [];
    for (const name of names) {
      const id = name.endsWith('.json') ? name.slice(0, -5) : '';
      if (!MAP_ID.test(id)) continue;
      try {
        const file = path.join(this.dir, name);
        const stat = await fs.stat(file);
        if (!stat.isFile() || stat.size > MAX_MAP_BYTES) continue;
        const key = `${stat.mtimeMs}:${stat.size}`;
        let entry = this.cache.get(id);
        if (entry?.key !== key) {
          const parsed = parseMapProject(safeJson(await fs.readFile(file, 'utf8')));
          entry = { key, summary: parsed ? summarizeMap({ ...parsed, id }) : null };
          this.cache.set(id, entry);
        }
        if (entry.summary) out.push(entry.summary);
      } catch {
        /* ficheiro ilegível: ignora-o na lista */
      }
    }
    return out.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.name.localeCompare(b.name, 'pt'));
  }

  /** Devolve o mapa, ou null se não existir. Ficheiros danificados dão erro 422 (não se sobrepõem em silêncio). */
  async get(id: string): Promise<MapProject | null> {
    const file = this.pathOf(id);
    let text: string;
    try {
      const stat = await fs.stat(file);
      if (stat.size > MAX_MAP_BYTES) throw new StoreError('too-large', 'Este mapa é maior do que o limite de 5 MB.', 413);
      text = await fs.readFile(file, 'utf8');
    } catch (error) {
      if (errno(error) === 'ENOENT') return null;
      throw error;
    }
    const parsed = parseMapProject(safeJson(text));
    if (!parsed) throw new StoreError('io', `O ficheiro do mapa (${id}.json) está danificado ou é de uma versão mais recente.`, 422);
    return { ...parsed, id };
  }

  /** Valida e guarda. O id do ficheiro é sempre o do endereço. */
  async put(id: string, value: unknown): Promise<MapProject> {
    const file = this.pathOf(id);
    const parsed = parseMapProject(value);
    if (!parsed) throw new StoreError('io', 'Mapa inválido: tamanho em falta ou versão desconhecida.', 400);
    const project = { ...parsed, id };
    const text = serializeMapProject(project);
    if (Buffer.byteLength(text) > MAX_MAP_BYTES) throw new StoreError('too-large', 'O mapa excede o limite de 5 MB.', 413);
    await fs.mkdir(this.dir, { recursive: true });
    await atomicWriteFile(file, text);
    this.cache.delete(id);
    return project;
  }

  /** Apaga (move para .trash/mapas/ ao lado da pasta, recuperável). Devolve false se não existia. */
  async delete(id: string): Promise<boolean> {
    const file = this.pathOf(id);
    try {
      await fs.stat(file);
    } catch (error) {
      if (errno(error) === 'ENOENT') return false;
      throw error;
    }
    const trash = path.join(path.dirname(this.dir), '.trash', 'mapas');
    try {
      await fs.mkdir(trash, { recursive: true });
      await fs.rename(file, path.join(trash, `${id}.${Date.now()}.json`));
    } catch {
      await fs.rm(file, { force: true });
    }
    this.cache.delete(id);
    return true;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return null;
  }
}
