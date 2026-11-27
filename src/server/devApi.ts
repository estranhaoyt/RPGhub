import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app';
import { resolveWorkspaceDir } from './config';
import { FileStore } from './fileStore';

/** API para o servidor de desenvolvimento do Vite (carregada por ssrLoadModule a partir da configuração). */
export async function createDevApi(getPort: () => number): Promise<{ handle: (req: IncomingMessage, res: ServerResponse) => Promise<boolean>; gmUrl: (port: number) => string }> {
  const store = new FileStore(resolveWorkspaceDir());
  const app = createApp({ store, getPort });
  await app.init();
  console.log(`\n  Ficheiros em: ${store.root}\n`);
  return { handle: app.handle, gmUrl: app.gmUrl };
}
