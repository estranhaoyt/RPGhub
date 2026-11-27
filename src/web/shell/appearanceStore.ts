import { create } from 'zustand';
import { readAppearance, writeAppearance, type AppearanceSettings } from './appearance';
import { EMPTY_PACK, readStylePack, writeStylePack, type StylePack } from './stylePack';

interface AppearanceStore {
  appearance: AppearanceSettings;
  pack: StylePack;
  setAppearance(next: AppearanceSettings): void;
  setPack(next: StylePack): void;
}

/** Tema e estilo são uma só escolha para todo o programa: mudam num sítio e mudam em todos, e ficam guardados. */
export const useAppearance = create<AppearanceStore>((set) => ({
  appearance: readAppearance(),
  pack: readStylePack() ?? EMPTY_PACK,
  setAppearance: (next) => { writeAppearance(next); set({ appearance: next }); },
  setPack: (next) => { writeStylePack(next); set({ pack: next }); },
}));
