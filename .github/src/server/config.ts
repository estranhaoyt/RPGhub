import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Quem já tinha a pasta antiga («RPG-Gestor») continua com ela: não se perdem campanhas por mudar de nome ao programa. */
function legacyOrNew(): string {
  const old = path.join(os.homedir(), 'RPG-Gestor');
  const fresh = path.join(os.homedir(), 'RPGhub');
  try {
    if (!fs.existsSync(fresh) && fs.existsSync(old)) return old;
  } catch { /* sem acesso: usa a nova */ }
  return fresh;
}

/** Pasta onde vivem os ficheiros: --dir <caminho>, ou RPG_WORKSPACE, ou ~/RPGhub (ou ~/RPG-Gestor, se já existir). */
export function resolveWorkspaceDir(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): string {
  const flag = argv.indexOf('--dir');
  const fromArgs = flag >= 0 ? argv[flag + 1] : undefined;
  return path.resolve(fromArgs || env.RPG_WORKSPACE || legacyOrNew());
}
