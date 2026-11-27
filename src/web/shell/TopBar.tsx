import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import type { Menu, MenuAction, MenuItem } from './menus';
import { APPEARANCE_THEMES, DEFAULT_APPEARANCE, readSavedStyles, writeSavedStyles, type AppearanceSettings, type AppearanceTheme, type SavedStyle } from './appearance';

const CLOSE_DELAY_MS = 220;

function itemBadge(item: MenuItem) {
  return (
    <>
      {item.severity && <span className={`dot ${item.severity}`} title={item.severity === 'error' ? 'Tem erros' : 'Tem avisos'} />}
      {item.shortcut && <kbd>{item.shortcut}</kbd>}
    </>
  );
}

/**
 * Menus do topo: passar o rato abre as opções clicáveis; clicar no botão também (rato, toque e teclado).
 * Os que são só do mestre têm o cadeado e a cor violeta; os que são para toda a mesa, o verde.
 */
export function ThemeControl({ appearance, onChange }: { appearance: AppearanceSettings; onChange(next: AppearanceSettings): void }) {
  const [open, setOpen] = useState(false);
  const [styles, setStyles] = useState<SavedStyle[]>(readSavedStyles);
  const [styleName, setStyleName] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const activeTheme = APPEARANCE_THEMES[appearance.theme];
  const themes = Object.entries(APPEARANCE_THEMES) as [AppearanceTheme, (typeof APPEARANCE_THEMES)[AppearanceTheme]][];

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => !root.current?.contains(event.target as Node) && setOpen(false);
    const key = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  const update = (patch: Partial<AppearanceSettings>) => onChange({ ...appearance, ...patch });
  const selectTheme = (theme: AppearanceTheme) => onChange({
    theme,
    accent: APPEARANCE_THEMES[theme].accent,
    secondary: APPEARANCE_THEMES[theme].secondary,
    background: undefined,
    surface: undefined,
    text: undefined,
  });

  return (
    <div className={`theme-control${open ? ' open' : ''}`} ref={root}>
      <button type="button" className="theme-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((value) => !value)} title="Escolher um tema completo e personalizar cores">
        <span className="theme-trigger-icon"><Icon name="palette" size={16} /></span>
        <span className="theme-trigger-label">Aparência</span>
        <span className="theme-trigger-theme">{activeTheme.label}</span>
        <i className="theme-accent-chip" style={{ background: appearance.accent }} aria-label={`Cor de destaque ${appearance.accent}`} />
        <Icon name="chevron" size={12} className="theme-caret" />
      </button>
      {open && (
        <section className="theme-popover" role="dialog" aria-label="Personalizar aparência">
          <header className="theme-popover-head">
            <div><strong>Escolher aparência</strong><small>O tema altera o fundo, os painéis e toda a paleta da aplicação</small></div>
            <button type="button" className="theme-close" onClick={() => setOpen(false)} aria-label="Fechar personalização"><Icon name="x" size={16} /></button>
          </header>
          <div className="appearance-themes" role="group" aria-label="Temas disponíveis">
            {themes.map(([theme, preset]) => (
              <button key={theme} type="button" className={`appearance-theme-card${appearance.theme === theme ? ' selected' : ''}`} aria-pressed={appearance.theme === theme} onClick={() => selectTheme(theme)}>
                <span className="appearance-theme-preview" style={{ background: preset.background }} aria-hidden="true">
                  <i style={{ background: preset.surface }} />
                  <i style={{ background: preset.surface2 }} />
                  <b style={{ background: preset.accent }} />
                  <em style={{ background: preset.secondary }} />
                </span>
                <span className="appearance-theme-copy"><strong>{preset.label}</strong><small>{preset.description}</small></span>
                <span className="appearance-theme-check" aria-hidden="true">{appearance.theme === theme ? '✓' : ''}</span>
              </button>
            ))}
          </div>
          <div className="theme-colors-block">
            <div className="theme-label-row"><span className="theme-label">Cores personalizadas</span><small>Muda qualquer cor do tema escolhido</small></div>
            {([
              ['background', 'Fundo', activeTheme.background],
              ['surface', 'Painéis e cartões', activeTheme.surface],
              ['text', 'Texto', activeTheme.text],
              ['accent', 'Cor principal', activeTheme.accent],
              ['secondary', 'Cor complementar', activeTheme.secondary],
            ] as const).map(([key, label, fallback]) => {
              const value = appearance[key] ?? fallback;
              return (
                <label key={key} className="theme-color-field">
                  <span><i className="theme-color-preview" style={{ background: value }} /> {label}</span>
                  <input type="color" value={value} onChange={(event) => update({ [key]: event.target.value })} />
                </label>
              );
            })}
            <div className="saved-styles">
              <span className="theme-label">Os meus estilos</span>
              {styles.length === 0 && <small>Ainda não guardaste nenhum. Ajusta as cores e dá-lhe um nome.</small>}
              {styles.map((st) => (
                <div className="saved-style" key={st.id}>
                  <button type="button" className="theme-reset" onClick={() => onChange(st.settings)} title="Aplicar este estilo">
                    <i style={{ background: st.settings.accent }} /><i style={{ background: st.settings.secondary }} /> {st.name}
                  </button>
                  <button type="button" className="theme-close" aria-label={`Apagar o estilo ${st.name}`} onClick={() => { const next = styles.filter((x) => x.id !== st.id); setStyles(next); writeSavedStyles(next); }}><Icon name="x" size={14} /></button>
                </div>
              ))}
              <div className="saved-style">
                <input aria-label="Nome do estilo" placeholder="Nome do estilo" value={styleName} maxLength={40} onChange={(e) => setStyleName(e.target.value)} />
                <button type="button" className="theme-reset" disabled={!styleName.trim()} onClick={() => { const next = [...styles, { id: `st_${Date.now().toString(36)}`, name: styleName.trim(), settings: appearance }]; setStyles(next); writeSavedStyles(next); setStyleName(''); }}>Guardar estilo atual</button>
              </div>
            </div>
            <button type="button" className="theme-reset" onClick={() => selectTheme(appearance.theme)}>Repor cores do tema</button>
            <button type="button" className="theme-reset" onClick={() => onChange(DEFAULT_APPEARANCE)}>Voltar ao Atlas</button>
          </div>
        </section>
      )}
    </div>
  );
}

