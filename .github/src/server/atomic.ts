import { promises as fs } from 'node:fs';
import { randomSuffix } from '../core/lib/id';

export const errno = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** No Windows, rename pode falhar momentaneamente se um antivírus/indexador tiver o ficheiro aberto. */
export async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (error) {
      if (attempt < 5 && ['EPERM', 'EBUSY', 'EACCES'].includes(errno(error) ?? '')) {
        await sleep(40 * (attempt + 1));
        continue;
      }
      throw error;
    }
  }
}

/** Escreve para um temporário no mesmo diretório e devolve o seu caminho (já fechado e sincronizado). */
export async function writeTempFile(target: string, data: string | Uint8Array, mode?: number): Promise<string> {
  const temp = `${target}.${randomSuffix(8)}.tmp`;
  const handle = await fs.open(temp, 'wx', mode);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } catch (error) {
    await handle.close().catch(() => undefined);
    await fs.rm(temp, { force: true });
    throw error;
  }
  await handle.close();
  return temp;
}

/** Substitui (ou cria) um ficheiro de forma atómica: nunca fica meio escrito. */
export async function atomicWriteFile(target: string, data: string | Uint8Array, mode?: number): Promise<void> {
  const temp = await writeTempFile(target, data, mode);
  try {
    await renameWithRetry(temp, target);
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
}
