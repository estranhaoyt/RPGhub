import type { Menu, MenuAction, MenuItem } from './menus';
import type { IconName } from './Icon';
import { Icon } from './Icon';
import { useUi } from './ui';
import type { FileKind } from '../../core/model/common';

const NAV_ICONS: Record<string, IconName> = {
  live: 'map',
  meta: 'file',
  ruleset: 'book',
  rules: 'scroll',
  categories: 'grid',
  houseRules: 'sword',
  gmNotes: 'lock',
  characters: 'users',
  shared: 'layers',
  npcs: 'users',
  locations: 'globe',
  encounters: 'sword',
  quests: 'scroll',
  journal: 'book',
  worldState: 'layers',
  history: 'file',
};

const PANEL_ICONS: Record<string, IconName> = {
  scenes: 'layers',
  tokens: 'token',
  players: 'users',
  reference: 'book',
};

function iconFor(item: MenuItem): IconName {
  if (item.action.type === 'panel') return PANEL_ICONS[item.action.panel] ?? 'grid';
  if (item.action.type === 'command') {
    if (item.action.id === 'preview') return 'eye';
    if (item.action.id === 'chat') return 'chat';
    if (item.action.id === 'save') return 'save';
    if (item.action.id === 'raw') return 'file';
    return 'folder';
  }
  const id = item.action.navId;
  return NAV_ICONS[id] ?? (id.startsWith('coll:') ? 'book' : 'grid');
}

function isCurrent(item: MenuItem, navId: string, panel: string | null, preview: boolean): boolean {
  if (item.action.type === 'nav') return item.action.navId === navId;
  if (item.action.type === 'panel') return item.action.panel === panel;
  return item.action.id === 'preview' && preview;
}

export function WorkspaceSidebar({
  menus,
  navId,
  kind,
  dirty,
  onAction,
}: {
  menus: readonly Menu[];
  navId: string;
  kind: FileKind;
  dirty: boolean;
  onAction(action: MenuAction): void;
}) {
  const panel = useUi((s) => s.panel);
  const preview = useUi((s) => s.previewAsPlayer);

  return (
    <aside className="workspace-sidebar" aria-label="Navegação da campanha">
      <nav className="sidebar-nav">
        {menus.map((menu) => {
          const visibleGroups = menu.groups.filter((group) => group.items.length > 0);
          if (!visibleGroups.length) return null;
          return (
            <section className={`sidebar-section ${menu.audience}`} key={menu.id}>
              <div className="sidebar-section-title">
                {menu.audience === 'gm' ? <Icon name="lock" size={12} /> : menu.audience === 'all' ? <Icon name="users" size={12} /> : <Icon name={menu.icon} size={12} />}
                <span>{menu.label}</span>
              </div>
              {visibleGroups.map((group) => (
                <div className={`sidebar-group ${group.audience ?? ''}`} key={group.id}>
                  {group.title && group.title !== menu.label && <div className="sidebar-group-label">{group.title}</div>}
                  {group.items.map((item) => {
                    const active = isCurrent(item, navId, panel, preview);
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className={`sidebar-link${active ? ' active' : ''}${item.disabled ? ' disabled' : ''}`}
                        disabled={item.disabled}
                        aria-current={active ? 'page' : undefined}
                        title={item.hint ? `${item.label} — ${item.hint}` : item.label}
                        onClick={() => onAction(item.action)}
                      >
                        <span className="sidebar-link-icon"><Icon name={iconFor(item)} size={16} /></span>
                        <span className="sidebar-link-label">{item.label}</span>
                        {item.severity && <span className={`sidebar-severity ${item.severity}`} />}
                        {item.active && <span className="sidebar-current"><Icon name="eye" size={12} /></span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </section>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <span className={`sidebar-save-dot${dirty ? ' dirty' : ''}`} />
        <div>
          <strong>{dirty ? 'Alterações pendentes' : 'Tudo guardado'}</strong>
          <span>{kind === 'campaign' ? 'Campanha local' : 'Sistema de regras'}</span>
        </div>
        <span className="sidebar-footer-lock"><Icon name="lock" size={13} /></span>
      </div>
    </aside>
  );
}
