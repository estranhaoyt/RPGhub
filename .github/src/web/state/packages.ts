import { checkCampaignAgainstSystem, checkCharacterFile, parseCharacterFile, slugId } from '../../core/characterfile';
import { buildZip, fileOf, readZip, textOf } from '../../core/zip';
import { api } from '../api/client';

type Json = Record<string, any>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** O sistema (por id) que existe no espaço de trabalho, já lido. */
export async function findSystem(systemId: string): Promise<{ filename: string; doc: Json } | null> {
  const ws = await api.workspace();
  for (const s of ws.systems) {
    if (s.status === 'invalid-json') continue;
    try {
      const doc = JSON.parse((await api.read('system', s.filename)).text);
      if (isObj(doc) && doc.id === systemId) return { filename: s.filename, doc };
    } catch { /* ignora */ }
  }
  return null;
}

/** Campanha → zip: o ficheiro de campanha (sem fichas dentro) + um ficheiro por ficha. Recusa se não for compatível com o sistema. */
export async function exportCampaignPackage(filename: string): Promise<{ name: string; bytes: Uint8Array }> {
  const doc = JSON.parse((await api.read('campaign', filename)).text) as Json;
  const systemId = doc.systemRef?.id as string | undefined;
  if (!systemId) throw new Error('Esta campanha não tem sistema associado: não dá para a exportar como pacote.');
  const sys = await findSystem(systemId);
  if (!sys) throw new Error(`O sistema da campanha («${doc.systemRef?.name ?? systemId}») não existe neste espaço.`);
  const problems = checkCampaignAgainstSystem(doc, sys.doc, systemId);
  if (problems.length) throw new Error(`A campanha não é compatível com o sistema:\n${problems.join('\n')}`);
  const characters: Json[] = Array.isArray(doc.characters) ? doc.characters : [];
  const used = new Set<string>();
  const files = characters.map((c) => {
    let base = slugId(String(c.name ?? 'ficha'));
    while (used.has(base)) base += '-2';
    used.add(base);
    const file = { kind: 'rpg-character', formatVersion: 2, id: base, systemRef: { id: systemId, name: doc.systemRef?.name }, character: c, updatedAt: new Date().toISOString() };
    return fileOf(`fichas/${base}.character.json`, JSON.stringify(file, null, 2));
  });
  const { characters: _omit, ...campaign } = doc;
  void _omit;
  const manifest = { kind: 'rpg-campaign-package', formatVersion: 2, systemRef: doc.systemRef, campaign: 'campanha.campaign.json', characters: files.length, exportedAt: new Date().toISOString() };
  return { name: `${filename.replace(/\.campaign\.json$/, '')}.rpgcampanha.zip`, bytes: buildZip([fileOf('manifest.json', JSON.stringify(manifest, null, 2)), fileOf('campanha.campaign.json', JSON.stringify(campaign, null, 2)), ...files]) };
}

/** Zip → campanha. Tudo tem de ser compatível com o sistema da campanha, senão nada é importado. */
export async function importCampaignPackage(file: File): Promise<{ kind: 'campaign'; filename: string }> {
  const entries = await readZip(new Uint8Array(await file.arrayBuffer()));
  const campaignEntry = entries.find((e) => e.name.endsWith('.campaign.json') && !e.name.includes('/'));
  if (!campaignEntry) throw new Error('O zip não tem um ficheiro de campanha (.campaign.json) na raiz.');
  const campaign = JSON.parse(textOf(campaignEntry)) as Json;
  const systemId = campaign.systemRef?.id as string | undefined;
  if (!systemId) throw new Error('A campanha do pacote não diz a que sistema pertence.');
  const sys = await findSystem(systemId);
  if (!sys) throw new Error(`O sistema desta campanha («${campaign.systemRef?.name ?? systemId}») não existe neste espaço. Importa primeiro o sistema.`);
  const problems: string[] = [];
  const characters: Json[] = [];
  for (const entry of entries.filter((e) => e.name.startsWith('fichas/') && e.name.endsWith('.character.json'))) {
    let parsed;
    try { parsed = parseCharacterFile(JSON.parse(textOf(entry))); } catch { problems.push(`${entry.name}: não é JSON válido.`); continue; }
    if ('error' in parsed) { problems.push(`${entry.name}: ${parsed.error}`); continue; }
    problems.push(...checkCharacterFile(parsed.file, sys.doc, systemId));
    characters.push(parsed.file.character as Json);
  }
  const merged = { ...campaign, characters };
  problems.push(...checkCampaignAgainstSystem({ ...merged, characters: [] }, sys.doc, systemId));
  if (problems.length) throw new Error(`O pacote não é compatível com o sistema:\n${[...new Set(problems)].join('\n')}`);
  const name = file.name.replace(/\.rpgcampanha\.zip$|\.zip$/i, '') + '.campaign.json';
  const result = await api.importText(JSON.stringify(merged), name);
  return { kind: 'campaign', filename: result.filename };
}

export function downloadBytes(name: string, bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Campanha em JSON simples: também tem de ser compatível com o sistema, se este existir. */
export async function checkLooseCampaign(text: string): Promise<string[]> {
  let doc: Json;
  try { doc = JSON.parse(text); } catch { return []; }
  if (!isObj(doc) || doc.kind !== 'rpg-campaign' || !doc.systemRef?.id) return [];
  const sys = await findSystem(doc.systemRef.id);
  return sys ? checkCampaignAgainstSystem(doc, sys.doc, doc.systemRef.id) : [];
}
