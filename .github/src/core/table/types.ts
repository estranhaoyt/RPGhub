import type { ChanceTable } from './chance';
import type { RollResult } from './dice';

export interface Token {
  id: string;
  name: string;
  /** Centro do token, em píxeis do mapa. */
  x: number;
  y: number;
  /** Tamanho em casas da grelha (1 = uma casa). */
  size: number;
  color: string;
  /** Escondido aos jogadores: nunca é enviado para eles. */
  hidden: boolean;
  /** Ids dos jogadores que podem mover este token. */
  owners: string[];
  /** Imagem do token (nome do ficheiro em assets/); sem ela usa-se a cor. */
  image?: string;
  /** «figure»: a imagem aparece inteira (corpo completo, sem recorte redondo) sobre uma base. */
  shape?: 'circle' | 'figure';
  /** Personagem (ficha) a que o token pertence: dele vêm as barras e o painel ao clicar. */
  characterId?: string;
  /** Mostrar as barras de recursos por baixo do token (por omissão, sim). */
  showBars?: boolean;
  /** Barras calculadas pelo servidor a partir da ficha; nunca editadas à mão. */
  bars?: TokenBar[];
  /** Movimento por turno, em casas, definido à mão pelo mestre (sobrepõe o da ficha). 0 = imóvel. */
  movement?: number;
  /** Onde o token estava no início do turno: o círculo de movimento é centrado aqui. */
  origin?: { x: number; y: number };
  /** Raio do círculo de movimento, em píxeis do mapa. Calculado pelo servidor (ficha, condições e grelha); sem ele não há limite. */
  reach?: number;
  /** Olho fechado: escondido e invisível até para o mestre (só aparece na lista de tokens). Só conta se `hidden`. */
  off?: boolean;
  /** NPC da campanha a que o token pertence (para listar todos os NPCs sem duplicar). */
  npcId?: string;
}

/** Nevoeiro de guerra: só as células reveladas se veem; o resto fica coberto para os jogadores. */
export interface SceneFog {
  on: boolean;
  /** Lado de cada célula, em píxeis do mapa (fixado quando o nevoeiro é ligado). */
  size: number;
  /** Quantas casas à volta de um token de jogador se revelam quando ele se move (0 = só o mestre revela). */
  vision: number;
  /** Células rereveladas, «coluna,linha». */
  cells: string[];
}

export interface TokenBar {
  label: string;
  current: number;
  max: number;
}

export interface SceneImage {
  /** Nome do ficheiro em assets/ (conteúdo endereçado por hash). */
  asset: string;
  width: number;
  height: number;
}

/** Uma camada de imagem do mapa (vinda de um PSD ou acrescentada à mão). As escondidas nunca chegam aos jogadores. */
export interface SceneLayer {
  id: string;
  name: string;
  asset: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  opacity: number;
}

export interface Scene {
  id: string;
  name: string;
  image?: SceneImage;
  /** Camadas por cima da imagem de fundo, de baixo para cima. */
  layers?: SceneLayer[];
  width: number;
  height: number;
  grid: { size: number; show: boolean };
  tokens: Token[];
  /** Nevoeiro de guerra (ausente = desligado). */
  fog?: SceneFog;
  /** Efeitos contínuos ligados no mapa (chuva, neve…). */
  effects?: string[];
  /** Último efeito pontual (trovão, explosão…): `n` sobe a cada disparo para os ecrãs o repetirem. */
  burst?: { n: number; kind: string; /** Onde apareceu, em píxeis do mapa. */ x: number; y: number; /** Tamanho em casas de raio (1 a 6). */ size: number };
}

export const AMBIENT_EFFECTS = ['rain', 'storm', 'snow', 'sand', 'fog', 'embers'] as const;
export const BURST_EFFECTS = ['thunder', 'explosion', 'fight', 'magic', 'fire', 'frost', 'heal', 'poison'] as const;

export interface ChatMessage {
  id: string;
  at: string;
  kind: 'say' | 'roll' | 'notice';
  from: { id: string; name: string; role: 'gm' | 'player' | 'server' };
  /** 'gm' = só o mestre e quem escreveu. */
  to: 'all' | 'gm';
  text: string;
  roll?: RollResult;
}

