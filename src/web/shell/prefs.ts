/**
 * Preferências visuais. No programa de ambiente de trabalho gravam-se na pasta de dados do Electron (sobrevivem a
 * reiniciar, mesmo que a porta ou o endereço mudem); no navegador usa-se o armazenamento local.
 */
interface Bridge {
  get(key: string): string | null;
  set(key: string, value: string | null): void;
}
const bridge = (): Bridge | undefined => (typeof window !== 'undefined' ? (window as unknown as { rpgPrefs?: Bridge }).rpgPrefs : undefined);

export function prefGet(key: string): string | null {
  try {
    const fromBridge = bridge()?.get(key);
    if (typeof fromBridge === 'string') return fromBridge;
  } catch { /* ponte indisponível */ }
  try {
    return localStorage.getItem(`rpg-gestor.${key}`);
  } catch {
    return null;
  }
}

export function prefSet(key: string, value: string | null): void {
  try { bridge()?.set(key, value); } catch { /* ignora */ }
  try {
    if (value === null) localStorage.removeItem(`rpg-gestor.${key}`);
    else localStorage.setItem(`rpg-gestor.${key}`, value);
  } catch { /* sem armazenamento: dura só esta sessão */ }
}
