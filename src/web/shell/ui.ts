import { create } from 'zustand';

/** Painéis laterais da mesa. Os do mestre nunca existem na vista dos jogadores. */
export type Panel = 'docs' | 'rounds' | 'scenes' | 'tokens' | 'players' | 'reference' | 'character' | 'sheet' | 'effects' | 'chance' | 'campaign';
export type Tool = 'select' | 'ruler' | 'fog';

interface UiState {
  panel: Panel | null;
  /** Mestre: ver a mesa tal como os jogadores a veem (sem tokens escondidos nem ferramentas). */
  previewAsPlayer: boolean;
  tool: Tool;
  /** Rolagens privadas (só o mestre vê): vale para os dados livres e para as rolagens da ficha. */
  secretRolls: boolean;
  /** Bónus manual somado às rolagens da ficha. */
  manualBonus: number;
  /** Painel dos dados livres aberto. */
  diceOpen: boolean;
  /** Efeito escolhido no painel «Efeitos do mapa»: o próximo clique no mapa dispara-o nesse sítio. */
  placingFx: { kind: string; size: number } | null;
  setPlacingFx(fx: { kind: string; size: number } | null): void;
  /** Personagem que o painel da ficha mostra (vem do clique num token). */
  focusCharacter: string | null;
  /** NPC (ou personagem sem ficha) aberto a partir da lista de tokens. */
  focusNpc: { id: string; tokenId: string } | null;
  /** Secção da campanha aberta no painel «Campanha» da mesa. */
  campaignNav: string | null;
  /** Separador do painel «Campanha» do mestre. */
  hubTab: 'fichas' | 'conteudo';
  /** Documento aberto no visor (o que o mestre mostra a todos abre sozinho). */
  viewDoc: string | null;
  setViewDoc(id: string | null): void;
  /** Como o mestre move tokens: puxando uma seta (igual aos jogadores) ou arrastando-os livremente. */
  moveMode: 'none' | 'arrow' | 'free';
  setMoveMode(mode: 'none' | 'arrow' | 'free'): void;
  setHubTab(tab: 'fichas' | 'conteudo'): void;
  setCampaignNav(id: string | null): void;
  setFocusCharacter(id: string | null): void;
  setFocusNpc(f: { id: string; tokenId: string } | null): void;
  setSecret(on: boolean): void;
  setManualBonus(n: number): void;
  setDiceOpen(open: boolean): void;
  /** A mesa está à vista (e não coberta por uma página de edição): só então as teclas da mesa funcionam. */
  tableVisible: boolean;
  chatFocusNonce: number;
  setTableVisible(visible: boolean): void;
  setPanel(panel: Panel | null): void;
  togglePanel(panel: Panel): void;
  setPreview(on: boolean): void;
  setTool(tool: Tool): void;
  focusChat(): void;
}

export const useUi = create<UiState>()((set, get) => ({
  panel: null,
  previewAsPlayer: false,
  tool: 'select',
  focusCharacter: null,
  focusNpc: null,
  campaignNav: null,
  hubTab: 'fichas',
  viewDoc: null,
  setViewDoc: (viewDoc) => set({ viewDoc }),
  moveMode: 'none',
  setMoveMode: (moveMode) => set({ moveMode }),
  setHubTab: (hubTab) => set({ hubTab }),
  setCampaignNav: (campaignNav) => set({ campaignNav }),
  setFocusCharacter: (focusCharacter) => set({ focusCharacter }),
  setFocusNpc: (focusNpc) => set({ focusNpc }),
  secretRolls: false,
  manualBonus: 0,
  diceOpen: false,
  placingFx: null,
  setPlacingFx: (placingFx) => set({ placingFx }),
  setSecret: (secretRolls) => set({ secretRolls }),
  setManualBonus: (manualBonus) => set({ manualBonus: Math.max(-50, Math.min(50, manualBonus)) }),
  setDiceOpen: (diceOpen) => set({ diceOpen }),
  tableVisible: true,
  chatFocusNonce: 0,
  setTableVisible: (tableVisible) => set({ tableVisible }),
  setPanel: (panel) => set({ panel }),
  togglePanel: (panel) => set({ panel: get().panel === panel ? null : panel }),
  setPreview: (previewAsPlayer) => set({ previewAsPlayer, ...(previewAsPlayer ? { panel: null } : {}) }),
  setTool: (tool) => set({ tool }),
  focusChat: () => set({ chatFocusNonce: get().chatFocusNonce + 1 }),
}));
