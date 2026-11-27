import { useRef, useState } from 'react';
import { APPEARANCE_THEMES, fullTokens, type AppearanceTheme } from '../shell/appearance';
import { useAppearance } from '../shell/appearanceStore';
import { COLOR_VARS, EMPTY_PACK, STYLE_PAGES, parseStylePack, serializeStylePack, type PageId, type PageStyle, type StylePack } from '../shell/stylePack';
import { useApp } from '../state/app';

const FONTS: [string, string][] = [
  ['', 'Do tema'],
  ['system-ui, sans-serif', 'Sistema (sem serifa)'],
  ['Georgia, "Times New Roman", serif', 'Georgia (serifa)'],
  ['"Palatino Linotype", Palatino, serif', 'Palatino (serifa)'],
  ['"Trebuchet MS", Verdana, sans-serif', 'Trebuchet'],
  ['"Courier New", ui-monospace, monospace', 'Máquina de escrever'],
];

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Separador «Estilos»: temas, edição visual por página e importação/exportação de estilos completos. */
export function StylesPage() {
  const appearance = useAppearance((s) => s.appearance);
  const setAppearance = useAppearance((s) => s.setAppearance);
  const pack = useAppearance((s) => s.pack);
  const setPack = useAppearance((s) => s.setPack);
  const toast = useApp((s) => s.toast);
  const [page, setPage] = useState<PageId | 'global'>('global');
  const file = useRef<HTMLInputElement>(null);
  const base = fullTokens(appearance);
  const current: PageStyle = (page === 'global' ? pack.global : pack.pages[page]) ?? { vars: {} };

  const save = (next: PageStyle) => setPack(page === 'global' ? { ...pack, global: next } : { ...pack, pages: { ...pack.pages, [page]: next } });
  const patch = (p: Partial<PageStyle>) => save({ ...current, ...p });
  const setVar = (name: string, value: string | null) => {
    const vars = { ...current.vars };
    if (value === null || value === '') delete vars[name]; else vars[name] = value;
    patch({ vars });
  };
  const selectTheme = (theme: AppearanceTheme) => setAppearance({ theme, accent: APPEARANCE_THEMES[theme].accent, secondary: APPEARANCE_THEMES[theme].secondary });

  const exportPack = () => {
    const out: StylePack = { ...pack, theme: appearance.theme, name: pack.name === EMPTY_PACK.name ? 'O meu estilo' : pack.name };
    const url = URL.createObjectURL(new Blob([serializeStylePack(out)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${out.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'estilo'}.rpgstyle.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importPack = async (f: File) => {
    const parsed = parseStylePack(await f.text());
    if (!parsed) { toast('error', 'Este ficheiro não é um estilo do RPG Gestor (.rpgstyle.json).'); return; }
    setPack(parsed);
    if (parsed.theme) selectTheme(parsed.theme);
    toast('success', `Estilo «${parsed.name}» aplicado.`);
  };

  return (
    <section className="styles-page" aria-label="Estilos">
      <header className="styles-head">
        <p className="section-kicker">APARÊNCIA</p>
        <h1>Estilos</h1>
        <p className="welcome-copy">O tema e o estilo valem para todo o programa e ficam guardados mesmo depois de o fechares.</p>
      </header>

      <div className="styles-block">
        <h2>Tema</h2>
        <div className="styles-themes">
          {(Object.entries(APPEARANCE_THEMES) as [AppearanceTheme, (typeof APPEARANCE_THEMES)[AppearanceTheme]][]).map(([id, t]) => (
            <button key={id} type="button" className={`styles-theme${appearance.theme === id ? ' selected' : ''}`} aria-pressed={appearance.theme === id} onClick={() => selectTheme(id)}>
              <span className="styles-swatch" style={{ background: t.background }}><i style={{ background: t.surface }} /><i style={{ background: t.accent }} /></span>
              <strong>{t.label}</strong><small>{t.description}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="styles-block">
        <h2>Pacote de estilo</h2>
        <p className="help">Um ficheiro <code>.rpgstyle.json</code> pode mudar cores, letra, cantos e até o CSS de cada página. Só importa estilos de quem confias.</p>
        <div className="styles-row">
          <label className="field">Nome do estilo<input value={pack.name === EMPTY_PACK.name ? '' : pack.name} placeholder="O meu estilo" onChange={(e) => setPack({ ...pack, name: e.target.value.slice(0, 60) || EMPTY_PACK.name })} /></label>
          <button type="button" className="button-outline" onClick={exportPack}>Exportar estilo</button>
          <button type="button" className="button-outline" onClick={() => file.current?.click()}>Importar estilo</button>
          <button type="button" className="button-outline" onClick={() => setPack(EMPTY_PACK)}>Repor tudo</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importPack(f); }} />
        </div>
      </div>

      <div className="styles-block">
        <h2>Editar visualmente</h2>
        <div className="styles-tabs" role="tablist">
          {([['global', 'Todas as páginas'], ...STYLE_PAGES.map((p) => [p.id, p.label] as const)] as const).map(([id, label]) => (
            <button key={id} role="tab" type="button" aria-selected={page === id} className={page === id ? 'selected' : ''} onClick={() => setPage(id as PageId | 'global')}>{label}</button>
          ))}
        </div>
        <div className="styles-grid">
          {COLOR_VARS.map(([name, label]) => {
            const value = current.vars[name];
            const shown = value && HEX.test(value) ? value : HEX.test(base[name] ?? '') ? base[name]! : '#888888';
            return (
              <div key={name} className="styles-color">
                <span>{label}</span>
                <input type="color" aria-label={label} value={shown} onChange={(e) => setVar(name, e.target.value)} />
                <button type="button" className="text-action" disabled={!value} onClick={() => setVar(name, null)}>Repor</button>
              </div>
            );
          })}
        </div>
        <div className="styles-row">
          <label className="field">Letra
            <select value={current.font ?? ''} onChange={(e) => patch({ font: e.target.value || undefined })}>
              {FONTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              {current.font && !FONTS.some(([v]) => v === current.font) && <option value={current.font}>Personalizada</option>}
            </select>
          </label>
          <label className="field">Tamanho do texto: {current.fontSize ?? 100}%
            <input type="range" min={70} max={160} step={5} value={current.fontSize ?? 100} onChange={(e) => patch({ fontSize: Number(e.target.value) === 100 ? undefined : Number(e.target.value) })} />
          </label>
          <label className="field">Cantos: {current.radius === undefined ? 'do tema' : `${current.radius}px`}
            <input type="range" min={0} max={32} step={1} value={current.radius ?? 8} onChange={(e) => patch({ radius: Number(e.target.value) })} />
          </label>
          <button type="button" className="button-outline" onClick={() => patch({ radius: undefined })}>Cantos do tema</button>
        </div>
        <label className="field styles-css">CSS avançado {page === 'global' ? '(todas as páginas)' : `(${STYLE_PAGES.find((p) => p.id === page)?.label})`}
          <textarea spellCheck={false} rows={9} placeholder={'.topbar { background: #000; }\n.btn.primary { border-radius: 99px; }'} value={current.css ?? ''} onChange={(e) => patch({ css: e.target.value || undefined })} />
        </label>
        <p className="help">O CSS só pode usar imagens <code>data:image</code>; <code>@import</code> e endereços externos são ignorados. As alterações aparecem na hora nas páginas a que se aplicam.</p>
      </div>
    </section>
  );
}
