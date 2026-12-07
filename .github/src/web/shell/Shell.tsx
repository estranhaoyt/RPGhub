import { useDeferredValue, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { audienceOf } from '../../core/sections/audience';
import { KIND_LABEL } from '../../core/model/common';
import { locatePath, navFor } from '../../core/sections/registry';
import { buildSystemIndex } from '../../core/validation/references';
import { validateDocument } from '../../core/validation/validate';
import { BackupsDialog, SaveAsDialog } from '../components/dialogs';
import { RawEditor } from '../components/RawEditor';
import { EditorContext, type EditorContextValue } from '../context';
import { desktop } from '../desktop';
import { gmApi } from '../api/client';
import { useGmLive } from '../live/store';
import { isDirty, useApp } from '../state/app';
import { TableStage } from '../table/TableStage';
import { Icon } from './Icon';
import { buildMenus, type CommandId, type MenuAction } from './menus';
import { ActiveView, IssuesBar, SearchBox } from './Page';
import { SystemOverview } from '../components/SystemOverview';
import { TopBar } from './TopBar';
import { WorkspaceSidebar } from './WorkspaceSidebar';
import type { SystemFile } from '../../core/model/system';
import { useUi } from './ui';
import { foregroundFor, fullTokens, skinTokens } from './appearance';
import { useAppearance } from './appearanceStore';
import { usePage } from './StyleHost';

/** «Aceitar jogadores»: o interruptor que abre a porta da mesa. Sempre à vista, porque é o que se liga primeiro numa sessão. */
function AccessSwitch() {
  const info = useGmLive((s) => s.info);
  const busy = useGmLive((s) => s.busy);
  const run = useGmLive((s) => s.run);
  const enabled = !!info?.open;
  return (
    <div className="access">
      <label className={`switch${enabled ? '' : ' disabled'}`} title={enabled ? 'Deixa os jogadores entrarem pelos links dos convites' : 'Abre a mesa para poderes aceitar jogadores'}>
        <input type="checkbox" checked={!!info?.sharing} disabled={!enabled || busy} onChange={(e) => void run(() => gmApi.sharing(e.target.checked), e.target.checked ? 'Jogadores já podem entrar.' : 'Acesso dos jogadores fechado.')} />
        <span className="switch-track" aria-hidden="true" />
        <span>Aceitar jogadores</span>
      </label>
    </div>
  );
}

export function Shell() {
  const current = useApp((s) => s.current)!;
  const system = useApp((s) => s.system);
  const navId = useApp((s) => s.navId);
  const mode = useApp((s) => s.mode);
  const busy = useApp((s) => s.busy);
  const returnTo = useApp((s) => s.returnTo);
  const preview = useUi((s) => s.previewAsPlayer);
  const [dialog, setDialog] = useState<'saveas' | 'backups' | null>(null);
  const appearance = useAppearance((st) => st.appearance);
  const setAppearance = useAppearance((st) => st.setAppearance);
  const skin = skinTokens(appearance);

  const doc = current.doc;
  const campaign = current.kind === 'campaign';
  const deferred = useDeferredValue(doc); // a validação não bloqueia a escrita
  const issues = useMemo(() => (deferred ? validateDocument(deferred, { expectedKind: current.kind, system }) : []), [deferred, system, current.kind]);
  // Ao editar um sistema, os campos de referência (ex.: «Atributo que dá bónus») escolhem entre as entradas desse mesmo sistema.
  const refSystem = current.kind === 'system' ? ((deferred as unknown as SystemFile | null) ?? null) : system;
  const index = useMemo(() => buildSystemIndex(refSystem), [refSystem]);
  const nav = useMemo(() => navFor(current.kind, doc ?? {}), [current.kind, doc]);
  const dirty = useMemo(() => isDirty(current), [current.doc, current.savedText]);
  const active = nav.find((n) => n.id === navId) ?? nav[0]!;
  const meta = doc && typeof doc.meta === 'object' && doc.meta ? (doc.meta as Record<string, unknown>) : {};
  const title = typeof meta.name === 'string' && meta.name ? meta.name : current.filename;
  const showTable = campaign && !!doc && mode === 'form' && navId === 'live';
  usePage(showTable ? 'table' : 'editor');

  useEffect(() => {
    useUi.getState().setTableVisible(showTable);
  }, [showTable]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void useApp.getState().save();
        return;
      }
      // Esc numa página volta à mesa (a não ser que esteja a escrever ou haja um diálogo aberto).
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const app = useApp.getState();
      if (app.current?.kind === 'campaign' && app.current.doc && (app.navId !== 'live' || app.mode !== 'form')) app.goTo('live');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const issueByNav = useMemo(() => {
    const map = new Map<string, 'error' | 'warning'>();
    for (const issue of issues) {
      if (issue.severity === 'info') continue;
      const where = locatePath(nav, issue.path)?.navId;
      if (where && (issue.severity === 'error' || !map.has(where))) map.set(where, issue.severity);
    }
    return map;
  }, [issues, nav]);

  const menus = useMemo(
    () => buildMenus({ kind: current.kind, doc, nav, issueByNav, desktop: !!desktop(), dirty, readOnly: current.readOnly, hasSystem: !!system, previewAsPlayer: preview }),
    [current.kind, doc, nav, issueByNav, dirty, current.readOnly, system, preview],
  );

  const command = (id: CommandId) => {
    const app = useApp.getState();
    const ui = useUi.getState();
    const bridge = desktop();
    switch (id) {
      case 'save':
        return void app.save();
      case 'saveAs':
        return setDialog('saveas');
      case 'export':
        return app.exportCurrent();
      case 'backups':
        return setDialog('backups');
      case 'raw':
        return void app.setMode(app.mode === 'raw' ? 'form' : 'raw');
      case 'closeFile':
        return app.closeFile();
      case 'editSystem':
        return void app.editSystem();
      case 'backToCampaign':
        return void app.backToCampaign();
      case 'preview':
        app.goTo('live');
        return ui.setPreview(!ui.previewAsPlayer);
      case 'chat':
        app.goTo('live');
        return ui.focusChat();
      case 'fullscreen':
        return void bridge?.toggleFullscreen();
      case 'openFolder':
        return void bridge?.openFolder();
      case 'changeFolder':
        return void bridge?.changeFolder();
      case 'quit':
        return void bridge?.quit();
    }
  };

  const onAction = (action: MenuAction) => {
    const app = useApp.getState();
    const ui = useUi.getState();
    if (action.type === 'nav') {
      // O conteúdo da campanha (personagens, locais, missões…) abre num painel da própria mesa; só as definições da campanha são página.
      if (current.kind === 'campaign' && action.navId !== 'live' && action.navId !== 'meta') {
        app.goTo('live');
        ui.setPreview(false);
        ui.setCampaignNav(action.navId);
        ui.setHubTab('conteudo');
        return ui.setPanel('campaign');
      }
      return app.goTo(action.navId);
    }
    if (action.type === 'panel') {
      app.goTo('live');
      ui.setPreview(false);
      return ui.setPanel(action.panel);
    }
    command(action.id);
  };

  const context: EditorContextValue | null = doc ? { kind: current.kind, doc, system: refSystem, index, issues, readOnly: current.readOnly } : null;
  const audience = audienceOf(current.kind, active, doc);
  const showAudience = !(campaign && active.id === 'meta');

  const brand = (
    <>
      <span className="brand-mark" aria-hidden="true">
        <Icon name={campaign ? 'dice' : 'book'} size={18} />
      </span>
      <div className="brand-text">
        <strong title={current.filename}>{title}</strong>
        <span>{KIND_LABEL[current.kind].singular}</span>
      </div>
    </>
  );

  const leading = !campaign ? (
    <button type="button" className="back-btn" onClick={() => command(returnTo ? 'backToCampaign' : 'closeFile')}>
      <Icon name="arrowLeft" size={16} /> {returnTo ? 'Voltar à campanha' : 'Biblioteca'}
    </button>
  ) : null;

  const right = (
    <>
      {campaign && doc && <AccessSwitch />}
      {dirty ? (
        <span className="state dirty" role="status">
          Alterações por guardar
        </span>
      ) : (
        <span className="state saved">Guardado</span>
      )}
      <button type="button" className="btn primary" disabled={!dirty || busy || current.readOnly} onClick={() => command('save')} title="Ctrl+S">
        <Icon name="save" size={16} /> Guardar
      </button>
    </>
  );

  return (
    <div className={`app kind-${current.kind}`} data-theme={appearance.theme} data-skin={skin ? 'tokens' : undefined} style={{ ...fullTokens(appearance), ...skin, '--user-accent': appearance.accent, '--user-accent-ink': foregroundFor(appearance.accent), '--user-secondary': appearance.secondary, '--user-secondary-ink': foregroundFor(appearance.secondary) } as CSSProperties}>
      <TopBar menus={showTable ? menus : menus.filter((menu) => menu.id === 'file')} onAction={onAction} brand={brand} leading={leading} context={showTable ? 'Mesa ao vivo' : active.label} right={right} appearance={appearance} onAppearanceChange={setAppearance} />
      <div className={`app-body${showTable ? ' table-body' : ' editor-layout'}`}>
        {!showTable && (
          <WorkspaceSidebar
            menus={menus.filter((menu) => menu.id !== 'file')}
            navId={navId}
            kind={current.kind}
            dirty={dirty}
            onAction={onAction}
          />
        )}
        {campaign && doc && (
          <div className="stage-host" hidden={!showTable}>
            {context ? (
              <EditorContext.Provider value={context}>
                <TableStage role="gm" />
              </EditorContext.Provider>
            ) : (
              <TableStage role="gm" />
            )}
          </div>
        )}
        {!showTable && (
          <main className="page" id="main">
            <header className="page-head">
              <div className="crumbs">
                {mode === 'raw' ? (
                  <span className="audience-tag neutral">Dados brutos</span>
                ) : (
                  showAudience && (
                    <span className={`audience-tag ${audience}`}>
                      <Icon name={audience === 'gm' ? 'lock' : 'users'} size={12} /> {audience === 'gm' ? 'Só o mestre' : 'Para todos'}
                    </span>
                  )
                )}
                <h1>{mode === 'raw' ? current.filename : active.label}</h1>
              </div>
              {doc && <SearchBox kind={current.kind} doc={doc} />}
              {campaign && doc && (
                <button type="button" className="btn" onClick={() => useApp.getState().goTo('live')} title="Esc">
                  <Icon name="map" size={16} /> Voltar à mesa
                </button>
              )}
            </header>
            <div className="page-scroll">
              {current.readOnly && (
                <div className="note warn" role="alert">
                  Este ficheiro usa um formato mais recente do que esta versão da aplicação suporta. Podes lê-lo, mas não guardá-lo, para não o corromper.
                </div>
              )}
              {current.migratedFrom !== undefined && (
                <div className="note">Ficheiro atualizado do formato {current.migratedFrom} para o atual. Guarda para o escrever no disco; a versão antiga fica numa cópia de segurança.</div>
              )}
              {mode === 'raw' || !context ? (
                <RawEditor />
              ) : (
                <EditorContext.Provider value={context}>
                  {current.kind === 'system' && active.id === 'meta' && <SystemOverview nav={nav} />}
                  <ActiveView nav={active} />
                </EditorContext.Provider>
              )}
            </div>
            {doc && <IssuesBar issues={issues} nav={nav} doc={doc} />}
          </main>
        )}
      </div>
      {dialog === 'saveas' && <SaveAsDialog onClose={() => setDialog(null)} />}
      {dialog === 'backups' && <BackupsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
