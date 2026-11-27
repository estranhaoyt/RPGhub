// Arranque em produção: serve a interface compilada (dist/) e a API de ficheiros,
// apenas em 127.0.0.1 (nunca exposto à rede).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, lanAddresses } from './app';
import { resolveWorkspaceDir } from './config';
import { FileStore } from './fileStore';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
};

function serveStatic(distDir: string, req: http.IncomingMessage, res: http.ServerResponse): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = path.join(distDir, pathname === '/' ? 'index.html' : pathname);
  const inside = file === distDir || file.startsWith(distDir + path.sep);
  const exists = inside && fs.existsSync(file) && fs.statSync(file).isFile();
  if (!exists) {
    if (!inside || path.extname(pathname)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    file = path.join(distDir, 'index.html'); // a interface é uma página única
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
  if (req.method === 'HEAD') res.end();
  else fs.createReadStream(file).pipe(res);
}

function listen(server: http.Server, port: number, host: string, retries: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (current: number, left: number) => {
      const onError = (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE' && left > 0) attempt(current + 1, left - 1);
        else reject(error);
      };
      server.once('error', onError);
      server.listen(current, host, () => {
        server.removeListener('error', onError);
        resolve(current);
      });
    };
    attempt(port, retries);
  });
}

function openBrowser(url: string): void {
  const [cmd, args]: [string, string[]] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true })
    .on('error', () => undefined)
    .unref();
}

export interface Started {
  gmUrl: string;
  port: number;
  root: string;
  stop(): Promise<void>;
}

/** Arranca o servidor local. Usado pela linha de comandos (abaixo) e pelo programa de desktop (Electron). */
export async function startServer(argv: string[] = process.argv.slice(2), options: { distDir?: string; quiet?: boolean } = {}): Promise<Started> {
  const distDir = options.distDir ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) throw new Error('A interface ainda não foi compilada. Corre primeiro: npm run build');
  const store = new FileStore(resolveWorkspaceDir(argv));
  let port = 0;
  const app = createApp({ store, getPort: () => port });
  await app.init();
  const server = http.createServer((req, res) => {
    app
      .handle(req, res)
      .then((handled) => {
        if (!handled) serveStatic(distDir, req, res);
      })
      .catch(() => res.writeHead(500).end());
  });
  // Por omissão escuta em todas as interfaces, para os jogadores da mesma rede poderem ligar-se.
  // O acesso dos jogadores só existe depois de o mestre o ligar na aplicação; a área do mestre só aceita a própria máquina.
  const localOnly = argv.includes('--local-only');
  port = await listen(server, Number(process.env.PORT) || 5177, localOnly ? '127.0.0.1' : '0.0.0.0', 20);
  const gmUrl = app.gmUrl(port);
  if (!options.quiet) {
    const lan = localOnly ? [] : lanAddresses();
    console.log(
      `\n  Gestor de campanhas de RPG\n\n  Área do mestre (só neste computador):\n    ${gmUrl}\n` +
        (lan.length ? `\n  Os jogadores da mesma rede entram por:\n${lan.map((ip) => `    http://${ip}:${port}`).join('\n')}\n    (depois de ligares o acesso dos jogadores e lhes enviares os convites)\n` : '') +
        `\n  Ficheiros:  ${store.root}\n  (Ctrl+C para terminar)\n`,
    );
  }
  return {
    gmUrl,
    port,
    root: store.root,
    stop: async () => {
      await app.shutdown();
      server.close();
    },
  };
}

async function cli(): Promise<void> {
  const argv = process.argv.slice(2);
  const started = await startServer(argv);
  if (!argv.includes('--no-open')) openBrowser(started.gmUrl);
  const stop = () => void started.stop().finally(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

// O programa de desktop importa este ficheiro e chama startServer() ele próprio.
if (process.env.RPG_EMBEDDED !== '1') {
  cli().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
