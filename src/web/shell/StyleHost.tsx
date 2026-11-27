import { useEffect, useMemo, type CSSProperties, type ReactNode } from 'react';
import { fullTokens, foregroundFor, isDarkTheme } from './appearance';
import { useAppearance } from './appearanceStore';
import { buildStyleCss, type PageId } from './stylePack';

/** Marca a página atual no <html> para que o estilo importado possa visar cada uma. */
export function usePage(id: PageId): void {
  useEffect(() => {
    document.documentElement.dataset.page = id;
  }, [id]);
}

/** Injeta o CSS do estilo escolhido. Fica uma só vez na raiz da aplicação. */
export function StyleHost() {
  const pack = useAppearance((s) => s.pack);
  const css = useMemo(() => buildStyleCss(pack), [pack]);
  useEffect(() => {
    let el = document.getElementById('rpg-user-style') as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = 'rpg-user-style';
      document.head.appendChild(el);
    }
    el.textContent = css;
  }, [css]);
  return null;
}

/** Raiz temática das páginas que não são a mesa (ecrã principal, criadores). */
export function SkinRoot({ page, className = '', children }: { page: PageId; className?: string; children: ReactNode }) {
  const appearance = useAppearance((s) => s.appearance);
  usePage(page);
  const style = { ...fullTokens(appearance), '--user-accent': appearance.accent, '--user-accent-ink': foregroundFor(appearance.accent) } as CSSProperties;
  return (
    <div className={`skin-root ${className}`} data-theme={appearance.theme} data-dark={isDarkTheme(appearance) ? 'true' : undefined} style={style}>
      {children}
    </div>
  );
}
