import { useEffect, useMemo, useRef, useState } from 'react';
import { cleanTables, coverageWarnings, type ChanceTable } from '../../core/table/chance';
import { isObject } from '../../core/lib/path';
import { stableJson } from '../../core/table/sheetSync';
import { useLive } from '../live/store';
import { Icon } from '../shell/Icon';
import { useApp } from '../state/app';

const overrideKey = (campaignId: string) => `rpg-gestor.chanceOn.${campaignId}`;
function readOverrides(campaignId: string): Record<string, boolean> {
  try {
    const raw = JSON.parse(localStorage.getItem(overrideKey(campaignId)) ?? '{}') as unknown;
    return isObject(raw) ? Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === 'boolean')) as Record<string, boolean> : {};
  } catch { return {}; }
}

/** As tabelas de acaso vivem no sistema; ligar/desligar o disparo numa campanha é uma escolha do mestre, guardada neste computador. */
function useChanceTables(campaignId: string): { tables: ChanceTable[]; raw: unknown[]; setOn(id: string, on: boolean): void } {
  const system = useApp((s) => s.system);
  const raw = useMemo<unknown[]>(() => (isObject(system) && Array.isArray(system.chanceTables) ? system.chanceTables : []), [system]);
  const [overrides, setOverrides] = useState(() => readOverrides(campaignId));
  useEffect(() => setOverrides(readOverrides(campaignId)), [campaignId]);
  const tables = useMemo(() => cleanTables(raw).map((t) => (t.id in overrides ? { ...t, active: overrides[t.id]! } : t)), [raw, overrides]);
  const setOn = (id: string, on: boolean) => {
    const next = { ...overrides, [id]: on };
    setOverrides(next);
    try { localStorage.setItem(overrideKey(campaignId), JSON.stringify(next)); } catch { /* sem armazenamento */ }
  };
  return { tables, raw, setOn };
}

/** Só no ecrã do mestre: publica as tabelas de acaso do sistema para o servidor poder dispará-las. Não desenha nada. */
export function ChanceSync({ campaignId }: { campaignId: string }) {
  const status = useLive((s) => s.status);
  const tableOpen = useLive((s) => s.tableOpen);
  const send = useLive((s) => s.send);
  const { tables } = useChanceTables(campaignId);
  const last = useRef('');
  useEffect(() => {
    if (status !== 'open' || !tableOpen) { last.current = ''; return; }
    // `off` fica à parte de `active` para o servidor receber o estado já decidido.
    const payload = tables.map((t) => ({ ...t, off: !t.active }));
    const key = stableJson(payload);
    if (key === last.current) return;
    last.current = key;
    void send({ type: 'chance.sync', tables: payload });
  }, [status, tableOpen, tables, send]);
  return null;
}

const where = (t: ChanceTable): string => {
  if (t.onRefs?.length) return ` ao rolar ${t.onRefs.length === 1 ? 'uma coisa escolhida' : `${t.onRefs.length} coisas escolhidas`}`;
  if (t.onLabel) return ` em rolagens «${t.onLabel}»`;
  return ' em qualquer rolagem';
};
const triggerText = (t: ChanceTable): string => {
  if (t.trigger === 'chance') return `dispara com ${t.chance ?? 0}% de chance${where(t)}`;
  if (t.trigger === 'natural') return `dispara com ${t.sides === 20 || !t.sides ? 'd20' : `d${t.sides}`} natural ${(t.values ?? []).join(', ') || '—'}${where(t)}`;
  return 'só rola à mão';
};

/** Painel do mestre: as tabelas de acaso do sistema, para rolar à mão ou ligar/desligar os disparos nesta campanha. */
export function ChancePanel({ campaignId }: { campaignId: string }) {
  const send = useLive((s) => s.send);
  const synced = useLive((s) => s.status === 'open');
  const editSystem = useApp((s) => s.editSystem);
  const hasSystem = useApp((s) => !!s.system);
  const { tables, setOn } = useChanceTables(campaignId);

  return (
    <div className="chance-panel">
      <p className="help">Intervalos de valores com resultados (como a Wild Magic), definidos no sistema. Podem disparar sozinhos quando alguém rola uma magia, perícia ou item que escolheste, ou rolas tu aqui. O resultado aparece na conversa.</p>
      {tables.length === 0 && <p className="muted small">Este sistema ainda não tem tabelas. Cria a primeira em «Regras › Editar as regras… › Tabelas de acaso».</p>}
      <ul className="chance-list">
        {tables.map((t) => {
          const warnings = coverageWarnings(t);
          return (
            <li key={t.id} className={`chance-item${t.active ? '' : ' off'}`}>
              <div className="chance-head">
                <strong>{t.name}</strong>
                <span className="chance-dice">{t.dice}</span>
                {t.secret && <span className="chip secret"><Icon name="lock" size={11} /> só tu</span>}
              </div>
              <p className="chance-trigger">{triggerText(t)}</p>
              {warnings.length > 0 && <ul className="chance-warn">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
              <div className="row-actions">
                <button type="button" className="btn small primary" disabled={!synced || t.entries.length === 0} onClick={() => void send({ type: 'chance.roll', tableId: t.id })}>
                  <Icon name="dice" size={14} /> Rolar
                </button>
                {t.trigger !== 'none' && (
                  <label className="check chance-toggle">
                    <input type="checkbox" checked={t.active} onChange={(e) => setOn(t.id, e.target.checked)} />
                    <span>Disparo ligado</span>
                  </label>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="row-actions">
        <button type="button" className="btn" disabled={!hasSystem} onClick={() => void editSystem()}><Icon name="book" size={16} /> Editar tabelas no sistema</button>
      </div>
    </div>
  );
}