/** Uma ficha de personagem ligada a um jogador. A estrutura (o que existe) é do mestre; ao jogador só cabem os valores. */
/** «Dono» das fichas que não pertencem a nenhum jogador (NPCs e personagens do mestre). */
export const GM_OWNER = '__gm';

export interface Sheet {
  characterId: string;
  /** Id do convite do jogador. */
  playerId: string;
  character: Record<string, unknown>;
  /** Separadores que o jogador escondeu dos outros jogadores (o mestre vê sempre tudo). */
  hidden?: SheetTab[];
}


/** Limites de pontos do sistema (todos opcionais): máximos por linha e totais a distribuir na criação. */
export interface SheetLimits {
  attributeMax?: number;
  skillMax?: number;
  /** Total de pontos que se pode gastar nos atributos / nas perícias enquanto a ficha está em criação. */
  attributePoints?: number;
  skillPoints?: number;
  /** Número máximo de habilidades na ficha. */
  abilityMax?: number;
  /** Movimento base por turno, em casas, quando a ficha, a espécie e a classe não o definem. */
  baseMovement?: number;
  /** Ataque com as mãos (sem arma): dado e atributos/perícias que somam. Definido no sistema. */
  unarmedDice?: string;
  unarmedRefs?: string[];
  /** Limite da SOMA de todos os bónus que um mesmo atributo ou perícia pode receber (espécie + carreira + condições…). */
  bonusMax?: number;
  /** Peso transportado: abaixo de `weightIdeal` = SOB PESO (leve); de `weightIdeal` a `weightMax` = PESO IDEAL; acima de `weightMax` = SOBREPESO. */
  weightIdeal?: number;
  weightMax?: number;
  /** O que cada faixa de peso muda na ficha (configurado pelo criador do sistema). */
  weightEffects?: { under?: SheetEffect[]; ideal?: SheetEffect[]; over?: SheetEffect[] };
}

/** Ponto de restauro de uma ficha: os valores de um momento anterior. */
export interface SheetSave {
  id: string;
  at: string;
  label: string;
  /** 'manual' foi pedido pelo mestre; 'auto' foi guardado pelo programa. */
  kind: 'manual' | 'auto';
  character: Record<string, unknown>;
}

export const SHEET_TABS = ['resumo', 'atributos', 'pericias', 'armas', 'mochila', 'ficha'] as const;
export type SheetTab = (typeof SHEET_TABS)[number];

export interface SheetCollection {
  key: string;
  label: string;
  role: string;
  entries: SheetEntry[];
}

/** Uma entrada do sistema, com o que as fichas precisam para rolar dados. */
/** Efeito de uma condição na ficha: o que muda enquanto o personagem a tiver. */
export interface SheetEffect {
  target: 'movement' | 'attribute' | 'skill' | 'resource' | 'tests' | 'armor';
  /** Atributo ou perícia afetado (alvos «attribute» e «skill»). */
  ref?: string;
  /** Nome do recurso afetado (alvo «resource»): o máximo muda. */
  name?: string;
  /** «add» soma (ou subtrai, com valor negativo); «mul» multiplica (0,5 = metade). */
  mode: 'add' | 'mul';
  value: number;
}

export interface SheetEntry {
  id: string;
  name: string;
  /** Dado do teste (perícias e atributos), ex.: 1d20. */
  dice?: string;
  /** Outra linha da ficha (atributo/perícia) cujo valor também entra como bónus. */
  bonusRef?: string;
  /** Limites deste atributo/perícia (sobrepõem-se aos limites gerais do sistema). */
  max?: number;
  min?: number;
  /** Imagem do item/habilidade (ficheiro em assets/). */
  image?: string;
  /** Texto curto (habilidades e condições): aparece na ficha do jogador. */
  summary?: string;
  /** Movimento por turno, em casas (espécies e classes). */
  movement?: number;
  /** Itens: proteção contra dano (1 a 20) enquanto equipado. */
  armor?: number;
  /** Atributos e perícias: limite da SOMA de todos os bónus (espécie, carreira, condições…) que se aplicam a este valor. */
  bonusMax?: number;
  /** Peso de cada unidade (para o peso transportado). */
  weight?: number;
  /** O que a condição faz à ficha enquanto o personagem a tiver. */
  effects?: SheetEffect[];
  /** Formas de usar este item (armas) ou esta habilidade: cada uma com o seu dado. */
  uses?: Array<{ name: string; dice: string; bonusRef?: string; bonusRef2?: string; bonusRef3?: string }>;
  /** Condições: quantas rondas dura (vazio = até o mestre a retirar). */
  duration?: number;
  /** Condições: o que acontece sozinho, na ronda de quem a tem. */
  turnEffects?: SheetTurnEffect[];
}

