import { z } from 'zod';

/** Ficha (CS) de personagem como ficheiro próprio: pertence a UM sistema e só funciona nele. Puro. */
export const CHARACTER_KIND = 'rpg-character';
export const CAMPAIGN_PACKAGE_KIND = 'rpg-campaign-package';

export const CharacterFileSchema = z.looseObject({
  kind: z.literal(CHARACTER_KIND, { error: `kind deve ser "${CHARACTER_KIND}"` }),
  formatVersion: z.number().int().min(1),
  id: z.string().min(1),
  systemRef: z.looseObject({ id: z.string().min(1, 'A ficha não diz a que sistema pertence.'), name: z.string().optional() }),
  character: z.looseObject({ name: z.string().min(1, 'A ficha precisa de um nome.') }),
  updatedAt: z.string().optional(),
});
export type CharacterFile = z.infer<typeof CharacterFileSchema>;

export const CHARACTER_FILE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** ids do sistema por função («attributes», «skills», …). */
export function systemIds(system: unknown): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const collections = isObj(system) && isObj(system.collections) ? system.collections : {};
  for (const [key, value] of Object.entries(collections)) {
    if (!isObj(value)) continue;
    const role = typeof value.role === 'string' && value.role ? value.role : key;
    const set = out.get(role) ?? new Set<string>();
    for (const e of Array.isArray(value.entries) ? value.entries : []) if (isObj(e) && str(e.id)) set.add(e.id);
    out.set(role, set);
  }
  return out;
}

const systemName = (system: unknown) => (isObj(system) && isObj(system.meta) && str(system.meta.name) ? system.meta.name : 'o sistema');

const CHECKS: Array<{ section: string; key: string; role: string; label: string }> = [
  { section: 'attributes', key: 'ref', role: 'attributes', label: 'Atributo' },
  { section: 'skills', key: 'ref', role: 'skills', label: 'Perícia' },
  { section: 'abilities', key: 'ref', role: 'talents', label: 'Habilidade' },
  { section: 'conditions', key: 'ref', role: 'conditions', label: 'Condição' },
  { section: 'inventory', key: 'itemRef', role: 'items', label: 'Item' },
  { section: 'currency', key: 'ref', role: 'currencies', label: 'Moeda' },
];

/** Lista de problemas (vazia = compatível): tudo o que a ficha escolhe tem de existir no sistema. */
export function checkCharacterAgainstSystem(character: unknown, system: unknown): string[] {
  const problems: string[] = [];
  if (!isObj(character)) return ['A ficha é inválida.'];
  const ids = systemIds(system);
  const who = str(character.name) ? `«${character.name}»` : 'A ficha';
  const sys = systemName(system);
  for (const [field, role, label] of [['species', 'species', 'Espécie'], ['class', 'classes', 'Classe']] as const) {
    const v = character[field];
    if (str(v) && !ids.get(role)?.has(v)) problems.push(`${who}: ${label} «${v}» não existe em ${sys}.`);
  }
  for (const c of CHECKS) {
    const rows = character[c.section];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!isObj(row)) continue;
      const ref = row[c.key];
      if (str(ref) && !ids.get(c.role)?.has(ref)) problems.push(`${who}: ${c.label} «${ref}» não existe em ${sys}.`);
    }
  }
  return problems;
}

/** Uma ficha só entra num sistema se for o mesmo sistema e tudo o que escolheu existir nele. */
export function checkCharacterFile(file: CharacterFile, system: unknown, systemId: string | undefined): string[] {
  const sys = systemName(system);
  if (systemId && file.systemRef.id !== systemId) return [`A ficha «${String(file.character.name)}» é do sistema «${file.systemRef.name ?? file.systemRef.id}», não de ${sys}.`];
  return checkCharacterAgainstSystem(file.character, system);
}

/** Uma campanha só funciona no sistema a que pertence: mesmo id e todas as fichas compatíveis. */
export function checkCampaignAgainstSystem(campaign: unknown, system: unknown, systemId: string | undefined): string[] {
  if (!isObj(campaign)) return ['A campanha é inválida.'];
  const ref = isObj(campaign.systemRef) ? campaign.systemRef : undefined;
  const sys = systemName(system);
  if (!ref || !str(ref.id)) return ['A campanha não diz a que sistema pertence.'];
  if (systemId && ref.id !== systemId) return [`A campanha é do sistema «${String(ref.name ?? ref.id)}», não de ${sys}.`];
  const out: string[] = [];
  for (const c of Array.isArray(campaign.characters) ? campaign.characters : []) out.push(...checkCharacterAgainstSystem(c, system));
  return out;
}

export function parseCharacterFile(raw: unknown): { file: CharacterFile } | { error: string } {
  const r = CharacterFileSchema.safeParse(raw);
  return r.success ? { file: r.data } : { error: r.error.issues.map((i) => i.message).join('; ') };
}

export const slugId = (name: string): string => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'ficha';

/**
 * Junta uma ficha (CS) a uma campanha. Só entra se a campanha e a ficha forem do mesmo sistema e tudo o que a ficha
 * escolheu existir nesse sistema. A ficha ganha sempre um id novo (e um nome novo se já houver outra igual).
 */
export function addCharacterToCampaign(
  campaign: unknown,
  file: CharacterFile,
  system: unknown,
  now: number = Date.now(),
): { campaign: Json; character: Json } | { problems: string[] } {
  if (!isObj(campaign)) return { problems: ['A campanha é inválida.'] };
  const ref = isObj(campaign.systemRef) ? campaign.systemRef : undefined;
  if (!ref || !str(ref.id)) return { problems: ['A campanha não tem sistema: a ficha só entra em campanhas de um sistema.'] };
  const problems = checkCharacterFile(file, system, ref.id);
  if (problems.length) return { problems };
  const existing = (Array.isArray(campaign.characters) ? campaign.characters : []) as Json[];
  const ids = new Set(existing.map((c) => String(c.id)));
  let id = `pc_${now.toString(36)}`;
  for (let n = 2; ids.has(id); n += 1) id = `pc_${now.toString(36)}_${n}`;
  const names = new Set(existing.map((c) => String(c.name)));
  let name = String(file.character.name);
  for (let n = 2; names.has(name); n += 1) name = `${String(file.character.name)} (${n})`;
  const character: Json = { ...(file.character as Json), id, name, player: '' };
  return { campaign: { ...campaign, characters: [...existing, character] }, character };
}
