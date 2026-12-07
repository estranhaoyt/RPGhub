import crypto from 'node:crypto';
import { constants as fsConstants, promises as fs } from 'node:fs';
import path from 'node:path';
import { isSafeFilename } from '../core/format/filenames';
import type { BackupInfo } from '../core/format/summary';
import { errno, renameWithRetry, writeTempFile } from './atomic';
import { migrateLegacyLayout } from './legacy';
import type { FileKind } from '../core/model/common';

export type StoreErrorCode = 'not-found' | 'conflict' | 'exists' | 'bad-name' | 'too-large' | 'io';

export class StoreError extends Error {
  constructor(
    readonly code: StoreErrorCode,
    message: string,
    readonly status: number,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const KIND_DIR: Record<FileKind, string> = { system: 'systems', campaign: 'campaigns' };
// AAAAMMDD-HHMMSS-mmm, mais um sequencial de 2 dígitos (cópias no mesmo milissegundo). Aceita o formato antigo sem sequencial.
const BACKUP_ID = /^\d{8}-\d{6}-\d{3}(-\d{2})?$/;

export const etagOf = (data: string | Uint8Array): string => crypto.createHash('sha256').update(data).digest('hex').slice(0, 32);

function stamp(date: Date): string {
  const p = (n: number, width = 2) => String(n).padStart(width, '0');
  return (
    `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}-` +
    `${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}-${p(date.getUTCMilliseconds(), 3)}`
  );
}

/**
 * Acesso a ficheiros do espaço de trabalho. Garantias:
 *  - todos os caminhos ficam confinados às pastas systems/ e campaigns/;
 *  - gravar é atómico (ficheiro temporário + rename): um crash nunca deixa meio ficheiro;
 *  - antes de substituir um ficheiro, a versão anterior é copiada para .backups/;
 *  - gravar exige o ETag do que foi lido: alterações feitas fora da app não são pisadas em silêncio.
 */
export class FileStore {
  readonly root: string;
  private readonly backupsKeep: number;
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(root: string, options: { backupsKeep?: number } = {}) {
    this.root = path.resolve(root);
    this.backupsKeep = options.backupsKeep ?? 20;
  }

  async init(): Promise<void> {
    const layout = await migrateLegacyLayout(this.root);
    if (layout.migrated) console.log(`  Pastas atualizadas para a nova organização (sistemas/campanhas):\n    ${layout.moved.join('\n    ')}`);
    for (const kind of ['system', 'campaign'] as const) await fs.mkdir(this.dirOf(kind), { recursive: true });
    await fs.mkdir(path.join(this.root, '.backups'), { recursive: true });
  }

  dirOf(kind: FileKind): string {
    return path.join(this.root, KIND_DIR[kind]);
  }

  pathOf(kind: FileKind, filename: string): string {
    if (!isSafeFilename(filename)) throw new StoreError('bad-name', `Nome de ficheiro inválido: "${filename}".`, 400);
    const full = path.join(this.dirOf(kind), filename);
    if (path.dirname(full) !== this.dirOf(kind)) throw new StoreError('bad-name', `Nome de ficheiro inválido: "${filename}".`, 400);
    return full;
  }

  private backupDir(kind: FileKind, filename: string): string {
    return path.join(this.root, '.backups', kind, filename);
  }

  private async withLock<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const run = previous.then(task, task);
    const tail = run.catch(() => undefined);
    this.locks.set(key, tail);
    try {
      return await run;
    } finally {
      if (this.locks.get(key) === tail) this.locks.delete(key);
    }
  }

  // ---- leitura -------------------------------------------------------------
  async listNames(kind: FileKind): Promise<string[]> {
    await fs.mkdir(this.dirOf(kind), { recursive: true });
    const entries = await fs.readdir(this.dirOf(kind), { withFileTypes: true });
    return entries.filter((e) => e.isFile() && isSafeFilename(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b));
  }

  async readBytes(kind: FileKind, filename: string): Promise<{ data: Buffer; size: number; modifiedAt: string }> {
    const full = this.pathOf(kind, filename);
    let stat;
    try {
      stat = await fs.stat(full);
    } catch (error) {
      if (errno(error) === 'ENOENT') throw new StoreError('not-found', `O ficheiro "${filename}" já não existe.`, 404);
      throw error;
    }
    if (stat.size > MAX_FILE_BYTES) throw new StoreError('too-large', `O ficheiro "${filename}" excede ${MAX_FILE_BYTES / 1024 / 1024} MB.`, 413);
    return { data: await fs.readFile(full), size: stat.size, modifiedAt: stat.mtime.toISOString() };
  }

  async read(kind: FileKind, filename: string): Promise<{ text: string; etag: string; size: number; modifiedAt: string }> {
    const { data, size, modifiedAt } = await this.readBytes(kind, filename);
    return { text: data.toString('utf8'), etag: etagOf(data), size, modifiedAt };
  }

  // ---- escrita -------------------------------------------------------------
  private writeTemp(target: string, text: string): Promise<string> {
    return writeTempFile(target, text);
  }

  /** Substitui o conteúdo de um ficheiro existente, com verificação de conflito e cópia de segurança. */
  async write(kind: FileKind, filename: string, text: string, baseEtag: string): Promise<{ etag: string }> {
    const target = this.pathOf(kind, filename);
    return this.withLock(target, async () => {
      const { data } = await this.readBytes(kind, filename);
      const currentEtag = etagOf(data);
      if (currentEtag !== baseEtag) {
        throw new StoreError('conflict', `O ficheiro "${filename}" foi alterado fora da aplicação desde que o abriste.`, 409, { currentEtag });
      }
      await this.backup(kind, filename, data); // se a cópia falhar, a gravação aborta: nada se perde
      const temp = await this.writeTemp(target, text);
      try {
        await renameWithRetry(temp, target);
      } catch (error) {
        await fs.rm(temp, { force: true });
        throw error;
      }
      return { etag: etagOf(text) };
    });
  }

  /** Cria um ficheiro novo; falha com 'exists' se já houver um com esse nome (sem corridas). */
  async create(kind: FileKind, filename: string, text: string): Promise<{ filename: string; etag: string }> {
    const target = this.pathOf(kind, filename);
    await fs.mkdir(this.dirOf(kind), { recursive: true });
    const temp = await this.writeTemp(target, text);
    const exists = () => new StoreError('exists', `Já existe um ficheiro chamado "${filename}".`, 409);
    try {
      try {
        await fs.link(temp, target); // criação atómica "só se não existir"
      } catch (error) {
        if (errno(error) === 'EEXIST') throw exists();
        if (!['EPERM', 'ENOSYS', 'EOPNOTSUPP', 'EXDEV', 'EINVAL', 'EMLINK'].includes(errno(error) ?? '')) throw error;
        try {
          await fs.copyFile(temp, target, fsConstants.COPYFILE_EXCL); // sistemas de ficheiros sem hard links (FAT/exFAT)
        } catch (copyError) {
          throw errno(copyError) === 'EEXIST' ? exists() : copyError;
        }
      }
    } finally {
      await fs.rm(temp, { force: true });
    }
    return { filename, etag: etagOf(text) };
  }

  /** Como create, mas acrescenta -2, -3, ... em vez de falhar quando o nome já existe. */
  async createUnique(kind: FileKind, preferred: string, text: string): Promise<{ filename: string; etag: string }> {
    const stem = preferred.replace(/\.json$/i, '').replace(/\.(system|campaign)$/i, '');
    for (let n = 1; n < 1000; n++) {
      const candidate = `${n === 1 ? stem : `${stem}-${n}`}.${kind}.json`;
      try {
        return await this.create(kind, candidate, text);
      } catch (error) {
        if (error instanceof StoreError && error.code === 'exists') continue;
        throw error;
      }
    }
    throw new StoreError('exists', `Não foi possível encontrar um nome livre para "${preferred}".`, 409);
  }

  // ---- eliminar (para a reciclagem, nunca apagar de vez) -------------------
  private async moveToTrash(source: string, folder: string, filename: string): Promise<string> {
    const dir = path.join(this.root, '.trash', folder);
    await fs.mkdir(dir, { recursive: true });
    const base = stamp(new Date());
    for (let n = 0; n < 100; n++) {
      const name = `${base}${n ? `-${n}` : ''}-${filename}`;
      const target = path.join(dir, name);
      if (await fs.access(target).then(() => true, () => false)) continue;
      try {
        await renameWithRetry(source, target);
        return name;
      } catch (error) {
        if (errno(error) === 'ENOENT') throw new StoreError('not-found', `O ficheiro "${filename}" já não existe.`, 404);
        throw error;
      }
    }
    throw new StoreError('io', 'Não foi possível escolher um nome na reciclagem.', 500);
  }

  /** Move o ficheiro para .trash/<tipo>/ (recuperável: basta voltar a pô-lo na pasta). */
  async trash(kind: FileKind, filename: string): Promise<{ trashedAs: string }> {
    const source = this.pathOf(kind, filename);
    return this.withLock(source, async () => ({ trashedAs: await this.moveToTrash(source, kind, filename) }));
  }

  /** Ficheiros auxiliares (ex.: o estado da mesa ao vivo de uma campanha). Devolve false se não existir. */
  async trashAux(folder: 'tables', filename: string): Promise<boolean> {
    if (!/^[A-Za-z0-9_-]{1,80}\.table\.json$/.test(filename)) throw new StoreError('bad-name', 'Nome de ficheiro inválido.', 400);
    try {
      await this.moveToTrash(path.join(this.root, folder, filename), folder, filename);
      return true;
    } catch (error) {
      if (error instanceof StoreError && error.code === 'not-found') return false;
      throw error;
    }
  }

  // ---- cópias de segurança ------------------------------------------------
  private async backup(kind: FileKind, filename: string, data: Buffer): Promise<void> {
    const dir = this.backupDir(kind, filename);
    await fs.mkdir(dir, { recursive: true });
    const base = stamp(new Date());
    // Sequencial = maior já existente neste milissegundo + 1 (nunca "o primeiro livre": depois de podar,
    // reutilizar um número baixo faria uma cópia nova ordenar como antiga e ser podada a seguir).
    const taken = (await fs.readdir(dir)).filter((name) => name.startsWith(`${base}-`)).map((name) => Number(name.slice(base.length + 1, -5)));
    const next = taken.length ? Math.max(...taken.filter(Number.isFinite), -1) + 1 : 0;
    if (next > 99) throw new Error('Demasiadas cópias de segurança no mesmo milissegundo.');
    await fs.writeFile(path.join(dir, `${base}-${String(next).padStart(2, '0')}.json`), data, { flag: 'wx' });
    const ids = (await fs.readdir(dir)).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)).sort();
    for (const old of ids.slice(0, Math.max(0, ids.length - this.backupsKeep))) await fs.rm(path.join(dir, `${old}.json`), { force: true });
  }

  async listBackups(kind: FileKind, filename: string): Promise<BackupInfo[]> {
    const dir = this.backupDir(this.checked(kind, filename), filename);
    let names: string[];
    try {
      names = await fs.readdir(dir);
    } catch (error) {
      if (errno(error) === 'ENOENT') return [];
      throw error;
    }
    const infos: BackupInfo[] = [];
    for (const name of names.filter((n) => n.endsWith('.json'))) {
      const stat = await fs.stat(path.join(dir, name));
      infos.push({ id: name.slice(0, -5), createdAt: stat.mtime.toISOString(), size: stat.size });
    }
    return infos.sort((a, b) => b.id.localeCompare(a.id));
  }

  async readBackup(kind: FileKind, filename: string, id: string): Promise<string> {
    if (!BACKUP_ID.test(id)) throw new StoreError('bad-name', 'Identificador de cópia inválido.', 400);
    try {
      return await fs.readFile(path.join(this.backupDir(this.checked(kind, filename), filename), `${id}.json`), 'utf8');
    } catch (error) {
      if (errno(error) === 'ENOENT') throw new StoreError('not-found', 'Essa cópia de segurança já não existe.', 404);
      throw error;
    }
  }

  private checked(kind: FileKind, filename: string): FileKind {
    this.pathOf(kind, filename); // valida o nome
    return kind;
  }
}
