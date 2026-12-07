import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Em desenvolvimento (npm run dev) a API corre dentro do servidor do Vite, para ser um único processo.
 * O handler é carregado pelo próprio Vite (ssrLoadModule), por isso esta configuração não importa nada de src/.
 * O endereço do mestre (com o segredo) aparece no terminal quando o servidor arranca.
 */
function localApi(): Plugin {
  return {
    name: 'rpg-gestor-local-api',
    configureServer(server) {
      type Api = { handle: (req: unknown, res: unknown) => Promise<boolean>; gmUrl: (port: number) => string };
      const currentPort = () => (server.httpServer?.address() as { port?: number } | null)?.port ?? 5173;
      const api: Promise<Api> = server
        .ssrLoadModule('/src/server/devApi.ts')
        .then((m) => (m.createDevApi as (getPort: () => number) => Promise<Api>)(currentPort));
      api.catch((error) => console.error('Não foi possível iniciar a API:', error));
      server.httpServer?.once('listening', () => void api.then((a) => console.log(`  Área do mestre: ${a.gmUrl(currentPort())}\n`)));
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0]!;
        const mine = path === '/' ? (req.url ?? '').includes('gm=') : /^\/(api|live|maps)(\/|$)/.test(path);
        if (!mine) return next();
        api.then((a) => a.handle(req, res)).then((handled) => (handled ? undefined : next())).catch(next);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApi()],
  // O servidor de produção é um único ficheiro autónomo (dist-server/main.js).
  ssr: { noExternal: true },
  build: { target: 'es2022' },
});