/** Consequência automática de uma condição. Só age na ronda de quem tem a condição. */
export interface SheetTurnEffect {
  /** No início ou no fim da ronda do personagem. */
  when: 'start' | 'end';
  /** damage: tira ao recurso; heal: soma ao recurso; skip: perde a ronda. */
  kind: 'damage' | 'heal' | 'skip';
  /** Nome do recurso (Vida…). Vazio = o primeiro recurso da ficha. */
  resource?: string;
  /** Número ou dado: «3», «1d4». Multiplica pelo nível da condição. */
  amount?: string;
  /** Só no dano: a armadura do personagem reduz o dano (por omissão o dano ignora a armadura). */
  armor?: boolean;
}

/** Quem joga e em que ordem quando o modo ronda está ligado. */
export interface RoundEntry {
  id: string;
  name: string;
  tokenId?: string;
  characterId?: string;
  initiative?: number;
  /** Só o mestre vê esta entrada (monstros escondidos). */
  hidden?: boolean;
}

export interface RoundState {
  active: boolean;
  /** Número da ronda (1, 2, 3…). */
  number: number;
  order: RoundEntry[];
  /** Índice, em `order`, de quem joga agora. */
  current: number;
}

/** O que os jogadores sabem da ronda: sem as entradas escondidas. */
export interface RoundView {
  active: boolean;
  number: number;
  order: RoundEntry[];
  currentId: string | null;
}

export interface SheetPatch {
  path: Array<string | number>;
  value: unknown;
}

/** O que mudou numa ficha: o mestre usa isto para atualizar a sua campanha e mostrar a notificação. */
export interface SheetEvent {
  kind: 'patch' | 'created' | 'finished' | 'status' | 'assigned' | 'unassigned' | 'published';
  characterId: string;
  playerId: string;
  playerName?: string;
  patches?: SheetPatch[];
  /** Só em 'created': a ficha inteira, para entrar na campanha. */
  character?: Record<string, unknown>;
  /** Texto pronto para mostrar ao mestre. */
  summary?: string;
}

/** Um documento para mostrar na mesa (cartas, mapas desenhados, pergaminhos…): páginas de imagem, com zoom. */
export interface HandoutDoc {
  id: string;
  title: string;
  /** Ficheiros em assets/, uma imagem por página. */
  pages: string[];
  /** Jogador que o tem na mão (e o pode mostrar a todos); null = só o mestre. */
  holder: string | null;
}

export interface TableState {
  version: 1;
  /** id (estável) do ficheiro de campanha a que esta mesa pertence. */
  campaignId: string;
  scenes: Scene[];
  activeSceneId: string | null;
  chat: ChatMessage[];
  /** Fichas dos jogadores (ausente em ficheiros antigos). */
  sheets?: Sheet[];
  /** Índice do sistema (id e nome) para as fichas mostrarem nomes e oferecerem escolhas. */
  sheetSystem?: SheetCollection[];
  /** Dado padrão dos testes do sistema (ex.: 1d20). */
  sheetDice?: string;
  /** Limites de pontos do sistema, para as fichas os fazerem cumprir. */
  sheetLimits?: SheetLimits;
  /** Pontos de restauro (valores anteriores) por personagem; sobrevivem a trocar o jogador. */
  saves?: Record<string, SheetSave[]>;
  /** Modo ronda (ordem de jogo). */
  round?: RoundState;
  /** Documentos do mestre (todos) e o que está a ser mostrado a toda a mesa. */
  docs?: HandoutDoc[];
  spotlight?: string | null;
  /** Tabelas de acaso da campanha (sincronizadas pelo mestre). */
  chance?: ChanceTable[];
}

export type Actor = { role: 'gm'; id: 'gm'; name: string } | { role: 'player'; id: string; name: string };