export function TopBar({ menus, onAction, brand, leading, right, context, appearance, onAppearanceChange }: { menus: readonly Menu[]; onAction(action: MenuAction): void; brand: ReactNode; leading?: ReactNode; right?: ReactNode; context?: string; appearance: AppearanceSettings; onAppearanceChange(next: AppearanceSettings): void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const bar = useRef<HTMLElement>(null);

  const cancel = () => window.clearTimeout(timer.current);
  const open = (id: string) => {
    cancel();
    setOpenId(id);
  };
  const scheduleClose = () => {
    cancel();
    timer.current = window.setTimeout(() => setOpenId(null), CLOSE_DELAY_MS);
  };
  useEffect(() => cancel, []);
  useEffect(() => {
    if (!openId) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpenId(null);
    const onDown = (event: PointerEvent) => !bar.current?.contains(event.target as Node) && setOpenId(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [openId]);

  const run = (item: MenuItem) => {
    if (item.disabled) return;
    setOpenId(null);
    (document.activeElement as HTMLElement | null)?.blur();
    onAction(item.action);
  };

  return (
    <header className="topbar" ref={bar}>
      <div className="topbar-main">
        <div className="topbar-identity">
          <div className="brand">{brand}</div>
          {leading && <div className="topbar-leading">{leading}</div>}
          {context && (
            <div className="topbar-context">
              <span>ÁREA ATUAL</span>
              <strong title={context}>{context}</strong>
            </div>
          )}
        </div>
        <div className="topbar-right">
          <ThemeControl appearance={appearance} onChange={onAppearanceChange} />
          {right}
        </div>
      </div>

      <div className="topbar-navigation">
        <nav className="menus" aria-label="Menu principal">
          {menus.map((menu) => {
            const isOpen = openId === menu.id;
            const worst = menu.groups.flatMap((g) => g.items).reduce<'error' | 'warning' | null>((acc, i) => (i.severity === 'error' ? 'error' : acc ?? i.severity ?? null), null);
            return (
              <div
                key={menu.id}
                className={`menu ${menu.audience}${isOpen ? ' open' : ''}`}
                onMouseEnter={() => open(menu.id)}
                onMouseLeave={scheduleClose}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpenId((cur) => (cur === menu.id ? null : cur));
                }}
              >
                <button
                  type="button"
                  className="menu-btn"
                  aria-haspopup="menu"
                  aria-expanded={isOpen}
                  onClick={() => {
                    if (menu.action && isOpen) {
                      setOpenId(null);
                      onAction(menu.action);
                    } else if (menu.action && !isOpen) onAction(menu.action);
                    else setOpenId(isOpen ? null : menu.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown') {
                      event.preventDefault();
                      open(menu.id);
                      setTimeout(() => (event.currentTarget.parentElement?.querySelector('.menu-item:not(:disabled)') as HTMLElement | null)?.focus(), 0);
                    }
                  }}
                >
                  <Icon name={menu.icon} size={16} />
                  <span>{menu.label}</span>
                  {worst && <span className={`dot ${worst}`} />}
                  <Icon name="chevron" size={12} className="caret" />
                </button>
                {isOpen && (
                  <div className="dropdown" role="menu" aria-label={menu.label}>
                    {menu.groups.map((group) => (
                      <div key={group.id} className={`menu-group${group.audience ? ` ${group.audience}` : ''}`} role="group" aria-label={group.title}>
                        {group.title && (
                          <div className="group-title">
                            <Icon name={group.audience === 'gm' ? 'lock' : 'users'} size={12} />
                            {group.title}
                          </div>
                        )}
                        {group.items.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="menuitem"
                            className={`menu-item${item.active ? ' active' : ''}`}
                            disabled={item.disabled}
                            onClick={() => run(item)}
                            onKeyDown={(event) => {
                              const sibling = event.key === 'ArrowDown' ? 'nextElementSibling' : event.key === 'ArrowUp' ? 'previousElementSibling' : null;
                              if (!sibling) return;
                              event.preventDefault();
                              let el = (event.currentTarget as HTMLElement)[sibling] as HTMLElement | null;
                              while (el && !el.matches('.menu-item:not(:disabled)')) el = el[sibling] as HTMLElement | null;
                              el?.focus();
                            }}
                          >
                            <span className="item-label">
                              {item.label}
                              {item.hint && <small>{item.hint}</small>}
                            </span>
                            {itemBadge(item)}
                            {item.active && <span className="on-pill">ligado</span>}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="topbar-navigation-note">
          <span className="topbar-live-pip" />
          {menus.length > 1 ? 'CONTROLOS DA MESA' : 'GESTÃO DO DOCUMENTO'}
        </div>
      </div>
    </header>
  );
}
