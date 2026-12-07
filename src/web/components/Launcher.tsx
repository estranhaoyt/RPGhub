import { useEffect, useMemo, useRef, useState } from 'react';
import type { FileSummary } from '../../core/format/summary';
import { itemMatches } from '../../core/doc/search';
import { KIND_LABEL, type FileKind } from '../../core/model/common';
import { useApp } from '../state/app';
import { desktop } from '../desktop';
import { Icon } from '../shell/Icon';
import { NewFileDialog } from './dialogs';
import { SkinRoot } from '../shell/StyleHost';
import { StylesPage } from './StylesPage';
import { UpdateButton } from './UpdateButton';
import { APPEARANCE_THEMES, type AppearanceTheme } from '../shell/appearance';
import { useAppearance } from '../shell/appearanceStore';

const STATUS_TEXT: Partial<Record<FileSummary['status'], string>> = {
  'invalid-json': 'JSON inválido',
  'wrong-kind': 'Pasta errada',
  'too-new': 'Formato mais recente',
  'too-large': 'Demasiado grande',
};

/** Texto de confirmação: diz o que acontece e quem depende do ficheiro. */
export function deleteQuestion(file: FileSummary, campaigns: readonly FileSummary[]): string {
  const name = file.name ?? file.filename;
  const where = 'O ficheiro vai para a pasta .trash (reciclagem) e pode ser recuperado de lá.';
  if (file.kind === 'system') {
    const dependents = campaigns.filter((c) => file.docId && c.systemId === file.docId);
    const used = dependents.length
      ? `\n\n${dependents.length} ${dependents.length === 1 ? 'campanha usa' : 'campanhas usam'} este sistema (${dependents.slice(0, 5).map((c) => c.name ?? c.filename).join(', ')}${dependents.length > 5 ? ', …' : ''}). Continuam a existir, mas ficam sem sistema: as referências passam a avisos e nada é apagado nelas.`
      : '';
    return `Eliminar o sistema «${name}»?${used}\n\n${where}`;
  }
  return `Eliminar a campanha «${name}»?\n\nO estado da mesa ao vivo (mapas, tokens, conversa) vai junto. Os convites dos jogadores não são afetados.\n\n${where}`;
}

function dateLabel(value?: string): string {
  if (!value) return 'Sem data de edição';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Sem data de edição';
  return new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' }).format(parsed);
}

function FileCard({ file, systemIds }: { file: FileSummary; systemIds: Set<string> }) {
  const openFile = useApp((s) => s.openFile);
  const deleteFile = useApp((s) => s.deleteFile);
  const exportPackage = useApp((s) => s.exportPackage);
  const campaigns = useApp((s) => s.workspace?.campaigns ?? []);
  const date = file.updatedAt ?? file.modifiedAt;
  const missingSystem = file.kind === 'campaign' && !!file.systemId && !systemIds.has(file.systemId);
  const issueCount = file.errorCount + file.warningCount;
  const blocked = file.status === 'invalid-json' || file.status === 'wrong-kind' || file.status === 'too-large' || file.status === 'too-new';

  return (
    <li className={`asset-card kind-${file.kind}`}>
      <button type="button" className="asset-open" onClick={() => void openFile(file.kind, file.filename)}>
        <span className="asset-topline">
          <span className="asset-symbol"><Icon name={file.kind === 'campaign' ? 'map' : 'book'} size={18} /></span>
          <span className="asset-kind">{file.kind === 'campaign' ? 'CAMPANHA' : 'SISTEMA'}</span>
          <span className="asset-open-mark"><Icon name="arrowLeft" size={15} /></span>
        </span>
        <strong className="asset-title">{file.name ?? file.filename}</strong>
        <span className="asset-subtitle">
          {file.kind === 'campaign'
            ? file.systemId
              ? missingSystem ? `Sistema não encontrado: ${file.systemName ?? file.systemId}` : file.systemName ?? 'Sistema associado'
              : 'Sem sistema associado'
            : file.rulesVersion ? `Versão de regras ${file.rulesVersion}` : 'Biblioteca de regras'}
        </span>
      </button>
      <div className="asset-footer">
        <span className="asset-date">{dateLabel(date)}</span>
        <span className="asset-statuses">
          {STATUS_TEXT[file.status] && <span className="asset-flag error">{STATUS_TEXT[file.status]}</span>}
          {file.status === 'has-errors' && <span className="asset-flag error">{file.errorCount} {file.errorCount === 1 ? 'erro' : 'erros'}</span>}
          {file.warningCount > 0 && <span className="asset-flag warning">{file.warningCount} {file.warningCount === 1 ? 'aviso' : 'avisos'}</span>}
          {file.status === 'ok' && issueCount === 0 && <span className="asset-flag ready">Pronto</span>}
          {blocked && <span className="asset-flag error">Não editável</span>}
        </span>
        {file.kind === 'campaign' && !blocked && (
          <button type="button" className="asset-export" title="Exportar como pacote .zip (campanha + uma ficha por personagem)" onClick={() => void exportPackage(file.filename)}>Exportar .zip</button>
        )}
      </div>
      {file.message && <p className="asset-message">{file.message}</p>}
      <button
        type="button"
        className="asset-delete"
        aria-label={`Eliminar ${file.name ?? file.filename}`}
        title="Eliminar ficheiro"
        onClick={() => window.confirm(deleteQuestion(file, campaigns)) && void deleteFile(file.kind, file.filename)}
      >
        <Icon name="trash" size={15} />
      </button>
    </li>
  );
}

