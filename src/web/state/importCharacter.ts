import { addCharacterToCampaign, parseCharacterFile } from '../../core/characterfile';
import type { JsonObject } from '../../core/lib/path';
import { findSystem } from './packages';

/** Lê um .character.json e prepara o personagem para entrar na campanha (valida contra o sistema dela). */
export async function readCharacterForCampaign(doc: JsonObject, file: File): Promise<{ character: JsonObject } | { problems: string[] }> {
  try {
    const parsed = parseCharacterFile(JSON.parse(await file.text()));
    if ('error' in parsed) return { problems: [`Isto não é uma ficha válida: ${parsed.error}`] };
    const systemId = (doc.systemRef as JsonObject | undefined)?.id;
    const sys = typeof systemId === 'string' ? await findSystem(systemId) : null;
    if (!sys) return { problems: ['O sistema desta campanha não está disponível para validar a ficha.'] };
    const result = addCharacterToCampaign(doc, parsed.file, sys.doc);
    if ('problems' in result) return { problems: result.problems };
    return { character: result.character as JsonObject };
  } catch (e) {
    return { problems: [`Não foi possível importar: ${(e as Error).message}`] };
  }
}