export type Command =
  | { type: 'scene.create'; name: string; width?: number; height?: number }
  | {
      type: 'scene.update';
      sceneId: string;
      patch: { name?: string; width?: number; height?: number; grid?: { size?: number; show?: boolean }; image?: SceneImage | null };
    }
  | { type: 'scene.activate'; sceneId: string | null }
  | { type: 'scene.delete'; sceneId: string }
  | { type: 'token.add'; sceneId: string; token: { name: string; x?: number; y?: number; size?: number; color?: string; hidden?: boolean; owners?: string[]; image?: string | null; shape?: 'circle' | 'figure'; characterId?: string | null; showBars?: boolean; movement?: number | null; off?: boolean; npcId?: string | null } }
  | { type: 'token.update'; sceneId: string; tokenId: string; patch: { name?: string; x?: number; y?: number; size?: number; color?: string; hidden?: boolean; owners?: string[]; image?: string | null; shape?: 'circle' | 'figure'; characterId?: string | null; showBars?: boolean; movement?: number | null; off?: boolean; npcId?: string | null } }
  | { type: 'token.resetMovement'; sceneId: string; tokenId?: string }
  | { type: 'token.remove'; sceneId: string; tokenId: string }
  | { type: 'token.ensure'; sceneId: string; items: Array<{ characterId?: string; npcId?: string; name: string; image?: string | null; color?: string }> }
  | { type: 'fog.set'; sceneId: string; on: boolean; vision?: number }
  | { type: 'fog.paint'; sceneId: string; cells: string[]; reveal: boolean }
  | { type: 'fog.all'; sceneId: string; reveal: boolean }
  | { type: 'sheet.damage'; characterId: string; amount: number; resource?: string; ignoreArmor?: boolean }
  | { type: 'scene.effects'; sceneId: string; effects: string[] }
  | { type: 'scene.layers'; sceneId: string; layers: SceneLayer[] }
  | { type: 'scene.burst'; sceneId: string; kind: string; x?: number; y?: number; size?: number }
  | { type: 'token.move'; sceneId: string; tokenId: string; x: number; y: number }
  | { type: 'chat.say'; text: string; to?: 'all' | 'gm' }
  | { type: 'dice.roll'; expr: string; to?: 'all' | 'gm'; label?: string; ref?: string }
  | { type: 'chat.clear' }
  | { type: 'sheet.assign'; characterId: string; playerId: string; character: Record<string, unknown>; npcId?: string }
  | { type: 'sheet.unassign'; characterId: string }
  | { type: 'chance.sync'; tables: unknown }
  | { type: 'chance.roll'; tableId: string }
  | { type: 'sheet.publish'; characterId: string; character: Record<string, unknown> }
  | { type: 'sheet.system'; collections: SheetCollection[]; testDice?: string; limits?: SheetLimits }
  | { type: 'sheet.save'; characterId: string; label?: string; character?: Record<string, unknown> }
  | { type: 'sheet.save.delete'; characterId: string; saveId: string }
  | { type: 'sheet.edit'; characterId: string; patches: SheetPatch[] }
  | { type: 'sheet.visibility'; characterId: string; hidden: SheetTab[] }
  | { type: 'doc.add'; title: string; pages: string[] }
  | { type: 'doc.remove'; docId: string }
  | { type: 'doc.give'; docId: string; playerId: string | null }
  | { type: 'doc.show'; docId: string }
  | { type: 'doc.hide' }
  | { type: 'round.config'; order: RoundEntry[] }
  | { type: 'round.start' }
  | { type: 'round.stop' }
  | { type: 'round.next' }
  | { type: 'round.roll'; expr?: string; entryId?: string };

/** O que cada um vê. O mestre vê tudo; o jogador só a cena ativa, sem tokens escondidos, e conversas públicas. */
export type TableView =
  | { kind: 'gm'; table: TableState }
  | { kind: 'player'; activeSceneId: string | null; scene: Scene | null; chat: ChatMessage[]; sheets: Sheet[]; others: Sheet[]; sheetSystem: SheetCollection[]; sheetDice: string; sheetLimits: SheetLimits; round: RoundView; docs: HandoutDoc[]; spotlight: string | null };

export interface Presence {
  id: string;
  name: string;
  online: boolean;
}
