import type { Audience } from '../../core/sections/audience';
import { splitByAudience } from '../../core/sections/audience';
import { itemsOf } from '../../core/sections/registry';
import type { NavItem } from '../../core/sections/types';
import type { FileKind } from '../../core/model/common';
import type { IconName } from './Icon';
import type { Panel } from './ui';

export type CommandId =
  | 'save'
  | 'saveAs'
  | 'export'
  | 'backups'
  | 'raw'
  | 'closeFile'
  | 'editSystem'
  | 'backToCampaign'
  | 'preview'
  | 'chat'
  | 'fullscreen'
  | 'openFolder'
  | 'changeFolder'
  | 'quit';

export type MenuAction = { type: 'nav'; navId: string } | { type: 'panel'; panel: Panel } | { type: 'command'; id: CommandId };

export interface MenuItem {
  id: string;
  label: string;
  hint?: string;
  shortcut?: string;
  count?: number;
  severity?: 'error' | 'warning';
  action: MenuAction;
  disabled?: boolean;
  /** Mostrado como ligado (ex.: «Ver como jogador»). */
  active?: boolean;
}

export interface MenuGroup {
  id: string;
  title?: string;
  /** Pinta o cabeçalho: verde «para todos» ou violeta «só o mestre». */
  audience?: Audience;
  items: MenuItem[];
}

export interface Menu {
  id: string;
  label: string;
  audience: Audience | 'neutral';
  icon: IconName;
  /** Clicar no botão (em vez de só passar o rato) executa esta ação. */
  action?: MenuAction;
  groups: MenuGroup[];
}

export interface MenuContext {
  kind: FileKind;
  doc: Record<string, unknown> | null;
  nav: readonly NavItem[];
  issueByNav: ReadonlyMap<string, 'error' | 'warning'>;
  /** Dentro do programa (Electron): há pasta, ecrã inteiro e sair. */
  desktop: boolean;
  dirty: boolean;
  readOnly: boolean;
  hasSystem: boolean;
  previewAsPlayer: boolean;
}

const navItem = (item: NavItem, ctx: MenuContext): MenuItem => ({
  id: `nav:${item.id}`,
  label: item.label,
  action: { type: 'nav', navId: item.id },
  ...(item.type === 'collection' && ctx.doc ? { count: itemsOf(ctx.doc, item.section).length } : {}),
  ...(ctx.issueByNav.has(item.id) ? { severity: ctx.issueByNav.get(item.id)! } : {}),
});

const command = (id: CommandId, label: string, extra: Partial<MenuItem> = {}): MenuItem => ({ id: `cmd:${id}`, label, action: { type: 'command', id }, ...extra });
const panel = (p: Panel, label: string, extra: Partial<MenuItem> = {}): MenuItem => ({ id: `panel:${p}`, label, action: { type: 'panel', panel: p }, ...extra });

function fileMenu(ctx: MenuContext): Menu {
  const campaign = ctx.kind === 'campaign';
  const groups: MenuGroup[] = [
    {
      id: 'file',
      items: [
        ...(campaign ? [navItem(ctx.nav.find((n) => n.id === 'meta')!, ctx)] : []),
        command('save', 'Guardar', { shortcut: 'Ctrl+S', disabled: !ctx.dirty || ctx.readOnly }),
        command('saveAs', 'Guardar como…'),
        command('export', 'Exportar ficheiro'),
        command('backups', 'Cópias de segurança'),
        command('raw', 'Dados brutos (JSON)'),
      ],
    },
    { id: 'library', items: [command('closeFile', campaign ? 'Trocar de campanha' : 'Biblioteca de ficheiros')] },
  ];
  if (ctx.desktop) {
    groups.push({
      id: 'app',
      items: [
        command('openFolder', 'Abrir a pasta dos ficheiros'),
        command('changeFolder', 'Mudar a pasta dos ficheiros…'),
        command('fullscreen', 'Ecrã inteiro', { shortcut: 'F11' }),
        command('quit', 'Sair do programa'),
      ],
    });
  }
  return { id: 'file', label: 'Ficheiro', audience: 'neutral', icon: 'file', groups };
}

