import type { HandoutDoc, RoundView, ChatMessage, Presence, Scene, Sheet, SheetCollection, SheetEvent, SheetLimits, SheetSave } from '../../core/table/types';

export interface LiveData {
  status: 'idle' | 'connecting' | 'open' | 'closed' | 'error';
  error: string | null;
  you: { id: string; name: string; role: 'gm' | 'player' } | null;
  tableOpen: boolean;
  campaignName: string;
  /** O mestre recebe todas as cenas; o jogador só a ativa. */
  scenes: Scene[];
  activeSceneId: string | null;
  chat: ChatMessage[];
  presence: Presence[];
  /** O mestre recebe todas as fichas; o jogador só as suas. */
  sheets: Sheet[];
  /** Fichas dos outros jogadores, já filtradas pelo servidor (só o que cada dono deixa ver). */
  others: Sheet[];
  sheetSystem: SheetCollection[];
  sheetDice: string;
  /** Limites de pontos do sistema (máximos e pontos a distribuir). */
  sheetLimits: SheetLimits;
  /** Pontos de restauro por personagem (só o mestre os recebe). */
  saves: Record<string, SheetSave[]>;
  /** Última alteração a uma ficha (só o mestre a recebe): `n` sobe a cada uma. */
  sheetEvent: { n: number; event: SheetEvent; events?: SheetEvent[] } | null;
  /** Modo ronda (o que os jogadores veem; o mestre recebe tudo e vê as entradas escondidas). */
  round: RoundView;
  /** Documentos que posso ver (o mestre vê todos) e o que está a ser mostrado a toda a mesa. */
  docs: HandoutDoc[];
  spotlight: string | null;
}

export const initialLive: LiveData = {
  status: 'idle',
  error: null,
  you: null,
  tableOpen: false,
  campaignName: '',
  scenes: [],
  activeSceneId: null,
  chat: [],
  presence: [],
  sheets: [],
  others: [],
  sheetSystem: [],
  sheetDice: '1d20',
  sheetLimits: {},
  saves: {},
  sheetEvent: null,
  round: { active: false, number: 1, order: [], currentId: null },
  docs: [],
  spotlight: null,
};

const CHAT_LIMIT = 500;
const toRound = (v: any): RoundView => (v && typeof v === 'object' ? { active: v.active === true, number: Number(v.number) || 1, order: Array.isArray(v.order) ? v.order : [], currentId: typeof v.currentId === 'string' ? v.currentId : null } : { active: false, number: 1, order: [], currentId: null });
/** O mestre recebe a ronda inteira (com os escondidos). */
const fullRound = (r: any): RoundView => (r && typeof r === 'object' ? toRound({ ...r, currentId: r.active ? r.order?.[r.current]?.id ?? null : null }) : toRound(null));
const arr = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

/** Aplica um evento do servidor ao estado local. Pura e tolerante: um evento mal formado nunca rebenta a interface. */
export function reduceLiveEvent(data: LiveData, event: string, payload: any): LiveData {
  switch (event) {
    case 'hello': {
      const view = payload?.view;
      const base = { ...data, status: 'open' as const, error: null, you: payload?.you ?? data.you, tableOpen: payload?.tableOpen === true, campaignName: String(payload?.campaignName ?? ''), presence: arr<Presence>(payload?.presence) };
      if (!view) return { ...base, scenes: [], activeSceneId: null, chat: [], sheets: [], others: [], sheetSystem: [] };
      if (view.kind === 'gm') return { ...base, scenes: arr<Scene>(view.table?.scenes), activeSceneId: view.table?.activeSceneId ?? null, chat: arr<ChatMessage>(view.table?.chat), sheets: arr<Sheet>(view.table?.sheets), others: [], sheetSystem: arr<SheetCollection>(view.table?.sheetSystem), sheetDice: String(view.table?.sheetDice ?? '1d20'), sheetLimits: (view.table?.sheetLimits ?? {}) as SheetLimits, saves: (view.table?.saves ?? {}) as Record<string, SheetSave[]>, round: fullRound(view.table?.round), docs: arr<HandoutDoc>(view.table?.docs), spotlight: view.table?.spotlight ?? null };
      return { ...base, scenes: view.scene ? [view.scene] : [], activeSceneId: view.activeSceneId ?? null, chat: arr<ChatMessage>(view.chat), sheets: arr<Sheet>(view.sheets), others: arr<Sheet>(view.others), sheetSystem: arr<SheetCollection>(view.sheetSystem), sheetDice: String(view.sheetDice ?? '1d20'), sheetLimits: (view.sheetLimits ?? {}) as SheetLimits, saves: {}, round: toRound(view.round), docs: arr<HandoutDoc>(view.docs), spotlight: view.spotlight ?? null };
    }
    case 'scene': {
      if (Array.isArray(payload?.scenes)) return { ...data, scenes: payload.scenes, activeSceneId: payload.activeSceneId ?? null };
      return { ...data, scenes: payload?.scene ? [payload.scene] : [], activeSceneId: payload?.activeSceneId ?? null };
    }
    case 'chat': {
      const message = payload?.message as ChatMessage | undefined;
      if (!message || data.chat.some((m) => m.id === message.id)) return data;
      return { ...data, chat: [...data.chat, message].slice(-CHAT_LIMIT) };
    }
    case 'sheet': {
      const next = { ...data, sheets: arr<Sheet>(payload?.sheets), others: arr<Sheet>(payload?.others), sheetSystem: arr<SheetCollection>(payload?.sheetSystem) };
      if (typeof payload?.sheetDice === 'string') next.sheetDice = payload.sheetDice;
      if (payload?.sheetLimits && typeof payload.sheetLimits === 'object') next.sheetLimits = payload.sheetLimits as SheetLimits;
      next.saves = payload?.saves && typeof payload.saves === 'object' ? (payload.saves as Record<string, SheetSave[]>) : {};
      return payload?.event ? { ...next, sheetEvent: { n: (data.sheetEvent?.n ?? 0) + 1, event: payload.event as SheetEvent, ...(Array.isArray(payload.events) ? { events: payload.events as SheetEvent[] } : {}) } } : next;
    }
    case 'docs':
      return { ...data, docs: arr<HandoutDoc>(payload?.docs), spotlight: typeof payload?.spotlight === 'string' ? payload.spotlight : null };
    case 'round': {
      return { ...data, round: toRound(payload?.round) };
    }
    case 'chat-cleared':
      return { ...data, chat: [] };
    case 'presence':
      return { ...data, presence: arr<Presence>(payload?.presence) };
    case 'closed':
      return { ...data, status: 'closed', error: String(payload?.reason ?? 'A ligação foi fechada pelo mestre.') };
    default:
      return data;
  }
}

export const activeScene = (data: Pick<LiveData, 'scenes' | 'activeSceneId'>): Scene | null => data.scenes.find((s) => s.id === data.activeSceneId) ?? null;
