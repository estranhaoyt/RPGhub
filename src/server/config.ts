import os from 'node:os';
import path from 'node:path';

/** Pasta onde vivem os ficheiros: --dir <caminho>, ou RPG_WORKSPACE, ou ~/RPG-Gestor. */
export function resolveWorkspaceDir(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): string {
  const flag = argv.indexOf('--dir');
  const fromArgs = flag >= 0 ? argv[flag + 1] : undefined;
  return path.resolve(fromArgs || env.RPG_WORKSPACE || path.join(os.homedir(), 'RPG-Gestor'));
}
