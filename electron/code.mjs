// Código de convite: «endereço:porta/segredo», por exemplo 192.168.1.20:5177/aB3x… .
// Aceita também o link completo (http://…/join/segredo) para quem o colar por engano.
const HOST = /^(?:[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?|\[[0-9a-f:]+\])$/i;

/** @returns {{ host: string, port: number, token: string, origin: string, joinUrl: string } | null} */
export function parseInviteCode(input) {
  let text = String(input ?? '').trim();
  if (!text || text.length > 600) return null;
  const secure = /^https:\/\//i.test(text);
  text = text.replace(/^https?:\/\//i, '');
  const slash = text.indexOf('/');
  if (slash < 1) return null;
  const hostPort = text.slice(0, slash);
  let rest = text.slice(slash + 1).replace(/^join\//, '');
  rest = rest.split(/[?#]/)[0];
  if (!rest) return null;
  let token;
  try {
    token = decodeURIComponent(rest);
  } catch {
    return null;
  }
  const match = /^(.*?)(?::(\d{1,5}))?$/.exec(hostPort);
  const host = match?.[1] ?? '';
  const port = match?.[2] ? Number(match[2]) : secure ? 443 : 5177;
  if (!HOST.test(host) || port < 1 || port > 65535 || !token || /\s/.test(token)) return null;
  const origin = `${secure ? 'https' : 'http'}://${host}${secure && port === 443 ? '' : `:${port}`}`;
  return { host, port, token, origin, joinUrl: `${origin}/join/${encodeURIComponent(token)}` };
}

/** O código que o mestre envia ao jogador. */
export function inviteCode(host, port, token) {
  return `${host}:${port}/${encodeURIComponent(token)}`;
}

/** «192.168.1.20», «192.168.1.20:5177» ou «https://tunel.exemplo.com» → origem. */
export function parseAddress(input) {
  let text = String(input ?? '').trim().replace(/\/+$/, '');
  if (!text || text.length > 300 || /[\s/]/.test(text.replace(/^https?:\/\//i, ''))) return null;
  const secure = /^https:\/\//i.test(text);
  text = text.replace(/^https?:\/\//i, '');
  const match = /^(.*?)(?::(\d{1,5}))?$/.exec(text);
  const host = match?.[1] ?? '';
  const port = match?.[2] ? Number(match[2]) : secure ? 443 : 5177;
  if (!HOST.test(host) || port < 1 || port > 65535) return null;
  return { host, port, origin: `${secure ? 'https' : 'http'}://${host}${secure && port === 443 ? '' : `:${port}`}` };
}

/** Código curto: 4 a 12 letras/números (maiúsculas, sem separadores). */
export function parseShortCode(input) {
  const code = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length >= 4 && code.length <= 12 ? code : null;
}