function LibrarySection({ kind, files, systemIds, onNew }: { kind: FileKind; files: FileSummary[]; systemIds: Set<string>; onNew(): void }) {
  const importFiles = useApp((s) => s.importFiles);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const label = KIND_LABEL[kind];
  const shown = useMemo(() => files.filter((f) => itemMatches({ n: f.name, f: f.filename, s: f.rulesVersion, c: f.systemName }, query)), [files, query]);
  const campaign = kind === 'campaign';

  return (
    <section className={`library-section library-${kind}`} id={`library-${kind}`} aria-labelledby={`h-${kind}`}>
      <div className="library-section-head">
        <div className="library-section-title">
          <span className="section-index">{campaign ? '01' : '02'}</span>
          <div>
            <p className="section-kicker">{campaign ? 'AS TUAS AVENTURAS' : 'REGRAS E REFERÊNCIAS'}</p>
            <h2 id={`h-${kind}`}>{campaign ? 'Campanhas' : 'Sistemas'} <span>{files.length.toString().padStart(2, '0')}</span></h2>
          </div>
        </div>
        <div className="library-controls">
          <label className="library-search">
            <Icon name="search" size={15} />
            <input type="search" aria-label={`Filtrar ${label.plural}`} placeholder={`Pesquisar ${campaign ? 'campanhas' : 'sistemas'}`} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <button type="button" className="button-outline" onClick={() => input.current?.click()}>
            <Icon name="folder" size={15} /> Importar
          </button>
          <button type="button" className="button-solid" onClick={onNew}>
            <Icon name="plus" size={16} /> {campaign ? 'Nova campanha' : 'Novo sistema'}
          </button>
          <input
            ref={input}
            type="file"
            accept=".json,.zip,application/json,application/zip"
            multiple
            hidden
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              e.target.value = '';
              if (picked.length) void importFiles(picked);
            }}
          />
        </div>
      </div>
      {files.length === 0 ? (
        <div className="library-empty">
          <span className="empty-stamp"><Icon name={campaign ? 'map' : 'book'} size={23} /></span>
          <div>
            <strong>{campaign ? 'Ainda não há campanhas.' : 'A biblioteca de sistemas está vazia.'}</strong>
            <p>{campaign ? 'Cria uma aventura para começares a preparar personagens, locais e sessões.' : 'Cria ou importa um sistema para reunir regras, categorias e referências.'}</p>
          </div>
          <button type="button" className="text-action" onClick={onNew}>Começar <Icon name="arrowLeft" size={14} /></button>
        </div>
      ) : shown.length === 0 ? (
        <div className="library-empty compact"><p>Não foram encontrados resultados para “{query}”.</p></div>
      ) : (
        <ul className="asset-grid">
          {shown.map((file) => <FileCard key={file.filename} file={file} systemIds={systemIds} />)}
        </ul>
      )}
    </section>
  );
}

