import { useEffect, useRef } from 'react';
import { isObject, type JsonObject } from '../../core/lib/path';
import { mergeServerValues, stableJson } from '../../core/table/sheetSync';
import { applyPatch } from '../../core/table/sheets';
import { clampCharacter, cleanLimits } from '../../core/table/limits';
import type { SheetCollection, SheetLimits } from '../../core/table/types';
import { useLive } from '../live/store';
import { useApp } from '../state/app';

const PUBLISH_DELAY_MS = 600;

/** O sistema reduzido ao que as fichas precisam: nomes, dados dos testes e formas de usar os itens. */
export function systemIndexOf(system: unknown): { collections: SheetCollection[]; testDice: string; limits: SheetLimits } {
  const doc = isObject(system) ? system : {};
  const collections = isObject(doc.collections) ? doc.collections : {};
  const out: SheetCollection[] = [];
  for (const [key, value] of Object.entries(collections)) {
    if (!isObject(value)) continue;
    const entries = Array.isArray(value.entries) ? value.entries : [];
    out.push({
      key,
      label: typeof value.label === 'string' ? value.label : key,
      role: typeof value.role === 'string' ? value.role : '',
      entries: entries.flatMap((e) =>
        isObject(e) && typeof e.id === 'string' && typeof e.name === 'string'
          ? [{ id: e.id, name: e.name, ...(typeof e.dice === 'string' ? { dice: e.dice } : {}), ...(typeof e.bonusRef === 'string' ? { bonusRef: e.bonusRef } : {}), ...(typeof e.max === 'number' ? { max: e.max } : {}), ...(typeof e.min === 'number' ? { min: e.min } : {}), ...(typeof e.summary === 'string' && e.summary ? { summary: e.summary } : {}), ...(typeof e.movement === 'number' ? { movement: e.movement } : {}), ...(typeof e.armor === 'number' ? { armor: e.armor } : {}), ...(typeof e.bonusMax === 'number' ? { bonusMax: e.bonusMax } : {}), ...(typeof e.weight === 'number' ? { weight: e.weight } : {}), ...(Array.isArray(e.effects) ? { effects: e.effects as never } : {}), ...(Array.isArray(e.uses) ? { uses: e.uses as never } : {}), ...(typeof e.image === 'string' && e.image ? { image: e.image } : {}), ...(typeof e.duration === 'number' ? { duration: e.duration } : {}), ...(Array.isArray(e.turnEffects) ? { turnEffects: e.turnEffects as never } : {}) }]
          : [],
      ),
    });
  }
  const ruleset = isObject(doc.ruleset) ? doc.ruleset : {};
  return { collections: out, testDice: typeof ruleset.testDice === 'string' && ruleset.testDice.trim() ? ruleset.testDice.trim() : '1d20', limits: cleanLimits(ruleset) };
}

const charactersOf = (doc: JsonObject): JsonObject[] => (Array.isArray(doc.characters) ? (doc.characters as JsonObject[]) : []);

/**
 * Só no ecrã do mestre. Mantém três coisas em ordem:
 *  1. o que os jogadores mudam nas fichas entra na campanha (e o mestre recebe uma notificação);
 *  2. o que o mestre muda nas fichas dos jogadores (estrutura) é publicado para o servidor;
 *  3. o sistema (nomes e dados dos testes) é publicado para os jogadores poderem rolar «Atletismo».
 * Não desenha nada.
 */
