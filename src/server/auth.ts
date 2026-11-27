import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { hostnameOf } from './api';

export const GM_COOKIE = 'rpg_gm';
export const PLAYER_COOKIE = 'rpg_player';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    const name = part.slice(0, at).trim();
    if (name && !(name in out)) {
      try {
        out[name] = decodeURIComponent(part.slice(at + 1).trim());
      } catch {
        /* cookie malformado: ignora */
      }
    }
  }
  return out;
}

export function cookieHeader(name: string, value: string, options: { sameSite: 'Strict' | 'Lax'; maxAgeSeconds?: number; secure?: boolean }): string {
  return [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', `SameSite=${options.sameSite}`, ...(options.maxAgeSeconds ? [`Max-Age=${options.maxAgeSeconds}`] : []), ...(options.secure ? ['Secure'] : [])].join('; ');
}

export function isLoopbackAddress(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

export const isLoopbackHost = (host: string | undefined): boolean => LOOPBACK_HOSTS.has(hostnameOf(host) ?? '');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * A área do mestre escreve ficheiros no computador, por isso exige TRÊS coisas em simultâneo:
 *  1. a ligação vem da própria máquina (endereço do socket em loopback) — um jogador na rede local falha aqui;
 *  2. o Host é localhost — impede DNS rebinding;
 *  3. o cookie com um segredo aleatório que só o browser do mestre recebeu — um túnel (que chega por loopback)
 *     ou um site malicioso não o têm.
 */
export class GmAuth {
  constructor(readonly token: string = randomBytes(24).toString('base64url')) {}

  isGm(req: Pick<IncomingMessage, 'socket' | 'headers'>): boolean {
    if (!isLoopbackAddress(req.socket?.remoteAddress)) return false;
    if (!isLoopbackHost(req.headers.host)) return false;
    const cookie = parseCookies(req.headers.cookie)[GM_COOKIE];
    return cookie !== undefined && safeEqual(cookie, this.token);
  }
}
