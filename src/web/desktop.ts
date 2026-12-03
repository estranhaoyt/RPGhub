/** Ponte para o programa de desktop (Electron). No browser não existe e a interface esconde essas opções. */
export interface DesktopBridge {
  version: string;
  openFolder(): Promise<void>;
  changeFolder(): Promise<void>;
  toggleFullscreen(): Promise<void>;
  quit(): Promise<void>;
}

export const desktop = (): DesktopBridge | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { rpgDesktop?: DesktopBridge }).rpgDesktop);
