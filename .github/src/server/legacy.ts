import { promises as fs } from 'node:fs';
import path from 'node:path';
import { atomicWriteFile } from './atomic';

/**
 * Versão anterior da aplicação: pasta `campaigns/` = regras, `sessions/` = estado do jogo.
 * Hoje: `systems/` = regras (sistemas), `campaigns/` = estado do jogo (campanhas).
 * Como "campaigns/" existe nas duas disposições, a nova marca-se com o ficheiro `.layout`.
 */
export const LAYOUT_FILE = '.layout';

const exists = (target: string) => fs.access(target).then(() => true, () => false);

async function renameWithSuffix(dir: string, from: string, to: string, moved: string[]): Promise<void> {
  if (!(await exists(dir))) return;
  for (const name of await fs.readdir(dir)) {
    if (!name.endsWith(from)) continue;
    const stem = name.slice(0, -from.length);
    let target = `${stem}${to}`;
    for (let n = 2; await exists(path.join(dir, target)); n++) target = `${stem}-${n}${to}`; // nunca sobrepõe
    await fs.rename(path.join(dir, name), path.join(dir, target));
    moved.push(`${name} → ${target}`);
  }
}

export interface LayoutResult {
  migrated: boolean;
  moved: string[];
}

export async function migrateLegacyLayout(root: string): Promise<LayoutResult> {
  await fs.mkdir(root, { recursive: true });
  const marker = path.join(root, LAYOUT_FILE);
  if (await exists(marker)) return { migrated: false, moved: [] };

  const moved: string[] = [];
  const campaigns = path.join(root, 'campaigns');
  const systems = path.join(root, 'systems');
  const sessions = path.join(root, 'sessions');

  // Estado ambíguo (as três pastas): não adivinhamos. Deixa tudo como está e explica.
  if ((await exists(campaigns)) && (await exists(systems)) && (await exists(sessions))) {
    throw new Error(`Não consegui atualizar a pasta ${root}: existem ao mesmo tempo "campaigns", "systems" e "sessions". Move à mão os ficheiros e volta a abrir (antes, "campaigns" tinha as regras e "sessions" o estado do jogo).`);
  }

  // 1) as regras: campaigns/ -> systems/
  if ((await exists(campaigns)) && !(await exists(systems))) {
    await fs.rename(campaigns, systems);
    moved.push('campaigns/ → systems/');
  }
  // 2) o estado do jogo: sessions/ -> campaigns/
  if (await exists(sessions)) {
    if (await exists(campaigns)) throw new Error(`Não consegui atualizar a pasta ${root}: "campaigns" já existe e "sessions" também.`);
    await fs.rename(sessions, campaigns);
    moved.push('sessions/ → campaigns/');
  }
  // 3) nomes dos ficheiros (o conteúdo só é atualizado quando o ficheiro é aberto e guardado, com cópia de segurança)
  await renameWithSuffix(systems, '.campaign.json', '.system.json', moved);
  await renameWithSuffix(campaigns, '.session.json', '.campaign.json', moved);

  // 4) cópias de segurança: .backups/campaign -> system, .backups/session -> campaign (e os nomes das pastas por ficheiro)
  const backups = path.join(root, '.backups');
  const bSystem = path.join(backups, 'system');
  const bCampaign = path.join(backups, 'campaign');
  const bSession = path.join(backups, 'session');
  if ((await exists(bCampaign)) && !(await exists(bSystem)) && (await exists(bSession))) {
    await fs.rename(bCampaign, bSystem);
    await fs.rename(bSession, bCampaign);
  } else if ((await exists(bCampaign)) && !(await exists(bSystem)) && !(await exists(bSession))) {
    // só havia cópias das regras (o antigo "campaign")
    await fs.rename(bCampaign, bSystem);
  } else if (!(await exists(bCampaign)) && (await exists(bSession))) {
    await fs.rename(bSession, bCampaign);
  }
  await renameWithSuffix(bSystem, '.campaign.json', '.system.json', moved);
  await renameWithSuffix(bCampaign, '.session.json', '.campaign.json', moved);

  await atomicWriteFile(marker, '2\n');
  return { migrated: moved.length > 0, moved };
}