const recency = (f: FileSummary) => Date.parse(f.updatedAt ?? f.modifiedAt ?? '') || 0;

export function Launcher() {
  const workspace = useApp((s) => s.workspace);
  const error = useApp((s) => s.workspaceError);
  const refresh = useApp((s) => s.refresh);
  const openFile = useApp((s) => s.openFile);
  const [dialog, setDialog] = useState<FileKind | null>(null);
  useEffect(() => { void refresh(); }, [refresh]);
  const [styles, setStyles] = useState(typeof window !== 'undefined' && window.location.hash === '#estilos');
  useEffect(() => {
    const on = () => setStyles(window.location.hash === '#estilos');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  // Qual secção da biblioteca está à vista (para o menu lateral mostrar onde estás).
  const [section, setSection] = useState<'overview' | 'campaign' | 'system'>('overview');
  useEffect(() => {
    if (styles || typeof IntersectionObserver === 'undefined') return;
    const seen = new Map<string, number>();
    const targets = (['campaign', 'system'] as const).map((k) => [k, document.getElementById(`library-${k}`)] as const).filter(([, el]) => el);
    if (targets.length === 0) return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const key = (e.target as HTMLElement).id.replace('library-', '');
        if (e.isIntersecting) seen.set(key, Math.abs(e.boundingClientRect.top)); else seen.delete(key);
      }
      let best: 'overview' | 'campaign' | 'system' = 'overview';
      let top = Infinity;
      for (const [k, v] of seen) if (v < top) { top = v; best = k as 'campaign' | 'system'; }
      setSection(best);
    }, { threshold: [0, 0.15, 0.5], rootMargin: '-20% 0px -40% 0px' });
    for (const [, el] of targets) io.observe(el!);
    return () => io.disconnect();
  }, [styles, workspace]);
  const appearance = useAppearance((st) => st.appearance);
  const setAppearance = useAppearance((st) => st.setAppearance);

  const systemIds = useMemo(() => new Set((workspace?.systems ?? []).flatMap((c) => (c.docId ? [c.docId] : []))), [workspace]);
  const validCampaigns = useMemo(() => [...(workspace?.campaigns ?? [])]
    .filter((c) => c.status !== 'invalid-json' && c.status !== 'wrong-kind' && c.status !== 'too-large')
    .sort((a, b) => recency(b) - recency(a)), [workspace]);
  const latest = validCampaigns[0];
  const totalIssues = [...(workspace?.campaigns ?? []), ...(workspace?.systems ?? [])].reduce((sum, file) => sum + file.errorCount + file.warningCount, 0);
  const bridge = desktop();
  const now = new Intl.DateTimeFormat('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  return (
    <SkinRoot page="launcher" className="atelier-home-wrap"><div className="atelier-home">
      <aside className="atelier-sidebar" aria-label="Navegação principal">
        <a className="atelier-brand" href="#overview" aria-label="RPGhub — início">
          <span className="atelier-brand-icon"><Icon name="dice" size={22} /></span>
          <span><strong>RPG<span>hub</span></strong><small>CAMPAIGN STUDIO</small></span>
        </a>
        <div className="sidebar-divider" />
        <p className="sidebar-label">ESPAÇO DE JOGO</p>
        <nav className="atelier-nav">
          <a className={`atelier-nav-item${!styles && section === 'overview' ? ' selected' : ''}`} href="#overview" onClick={() => { setSection('overview'); if (window.location.hash === '#estilos') window.location.hash = ''; }}><Icon name="grid" size={17} /><span>Visão geral</span></a>
          <a className={`atelier-nav-item${!styles && section === 'campaign' ? ' selected' : ''}`} href="#library-campaign" onClick={() => setSection('campaign')}><Icon name="map" size={17} /><span>Campanhas</span><b>{workspace?.campaigns.length ?? '—'}</b></a>
          <a className={`atelier-nav-item${!styles && section === 'system' ? ' selected' : ''}`} href="#library-system" onClick={() => setSection('system')}><Icon name="book" size={17} /><span>Sistemas</span><b>{workspace?.systems.length ?? '—'}</b></a>
          <a className="atelier-nav-item" href="#mapas"><Icon name="map" size={17} /><span>Criador de mapas</span></a>
          <a className="atelier-nav-item" href="#fichas"><Icon name="book" size={17} /><span>Criador de fichas</span></a>
          <a className={`atelier-nav-item${styles ? ' selected' : ''}`} href="#estilos"><Icon name="eye" size={17} /><span>Estilos</span></a>
        </nav>
        <div className="sidebar-bottom">
          <div className="storage-badge"><span className="storage-indicator" /><div><strong>Dados locais</strong><small>Guardados neste dispositivo</small></div></div>
          {bridge && <button type="button" className="folder-change" onClick={() => void bridge.changeFolder()}><Icon name="folder" size={15} /> Alterar pasta</button>}
          <UpdateButton />
          <div className="sidebar-version">RPGHUB <span>•</span> WORKSPACE</div>
        </div>
      </aside>

      <main className="atelier-main" id="overview">
        <header className="atelier-topline">
          <div className="breadcrumb"><span>O TEU ESPAÇO</span><i>/</i><strong>{styles ? 'Estilos' : 'Visão geral'}</strong></div>
          <div className="topline-date">
            <select className="theme-quick" aria-label="Tema" value={appearance.theme} onChange={(e) => { const t = e.target.value as AppearanceTheme; setAppearance({ theme: t, accent: APPEARANCE_THEMES[t].accent, secondary: APPEARANCE_THEMES[t].secondary }); }}>
              {(Object.entries(APPEARANCE_THEMES) as [AppearanceTheme, { label: string }][]).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
            </select>
            {now}
          </div>
        </header>
        {styles ? <StylesPage /> : <>

        <section className="welcome-block">
          <div>
            <p className="overline">PREPARAÇÃO DE CAMPANHAS <span>✳</span></p>
            <h1>O que vamos<br /><em>jogar hoje?</em></h1>
            <p className="welcome-copy">Os teus mundos, personagens e sessões — reunidos num só lugar.</p>
          </div>
          <div className="welcome-actions">
            <button type="button" className="button-solid large" onClick={() => setDialog('campaign')}><Icon name="plus" size={17} /> Criar campanha</button>
            <button type="button" className="button-link" onClick={() => setDialog('system')}><Icon name="book" size={16} /> Criar um sistema</button>
          </div>
        </section>

        {error && <div className="atelier-alert" role="alert"><span>{error}</span><button type="button" onClick={() => void refresh()}>Tentar novamente</button></div>}
        {!workspace && !error && <div className="atelier-loading"><span className="loading-mark" /><span>A preparar o teu espaço de jogo…</span></div>}

        {workspace && <>
          <section className="metrics-strip" aria-label="Resumo do espaço de trabalho">
            <div className="metric"><span className="metric-icon campaign"><Icon name="map" size={17} /></span><div><strong>{workspace.campaigns.length.toString().padStart(2, '0')}</strong><small>CAMPANHAS</small></div></div>
            <span className="metric-rule" />
            <div className="metric"><span className="metric-icon system"><Icon name="book" size={17} /></span><div><strong>{workspace.systems.length.toString().padStart(2, '0')}</strong><small>SISTEMAS</small></div></div>
            <span className="metric-rule" />
            <div className="metric"><span className={`metric-icon ${totalIssues ? 'attention' : 'clean'}`}><Icon name={totalIssues ? 'eye' : 'save'} size={17} /></span><div><strong>{totalIssues.toString().padStart(2, '0')}</strong><small>{totalIssues === 1 ? 'NOTIFICAÇÃO' : 'NOTIFICAÇÕES'}</small></div></div>
            <div className="workspace-path"><Icon name="folder" size={14} /><span title={workspace.root}>{workspace.root}</span>{bridge && <button type="button" onClick={() => void bridge.changeFolder()}>Alterar</button>}</div>
          </section>

          <section className="resume-layout" aria-label="Continuar campanha">
            <div className="resume-card">
              <div className="resume-illustration" aria-hidden="true">
                <div className="map-contour contour-one" /><div className="map-contour contour-two" /><div className="map-coordinate">SECTOR 04<br />GRID 12</div>
                <span className="map-pin"><Icon name="map" size={19} /></span>
                <span className="map-caption">FIELD NOTES / {latest ? 'ACTIVE ARCHIVE' : 'NEW CHAPTER'}</span>
              </div>
              <div className="resume-content">
                <p className="section-kicker">{latest ? 'RETOMAR A AVENTURA' : 'PRIMEIRO CAPÍTULO'}</p>
                {latest ? <>
                  <h2>{latest.name ?? latest.filename}</h2>
                  <p>{latest.systemName ? `A decorrer no sistema ${latest.systemName}` : 'Campanha sem sistema associado'}</p>
                  <div className="resume-meta"><span><Icon name="folder" size={14} /> {dateLabel(latest.updatedAt ?? latest.modifiedAt)}</span>{latest.warningCount > 0 && <span className="meta-warning">{latest.warningCount} avisos</span>}{latest.errorCount > 0 && <span className="meta-error">{latest.errorCount} erros</span>}</div>
                  <button type="button" className="resume-button" onClick={() => void openFile('campaign', latest.filename)}>Abrir campanha <Icon name="arrowLeft" size={16} /></button>
                </> : <>
                  <h2>A tua próxima história começa aqui.</h2>
                  <p>Cria uma campanha para guardar personagens, locais, missões e o estado da mesa.</p>
                  <button type="button" className="resume-button" onClick={() => setDialog('campaign')}>Criar primeira campanha <Icon name="arrowLeft" size={16} /></button>
                </>}
              </div>
            </div>
            <aside className="quick-panel">
              <div className="quick-panel-head"><p className="section-kicker">ATALHOS</p><span>02</span></div>
              <button type="button" className="quick-action" onClick={() => setDialog('campaign')}><span className="quick-icon orange"><Icon name="plus" size={18} /></span><span><strong>Nova campanha</strong><small>Começar uma nova história</small></span><Icon name="arrowLeft" size={15} /></button>
              <button type="button" className="quick-action" onClick={() => setDialog('system')}><span className="quick-icon blue"><Icon name="book" size={18} /></span><span><strong>Novo sistema</strong><small>Definir regras e referências</small></span><Icon name="arrowLeft" size={15} /></button>
              <div className="quick-note"><span>✳</span><p>O teu espaço é privado. Os ficheiros permanecem na pasta local que escolheste.</p></div>
            </aside>
          </section>

          <div className="library-heading"><div><p className="section-kicker">ARQUIVO PESSOAL</p><h2>Biblioteca <span>dos teus mundos</span></h2></div><div className="library-jump"><a href="#library-campaign">Campanhas <Icon name="arrowLeft" size={13} /></a><a href="#library-system">Sistemas <Icon name="arrowLeft" size={13} /></a></div></div>

          <div className="atelier-libraries">
            <LibrarySection kind="campaign" files={workspace.campaigns} systemIds={systemIds} onNew={() => setDialog('campaign')} />
            <LibrarySection kind="system" files={workspace.systems} systemIds={systemIds} onNew={() => setDialog('system')} />
          </div>
        </>}
        </>}
        <footer className="atelier-footer"><span>RPGHUB</span><span>Feito para preparar mundos e contar histórias.</span></footer>
      </main>
      {dialog && <NewFileDialog kind={dialog} onClose={() => setDialog(null)} />}
    </div></SkinRoot>
  );
}
