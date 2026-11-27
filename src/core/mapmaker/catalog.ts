// Catálogos do criador de mapas: terrenos e objetos. Os códigos numéricos dos terrenos são
// gravados nos ficheiros (um byte por célula): NUNCA mudes nem reutilizes um código existente.

export interface TerrainDef {
  /** Código gravado no ficheiro (0..255). */
  code: number;
  id: string;
  name: string;
  /** Cor base #rrggbb. */
  color: string;
  /** Estrada (calçada, asfalto…): ganha marcações no render 2D. */
  road?: boolean;
  /** Água: ondulação, espuma na margem e leito mais baixo em 3D. */
  water?: boolean;
  /** Profundidade visual (3D) abaixo da altura da célula. */
  depth?: number;
}

export const TERRAINS: readonly TerrainDef[] = [
  { code: 0, id: 'grass', name: 'Relva', color: '#5f9e4a' },
  { code: 1, id: 'tallgrass', name: 'Relva alta', color: '#4b8a3b' },
  { code: 2, id: 'dirt', name: 'Terra', color: '#8a6a47' },
  { code: 3, id: 'sand', name: 'Areia', color: '#dccb8c' },
  { code: 4, id: 'stone', name: 'Pedra / rocha', color: '#8d8f93' },
  { code: 5, id: 'snow', name: 'Neve', color: '#f0f5f9' },
  { code: 6, id: 'water', name: 'Água', color: '#3f88c8', water: true, depth: 0.25 },
  { code: 7, id: 'deepwater', name: 'Água funda', color: '#244f8f', water: true, depth: 0.6 },
  { code: 8, id: 'mud', name: 'Lama', color: '#5d4936' },
  { code: 9, id: 'dirtroad', name: 'Estrada de terra', color: '#ab8758', road: true },
  { code: 10, id: 'cobble', name: 'Estrada de pedra (calçada)', color: '#9b968d', road: true },
  { code: 11, id: 'asphalt', name: 'Estrada de asfalto', color: '#3c3e44', road: true },
  { code: 12, id: 'wood', name: 'Madeira (soalho)', color: '#a97a4c' },
  { code: 13, id: 'gravel', name: 'Cascalho', color: '#a29d93' },
  { code: 14, id: 'ice', name: 'Gelo', color: '#bde2f0' },
  { code: 15, id: 'swamp', name: 'Pântano', color: '#4d6a3e' },
];

export const BASE_TERRAIN = 0;
export const ROAD_TERRAINS: readonly TerrainDef[] = TERRAINS.filter((t) => t.road);

const BY_CODE = new Map<number, TerrainDef>(TERRAINS.map((t) => [t.code, t]));
const BASE = TERRAINS[0]!;

/** Terreno por código; códigos desconhecidos caem na relva (nunca rebenta). */
export function terrainByCode(code: number): TerrainDef {
  return BY_CODE.get(code) ?? BASE;
}
export const isValidTerrain = (code: number): boolean => BY_CODE.has(code);

export interface ObjectDef {
  id: string;
  name: string;
  /** Diâmetro aproximado em células (para seleção e espaçamento). */
  size: number;
  category: 'vegetacao' | 'rocha' | 'estrutura' | 'diversos';
}

export const OBJECTS: readonly ObjectDef[] = [
  { id: 'tree', name: 'Árvore', size: 2.2, category: 'vegetacao' },
  { id: 'pine', name: 'Pinheiro', size: 1.8, category: 'vegetacao' },
  { id: 'bush', name: 'Arbusto', size: 1, category: 'vegetacao' },
  { id: 'flowers', name: 'Flores', size: 0.8, category: 'vegetacao' },
  { id: 'mushrooms', name: 'Cogumelos', size: 0.5, category: 'vegetacao' },
  { id: 'log', name: 'Tronco', size: 1.6, category: 'vegetacao' },
  { id: 'rock', name: 'Pedra', size: 0.8, category: 'rocha' },
  { id: 'boulder', name: 'Rochedo', size: 1.8, category: 'rocha' },
  { id: 'barrel', name: 'Barril', size: 0.7, category: 'diversos' },
  { id: 'crate', name: 'Caixote', size: 0.8, category: 'diversos' },
  { id: 'tent', name: 'Tenda', size: 2.4, category: 'estrutura' },
  { id: 'campfire', name: 'Fogueira', size: 1, category: 'diversos' },
  { id: 'bridge', name: 'Ponte', size: 3, category: 'estrutura' },
];

const OBJ_BY_ID = new Map<string, ObjectDef>(OBJECTS.map((o) => [o.id, o]));
export const objectDef = (id: string): ObjectDef | undefined => OBJ_BY_ID.get(id);
export const isValidObjectType = (id: string): boolean => OBJ_BY_ID.has(id);

export const MIN_SIZE = 8;
export const MAX_SIZE = 200;
export const MIN_HEIGHT = -4;
export const MAX_HEIGHT = 16;
export const MAX_OBJECTS = 5000;
export const MIN_CELL = 8;
export const MAX_CELL = 256;

export const SIZE_PRESETS = [
  { id: 'small', name: 'Pequeno', width: 30, height: 20 },
  { id: 'medium', name: 'Médio', width: 50, height: 35 },
  { id: 'large', name: 'Grande', width: 100, height: 70 },
] as const;
