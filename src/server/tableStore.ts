import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseJson, serialize } from '../core/format/serialize';
import { TableStateSchema } from '../core/table/schema';
import { emptyTable } from '../core/table/reducer';
import type { TableState } from '../core/table/types';
import { atomicWriteFile, errno } from './atomic';
import { StoreError } from './fileStore';

export const CAMPAIGN_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** Estado da mesa ao vivo (mapas, tokens, conversa), guardado ao lado dos ficheiros de campanha: tables/<id-da-campanha>.table.json */
export class TableStore {
  private readonly dir: string;
  constructor(root: string) {
    this.dir = path.join(root, 'tables');
  }

  private pathOf(campaignId: string): string {
    if (!CAMPAIGN_ID.test(campaignId)) throw new StoreError('bad-name', 'Identificador de campanha inválido (só letras, números, _ e -).', 400);
    return path.join(this.dir, `${campaignId}.table.json`);
  }

  async load(campaignId: string): Promise<TableState> {
    const file = this.pathOf(campaignId);
    let text: string;
    try {
      text = await fs.readFile(file, 'utf8');
    } catch (error) {
      if (errno(error) === 'ENOENT') return emptyTable(campaignId);
      throw error;
    }
    const parsed = parseJson(text);
    const checked = parsed.ok ? TableStateSchema.safeParse(parsed.value) : null;
    // Nunca se sobrepõe um ficheiro que não percebemos: o mestre decide (corrige-o ou apaga-o).
    if (!parsed.ok || !checked?.success) throw new StoreError('io', `O ficheiro da mesa (${path.basename(file)}) está danificado. Corrige-o ou apaga-o para começar uma mesa nova.`, 422);
    const value = parsed.value as TableState;
    return { ...value, sheets: value.sheets ?? [], sheetSystem: value.sheetSystem ?? [] };
  }

  async save(state: TableState): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    await atomicWriteFile(this.pathOf(state.campaignId), serialize(state));
  }
}
