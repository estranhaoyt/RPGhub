// Atualizações pelo GitHub: lógica pura (sem Electron), para poder ser testada.

/** "owner/nome" válido, senão null. O valor de exemplo do package.json conta como não configurado. */
export function parseRepo(value) {
  if (typeof value !== 'string') return null;
  const m = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/.exec(value.trim());
  if (!m || m[1].toUpperCase() === 'O-TEU-UTILIZADOR') return null;
  return `${m[1]}/${m[2]}`;
}

const parts = (v) => String(v).trim().replace(/^v/i, '').split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);

/** 1 se a for mais nova que b, -1 se mais velha, 0 se igual. */
export function compareVersions(a, b) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length, 3); i += 1) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

const SAFE_HOSTS = ['github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
export const isGithubUrl = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && SAFE_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
};

/** Resume a resposta de /releases/latest: há versão nova? qual é o ficheiro .exe? */
export function summarizeRelease(release, currentVersion) {
  if (!release || typeof release !== 'object' || typeof release.tag_name !== 'string') return { error: 'Resposta inesperada do GitHub.' };
  const latest = release.tag_name.replace(/^v/i, '');
  const asset = (Array.isArray(release.assets) ? release.assets : []).find((a) => a && /\.exe$/i.test(a.name ?? '') && isGithubUrl(a.browser_download_url));
  return {
    current: currentVersion,
    latest,
    available: compareVersions(latest, currentVersion) > 0,
    notes: typeof release.body === 'string' ? release.body.slice(0, 1500) : '',
    page: typeof release.html_url === 'string' && isGithubUrl(release.html_url) ? release.html_url : '',
    asset: asset ? { name: asset.name, url: asset.browser_download_url, size: Number(asset.size) || 0 } : null,
  };
}