export function SheetSync() {
  const sheets = useLive((s) => s.sheets);
  const sheetEvent = useLive((s) => s.sheetEvent);
  const status = useLive((s) => s.status);
  const tableOpen = useLive((s) => s.tableOpen);
  const send = useLive((s) => s.send);
  const doc = useApp((s) => s.current?.doc ?? null);
  const system = useApp((s) => s.system);
  const reconciled = useRef(false);
  const lastEvent = useRef(0);
  const lastSystem = useRef('');
  const timer = useRef<number | undefined>(undefined);

  // Nova ligação: volta a reconciliar.
  useEffect(() => {
    if (status !== 'open') reconciled.current = false;
  }, [status]);
  useEffect(() => {
    if (!tableOpen) lastSystem.current = '';
  }, [tableOpen]);

  // 3. Sistema → servidor
  useEffect(() => {
    if (status !== 'open' || !tableOpen) return;
    const { collections, testDice, limits } = systemIndexOf(system);
    const key = stableJson({ collections, testDice, limits });
    if (key === lastSystem.current) return;
    lastSystem.current = key;
    void send({ type: 'sheet.system', collections, testDice, limits });
  }, [status, tableOpen, system, send]);

  // Reconciliação ao ligar: a campanha manda na estrutura, o servidor nos valores.
  useEffect(() => {
    if (reconciled.current || status !== 'open' || !tableOpen || !doc) return;
    reconciled.current = true;
    useApp.getState().updateDoc((current) => {
      let characters = charactersOf(current);
      let changed = false;
      for (const sheet of sheets) {
        const index = characters.findIndex((c) => c.id === sheet.characterId);
        if (index < 0) {
          characters = [...characters, sheet.character as JsonObject];
          changed = true;
          continue;
        }
        const next = mergeServerValues(characters[index]!, sheet.character) as JsonObject;
        if (next !== characters[index] && stableJson(next) !== stableJson(characters[index])) {
          characters = characters.map((c, i) => (i === index ? next : c));
          changed = true;
        }
      }
      return changed ? { ...current, characters } : current;
    });
  }, [status, tableOpen, doc, sheets]);

  // 1. O que o jogador mudou → campanha + notificação
  useEffect(() => {
    if (!sheetEvent || sheetEvent.n === lastEvent.current) return;
    lastEvent.current = sheetEvent.n;
    const app = useApp.getState();
    for (const event of sheetEvent.events ?? [sheetEvent.event]) handleEvent(event, app);
  }, [sheetEvent]);

  function handleEvent(event: import('../../core/table/types').SheetEvent, app: ReturnType<typeof useApp.getState>) {
    if (event.summary && (event.kind === 'patch' || event.kind === 'created' || event.kind === 'finished')) app.toast('info', event.summary);
    if (event.kind === 'patch' && event.patches?.length) {
      app.updateDoc((current) => {
        const characters = charactersOf(current);
        const index = characters.findIndex((c) => c.id === event.characterId);
        if (index < 0) return current;
        const updated = event.patches!.reduce((c, patch) => applyPatch(c, patch), characters[index]!);
        return { ...current, characters: characters.map((c, i) => (i === index ? updated : c)) };
      });
    } else if (event.kind === 'created' && event.character) {
      app.updateDoc((current) => (charactersOf(current).some((c) => c.id === event.characterId) ? current : { ...current, characters: [...charactersOf(current), event.character as JsonObject] }));
    }
  }

  // 2. Campanha → servidor (só depois de reconciliar, para não apagar valores novos dos jogadores)
  useEffect(() => {
    if (!reconciled.current || status !== 'open' || !doc) return;
    window.clearTimeout(timer.current);
    // Valores acima dos limites do sistema (por ex. depois de baixares o limite) são postos logo dentro deles na campanha.
    const { collections, limits } = systemIndexOf(system);
    const mine = charactersOf(doc);
    const assigned = new Set(sheets.map((sh) => sh.characterId));
    const fixed = mine.map((c) => (typeof c.id === 'string' && assigned.has(c.id) ? (clampCharacter(c, collections, limits) as JsonObject) : c));
    if (fixed.some((c, i) => c !== mine[i])) {
      useApp.getState().updateDoc((current) => ({ ...current, characters: charactersOf(current).map((c) => (typeof c.id === 'string' && assigned.has(c.id) ? (clampCharacter(c, collections, limits) as JsonObject) : c)) }));
      return;
    }
    timer.current = window.setTimeout(() => {
      for (const sheet of sheets) {
        const mine = charactersOf(doc).find((c) => c.id === sheet.characterId);
        if (mine && stableJson({ ...mine, id: sheet.characterId }) !== stableJson(sheet.character)) void send({ type: 'sheet.publish', characterId: sheet.characterId, character: mine });
      }
    }, PUBLISH_DELAY_MS);
    return () => window.clearTimeout(timer.current);
  }, [doc, sheets, status, send, system]);

  return null;
}