/**
 * Menus do topo. A mesma lista serve para o hover: cada menu abre com as suas opções clicáveis.
 * Regra de ouro: tudo o que os jogadores também veem está em «Para todos»; preparação e segredos em «Só o mestre».
 */
export function buildMenus(ctx: MenuContext): Menu[] {
  const split = splitByAudience(ctx.kind, ctx.nav.filter((n) => !('hidden' in n && n.hidden)), ctx.doc);
  const sorted = (items: NavItem[]) => items.map((i) => navItem(i, ctx));

  if (ctx.kind === 'system') {
    const rules = split.all.filter((i) => !i.id.startsWith('coll:'));
    const categories = split.all.filter((i) => i.id.startsWith('coll:'));
    return [
      {
        id: 'all',
        label: 'Para todos',
        audience: 'all',
        icon: 'users',
        groups: [
          { id: 'rules', title: 'Regras e informação', audience: 'all', items: sorted(rules) },
          ...(categories.length ? [{ id: 'categories', title: 'Categorias do sistema', audience: 'all' as const, items: sorted(categories) }] : []),
        ],
      },
      { id: 'gm', label: 'Só o mestre', audience: 'gm', icon: 'lock', groups: [{ id: 'gm', title: 'Preparação do mestre', audience: 'gm', items: sorted(split.gm) }] },
      fileMenu(ctx),
    ];
  }

  return [
    {
      id: 'table',
      label: 'Mesa',
      audience: 'neutral',
      icon: 'map',
      action: { type: 'nav', navId: 'live' },
      groups: [
        {
          id: 'shared',
          title: 'Jogo',
          audience: 'all',
          items: [
            { id: 'nav:live', label: 'Ver o mapa', action: { type: 'nav', navId: 'live' } },
            command('chat', 'Escrever na conversa', { shortcut: 'Enter' }),
            panel('effects', 'Efeitos do mapa'),
          ],
        },
        {
          id: 'gm',
          title: 'Preparar a sessão',
          audience: 'gm',
          items: [
            panel('scenes', 'Cenas e mapas'),
            panel('tokens', 'Tokens'),
            panel('players', 'Jogadores e convites'),
            panel('sheet', 'Ficha do personagem'),
            panel('reference', 'Consulta rápida', { shortcut: 'Ctrl+K' }),
            command('preview', 'Ver como jogador', { active: ctx.previewAsPlayer, hint: 'Esconde o que só tu vês' }),
          ],
        },
      ],
    },
    { id: 'all', label: 'Mundo', audience: 'all', icon: 'users', groups: [{ id: 'all', title: 'Os jogadores conhecem', audience: 'all', items: sorted(split.all) }] },
    { id: 'gm', label: 'Segredos', audience: 'gm', icon: 'lock', groups: [{ id: 'gm', title: 'Só tu vês', audience: 'gm', items: sorted(split.gm) }] },
    {
      id: 'system',
      label: 'Regras',
      audience: 'neutral',
      icon: 'book',
      groups: [
        {
          id: 'system',
          items: [
            panel('reference', 'Consultar as regras', { hint: 'Sem sair da mesa' }),
            command('editSystem', 'Editar as regras…', { disabled: !ctx.hasSystem, hint: ctx.hasSystem ? undefined : 'Esta campanha não tem sistema' }),
            { id: 'nav:meta', label: ctx.hasSystem ? 'Trocar de sistema' : 'Escolher um sistema', action: { type: 'nav', navId: 'meta' } },
          ],
        },
      ],
    },
    fileMenu(ctx),
  ];
}

/** Atalho: onde fica um item de navegação (para o título das páginas). */
export function audienceLabel(audience: Audience | 'neutral'): string {
  return audience === 'all' ? 'Para todos' : audience === 'gm' ? 'Só o mestre' : '';
}
