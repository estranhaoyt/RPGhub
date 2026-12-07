import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { boundsFor, budgetFor, pointsUsed } from '../../core/table/limits';
import { diffLines } from '../../core/table/saves';
import { describeTurnEffect } from '../../core/table/rounds';
import { MOVEMENT_DEFAULT, WEIGHT_LABEL, armorOf, limitsFor, describeEffect, effectiveMax, modifiersOf, movementOf, weightLoad } from '../../core/table/conditions';
import { abilitiesOf, findEntry, rollWithManual, testsOf, unarmedOf, weaponsOf, type RollOption } from '../../core/table/rolls';
import { rowName, systemNames } from '../../core/table/sheets';
import { readCharacterForCampaign } from '../state/importCharacter';
import { GM_OWNER } from '../../core/table/types';
import type { Sheet, SheetCollection, SheetLimits, SheetPatch, SheetSave, SheetTab, SheetEffect, SheetEntry } from '../../core/table/types';
import { useLive } from '../live/store';
import { applyPatch } from '../../core/table/sheets';
import { useApp } from '../state/app';
import { TokenConfig } from './TokenConfig';
import { Icon, type IconName } from '../shell/Icon';
import { useUi } from '../shell/ui';

type Tab = SheetTab | 'saves' | 'token';
const TAB_ICON: Record<Tab, IconName> = { resumo: 'user', atributos: 'dice', pericias: 'zap', armas: 'sword', mochila: 'backpack', ficha: 'scroll', saves: 'clock', token: 'token' };
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'resumo', label: 'Resumo' },
  { id: 'atributos', label: 'Atributos' },
  { id: 'pericias', label: 'Perícias' },
  { id: 'armas', label: 'Ataques' },
  { id: 'mochila', label: 'Mochila' },
  { id: 'ficha', label: 'Ficha' },
  { id: 'saves', label: 'Valores anteriores' },
  { id: 'token', label: 'Token' },
];

/** Ficha totalmente bloqueada pelo mestre: os controlos de edição ficam desativados (rolar dados continua a funcionar). */

const rows = (sheet: Sheet, section: string): Array<Record<string, any>> => (Array.isArray(sheet.character[section]) ? (sheet.character[section] as Array<Record<string, any>>) : []);
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Campo numérico que só envia a alteração ao sair dele ou com Enter. */
function NumberField({ value, onCommit, label, min, max, width }: { value: number; onCommit(v: number): void; label: string; min?: number; max?: number; width?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() === '' || !Number.isFinite(n)) return setText(String(value));
    const clamped = Math.min(max ?? 1e9, Math.max(min ?? -1e9, n));
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };
  return <input className="num" type="number" aria-label={label} min={min} max={max} value={text} style={width ? { width } : undefined} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
}

function ManualBonus({ gm = false }: { gm?: boolean }) {
  const bonus = useUi((s) => s.manualBonus);
  const set = useUi((s) => s.setManualBonus);
  const secret = useUi((s) => s.secretRolls);
  const setSecret = useUi((s) => s.setSecret);
  return (
    <div className="manual-bonus">
      <span>Bónus manual</span>
      <div className="stepper" role="group" aria-label="Bónus manual">
        <button type="button" aria-label="Menos bónus" onClick={() => set(bonus - 1)}>−</button>
        <span><b>{signed(bonus)}</b></span>
        <button type="button" aria-label="Mais bónus" onClick={() => set(bonus + 1)}>+</button>
      </div>
      <button type="button" className={`secret-toggle${secret ? ' on' : ''}`} aria-pressed={secret} onClick={() => setSecret(!secret)} title={gm ? 'Rolagem secreta: só tu (mestre) a vês' : 'Rolagem privada: só o mestre a vê'}>
        <Icon name="lock" size={14} /> {gm ? 'Secreto' : 'Privado'}
      </button>
    </div>
  );
}

/** Fichas da mesa. O mestre vê todas (e rola por qualquer personagem); o jogador edita a sua e vê, só de leitura, o que os outros deixam ver. */
export function CharacterPanel({ mode = 'player', characterId = null }: { mode?: 'player' | 'gm'; characterId?: string | null }) {
  const own = useLive((s) => s.sheets);
  const others = useLive((s) => s.others);
  const presence = useLive((s) => s.presence);
  const collections = useLive((s) => s.sheetSystem);
  const testDice = useLive((s) => s.sheetDice);
  const systemLimits = useLive((s) => s.sheetLimits);
  const saves = useLive((s) => s.saves);
  const send = useLive((s) => s.send);
  const manual = useUi((s) => s.manualBonus);
  const secret = useUi((s) => s.secretRolls);
  const setFocus = useUi((s) => s.setFocusCharacter);
  const [tab, setTab] = useState<Tab>('resumo');
  const [chosen, setChosen] = useState<string | null>(null);
  const updateDoc = useApp((s) => s.updateDoc);
  const gm = mode === 'gm';
  const doc = useApp((s) => s.current?.doc);
  const [importProblems, setImportProblems] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  /** O mestre importa uma ficha (.json) para a campanha sem precisar de um jogador: fica dele. */
  const importSheet = async (file: File) => {
    setImportProblems([]);
    if (!doc) return setImportProblems(['Abre a campanha primeiro.']);
    const result = await readCharacterForCampaign(doc, file);
    if ('problems' in result) return setImportProblems(result.problems);
    const character: Record<string, unknown> = { ...result.character, player: '' };
    updateDoc((d) => ({ ...d, characters: [...((d.characters as Array<Record<string, unknown>>) ?? []), character] }));
    void send({ type: 'sheet.assign', characterId: String(character.id), playerId: GM_OWNER, character });
    setChosen(String(character.id));
    setFocus(String(character.id));
  };
  const importUi = gm ? (
    <div className="sheet-import">
      <button type="button" className="btn small" onClick={() => fileInput.current?.click()}>Importar ficha (.json)</button>
      <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importSheet(f); }} />
      {importProblems.length > 0 && <div className="note error" role="alert">{importProblems.map((m, i) => <p key={i}>{m}</p>)}</div>}
    </div>
  ) : null;
  const all = gm ? own : [...own, ...others];
  useEffect(() => { if (characterId) setChosen(null); }, [characterId]);
  const names = useMemo(() => systemNames(collections), [collections]);
  const wanted = chosen ?? characterId;
  const sheet = (wanted && wanted !== '__create' ? all.find((x) => x.characterId === wanted) : undefined) ?? (wanted === '__create' ? undefined : all[0]);
  const ownerName = (s: Sheet) => (s.playerId === GM_OWNER ? 'Mestre' : presence.find((p) => p.id === s.playerId)?.name ?? 'O jogador');
  const picker = all.length > 1 || (!gm && own.length === 0 && all.length > 0) ? (
    <div className="sheet-picker" role="tablist" aria-label="Fichas">
      {!gm && own.length === 0 && <button type="button" role="tab" aria-selected={!sheet} className={!sheet ? 'on' : ''} onClick={() => setChosen('__create')}>＋ A minha</button>}
      {all.map((x) => {
        const mine = own.includes(x);
        return (
          <button key={x.characterId} type="button" role="tab" aria-selected={sheet?.characterId === x.characterId} className={sheet?.characterId === x.characterId ? 'on' : ''} title={gm ? ownerName(x) : mine ? 'A tua ficha' : `Ficha de ${ownerName(x)} (só de leitura)`} onClick={() => { setChosen(x.characterId); if (gm) setFocus(x.characterId); }}>
            {!gm && mine ? '★ ' : ''}{String(x.character.name ?? x.characterId)}
          </button>
        );
      })}
    </div>
  ) : null;

  if (!sheet) {
    if (gm) return <div className="char-empty"><h3>Sem ficha</h3><p className="muted">Importa uma ficha (.json) aqui, ou atribui um personagem a um jogador (painel «Jogadores»). Não é preciso criar um jogador.</p>{importUi}</div>;
    return <>{picker}<div className="char-empty"><h3>Ainda sem personagem</h3><p className="muted">O mestre atribui-te um personagem. Quando o tiveres, aparece aqui.</p></div></>;
  }

  const limits = limitsFor(systemLimits, sheet.character);
  const readOnly = !gm && !own.includes(sheet);
  // O mestre edita a própria campanha (o resto sincroniza sozinho); o jogador envia o pedido ao servidor.
  const edit = (patches: SheetPatch[]) =>
    readOnly
      ? undefined
      : gm
        ? updateDoc((d) => ({ ...d, characters: ((d.characters as Array<Record<string, unknown>>) ?? []).map((c) => (c.id === sheet.characterId ? patches.reduce((acc, p) => applyPatch(acc, p), c) : c)) }))
        : void send({ type: 'sheet.edit', characterId: sheet.characterId, patches });
  const character = sheet.character;
  const charName = String(character.name ?? 'Personagem');
  const roll = (option: RollOption) => void send({ type: 'dice.roll', expr: rollWithManual(option, manual), label: gm ? `${charName} · ${option.label}` : option.label, ...(option.ref ? { ref: option.ref } : {}), ...(secret ? { to: 'gm' as const } : {}) });
  const subtitle = [character.level !== undefined ? `Nível ${character.level}` : '', names.get(String(character.class ?? '')) ?? '', names.get(String(character.species ?? '')) ?? ''].filter(Boolean).join(' · ');
  const hiddenTabs: string[] = sheet.hidden ?? [];
  const isHidden = hiddenTabs.includes(tab);
  const toggleHidden = () => tab !== 'saves' && void send({ type: 'sheet.visibility', characterId: sheet.characterId, hidden: (isHidden ? hiddenTabs.filter((t) => t !== tab) : [...hiddenTabs, tab]) as SheetTab[] });
  const rollTools = tab === 'atributos' || tab === 'pericias' || tab === 'armas';

  return (
    <div className="character">
      {picker}
      {importUi}
      <header className="char-head">
        {typeof character.image === 'string' && character.image && <img className="char-portrait" src={`/maps/${character.image}`} alt="" />}
        <h3>{charName}{gm || readOnly ? <small className="muted"> · {ownerName(sheet)}</small> : null}</h3>
        {subtitle && (
          <p className="muted">
            {[character.species, character.class].map((r) => { const pic = typeof r === 'string' ? findEntry(collections, r)?.entry.image : undefined; return pic ? <img key={String(r)} className="item-thumb" src={`/maps/${pic}`} alt="" /> : null; })}
            {subtitle}
          </p>
        )}
        <span className={`chip ${readOnly ? '' : 'secret'}`}>
          <Icon name={readOnly ? 'eye' : 'lock'} size={12} /> {readOnly ? 'Só de leitura' : gm ? 'Editas tu (mestre)' : 'Só mudas vida, stamina, mochila e moedas'}
        </span>
      </header>
      <div className="char-body">
      <div className="char-tabs" role="tablist" aria-orientation="vertical">
        {TABS.filter((t) => (t.id !== 'saves' && t.id !== 'token') || gm).map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} aria-label={t.label} onClick={() => setTab(t.id)} title={hiddenTabs.includes(t.id) ? `${t.label} — ${readOnly ? 'escondida pelo jogador' : 'escondida dos outros jogadores'}` : t.label}>
            <Icon name={TAB_ICON[t.id]} size={18} />{hiddenTabs.includes(t.id) ? <Icon name="eyeOff" size={10} /> : null}
          </button>
        ))}
      </div>
      <div className="char-main">
      <h4 className="char-tab-title"><Icon name={TAB_ICON[tab]} size={15} /> {TABS.find((t) => t.id === tab)?.label}</h4>
      {!readOnly && !gm && tab !== 'saves' && tab !== 'token' && (
        <button type="button" className={`vis-toggle${isHidden ? ' off' : ''}`} aria-pressed={isHidden} onClick={toggleHidden} title="Controla o que os outros jogadores veem desta aba">
          <Icon name={isHidden ? 'eyeOff' : 'eye'} size={14} /> {isHidden ? 'Escondida dos outros jogadores' : 'Visível para os outros jogadores'}
          <small>{isHidden ? 'Mostrar' : 'Esconder'}</small>
        </button>
      )}
      {gm && isHidden && <p className="help"><Icon name="eyeOff" size={12} /> {ownerName(sheet)} escondeu esta aba dos outros jogadores. Tu vês sempre tudo.</p>}
      {readOnly && isHidden ? (
        <div className="char-hidden"><Icon name="eyeOff" size={22} /><p>{ownerName(sheet)} escondeu esta aba.</p></div>
      ) : (
        <fieldset disabled={readOnly} className="ro-fields">
          {rollTools && !readOnly && <ManualBonus gm={gm} />}
          {tab === 'resumo' && <Summary sheet={sheet} edit={edit} collections={collections} names={names} gm={gm} readOnly={readOnly} />}
          {(tab === 'atributos' || tab === 'pericias') && <TestGrid sheet={sheet} section={tab === 'atributos' ? 'attributes' : 'skills'} collections={collections} testDice={testDice} roll={roll} names={names} readOnly={readOnly} />}
          {tab === 'armas' && <Weapons sheet={sheet} collections={collections} roll={roll} />}
          {tab === 'mochila' && <Backpack sheet={sheet} edit={edit} names={names} collections={collections} gm={gm} />}
          {tab === 'ficha' && <FullSheet sheet={sheet} collections={collections} limits={limits} edit={edit} names={names} gm={gm} readOnly={readOnly} />}
          {tab === 'token' && gm && <TokenConfig characterId={sheet.characterId} />}
          {tab === 'saves' && gm && <Saves sheet={sheet} saves={saves[sheet.characterId] ?? []} names={names} />}
        </fieldset>
      )}
      </div>
      </div>
    </div>
  );
}


function Summary({ sheet, edit, collections, names, gm, readOnly }: { sheet: Sheet; edit(p: SheetPatch[]): void; collections: SheetCollection[]; names: Map<string, string>; gm: boolean; readOnly: boolean }) {
  const limits = useLive((s) => s.sheetLimits);
  const resources = rows(sheet, 'resources');
  const conditions = rows(sheet, 'conditions');
  const mods = useMemo(() => modifiersOf(sheet.character, collections, limits), [sheet.character, collections, limits]);
  const armor = armorOf(sheet.character, collections, limits);
  const traits = mods.active.filter((a) => a.source !== 'condition');
  const movement = movementOf(sheet.character, collections, limits);
  const baseMovement = limits.baseMovement ?? MOVEMENT_DEFAULT;
  const canEditConditions = gm && !readOnly;
  const availableConditions = (collections.find((c) => c.role === 'conditions')?.entries ?? []).filter((e) => !conditions.some((r) => r.ref === e.id));
  const setConditions = (next: Array<Record<string, any>>) => edit([{ path: ['conditions'], value: next }]);
  return (
    <>
      {resources.length === 0 && <p className="muted small">Sem barras de vida ou stamina nesta ficha.</p>}
      {resources.map((r, i) => {
        const rawMax = Number(r.max) || 0;
        const max = effectiveMax(String(r.name), rawMax, mods);
        const cur = Math.min(Number(r.current) || 0, max);
        const pct = max > 0 ? Math.max(0, Math.min(100, (cur / max) * 100)) : 0;
        return (
          <div className={`resource${pct <= 25 ? ' low' : ''}`} key={i}>
            <div className="resource-top">
              <strong>{String(r.name)}</strong>
              <span className="resource-nums">
                <NumberField label={`${r.name} atual`} value={cur} min={0} max={max} width="4.2rem" onCommit={(v) => edit([{ path: ['resources', i, 'current'], value: Math.min(v, max) }])} />
                <span>/ {max}{max !== rawMax && <small className="resource-base" title="Máximo sem as condições"> (base {rawMax})</small>}</span>
              </span>
            </div>
            <div className="bar" role="progressbar" aria-label={String(r.name)} aria-valuenow={cur} aria-valuemax={max}><span style={{ width: `${pct}%` }} /></div>
            <div className="resource-btns">
              {[-5, -1, 1, 5].map((d) => (
                <button key={d} type="button" className="btn small" onClick={() => edit([{ path: ['resources', i, 'current'], value: Math.max(0, Math.min(max, cur + d)) }])}>{signed(d)}</button>
              ))}
            </div>
          </div>
        );
      })}
      <div className="stat-line">
        <strong>Armadura</strong>
        <span>{armor} <small className="resource-base">{armor > 0 ? `trava ${armor} ${armor === 1 ? 'ponto' : 'pontos'} de cada golpe (máx. 20)` : 'sem armadura equipada'}</small></span>
      </div>
      <div className="stat-line">
        <strong>Movimento</strong>
        <span>{movement} {movement === 1 ? 'casa' : 'casas'} por turno{baseMovement !== undefined && baseMovement !== movement ? <small className="resource-base"> (base {baseMovement})</small> : null}</span>
      </div>
      {traits.length > 0 && (
        <section className="sheet-conditions" aria-label="Características">
          <h3>Características</h3>
          <ul className="condition-list">
            {traits.map((t) => (
              <li key={`${t.source}-${t.ref}`} className="condition">
                <div className="condition-head">{(() => { const pic = findEntry(collections, t.ref)?.entry.image; return pic ? <img className="item-thumb" src={`/maps/${pic}`} alt="" /> : null; })()}<strong>{t.name}</strong><span className="count">{t.source === 'species' ? 'ESPÉCIE' : t.source === 'weight' ? 'PESO' : 'CARREIRA'}</span></div>
                <TraitCard entry={t.source === 'weight' ? { id: 'weight', name: t.name, effects: t.effects } : (findEntry(collections, t.ref)?.entry ?? { id: t.ref, name: t.name })} names={names} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="sheet-conditions" aria-label="Condições">
        <h3>Condições</h3>
        {conditions.length === 0 && <p className="muted small">Sem condições ativas.</p>}
        <ul className="condition-list">
          {conditions.map((row, i) => {
            const ref = String(row.ref ?? '');
            const entry = findEntry(collections, ref)?.entry;
            const name = entry?.name ?? (typeof row.name === 'string' ? row.name : names.get(ref) ?? ref);
            const stacks = Math.max(1, Math.floor(Number(row.value) || 0));
            return (
              <li key={`${ref}-${i}`} className="condition">
                <div className="condition-head">
                  <strong>{name}</strong>
                  {stacks > 1 && <span className="count">×{stacks}</span>}
                  {canEditConditions && <button type="button" className="icon-btn" aria-label={`Remover ${name}`} onClick={() => setConditions(conditions.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>}
                </div>
                {entry?.summary && <p className="condition-text">{entry.summary}</p>}
                {entry?.turnEffects?.length ? <p className="condition-effects">{entry.turnEffects.map(describeTurnEffect).join(' · ')}{entry.duration ? ` · dura ${typeof row.left === 'number' ? row.left : entry.duration} ${(typeof row.left === 'number' ? row.left : entry.duration) === 1 ? 'ronda' : 'rondas'}` : ''}</p> : entry?.duration ? <p className="condition-effects">Dura {typeof row.left === 'number' ? row.left : entry.duration} rondas</p> : null}
                {entry?.effects?.length ? <p className="condition-effects">{entry.effects.map((e) => describeEffect(e, names)).join(' · ')}</p> : null}
              </li>
            );
          })}
        </ul>
        {canEditConditions && availableConditions.length > 0 && (
          <select className="condition-add" aria-label="Aplicar condição" value="" onChange={(e) => e.target.value && setConditions([...conditions, { ref: e.target.value, value: 1 }])}>
            <option value="">Aplicar condição…</option>
            {availableConditions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
      </section>
    </>
  );
}
function TestGrid({ sheet, section, collections, testDice, roll, names, readOnly }: { sheet: Sheet; section: 'attributes' | 'skills'; collections: SheetCollection[]; testDice: string; roll(o: RollOption): void; names: Map<string, string>; readOnly: boolean }) {
  const limits = useLive((s) => s.sheetLimits);
  const list = useMemo(() => testsOf(sheet, collections, testDice, limits).filter((t) => t.section === section), [sheet, collections, testDice, section, limits]);
  const data = rows(sheet, section);
  const title = section === 'attributes' ? 'Atributos' : 'Perícias';
  if (readOnly) {
    return (
      <section className="dock-section">
        <h3>{title}</h3>
        {data.length === 0 && <p className="muted small">Nada aqui.</p>}
        <ul className="pack-list">
          {data.map((r, i) => (<li key={i}><span className="pack-name">{rowName(r, names, i)}</span><b>{Number(r.value) || 0}</b></li>))}
        </ul>
      </section>
    );
  }
  return (
    <section className="dock-section">
      <h3>{title}</h3>
      {list.length === 0 && <p className="muted small">Esta ficha ainda não tem {title.toLowerCase()}. Acrescenta-os no separador «Ficha».</p>}
      <div className="roll-grid">
        {list.map((t, i) => (
          <button key={`${t.label}-${i}`} type="button" className="roll-btn" title={`${t.expr} — ${t.breakdown}`} onClick={() => roll(t)}>
            <span className="roll-name">{t.label}</span>
            <span className="roll-mod">{t.expr.replace(/^.*?d\d+/, '') || '±0'}</span>
            {t.breakdown && t.breakdown !== 'sem bónus' && <small className="roll-parts">{t.breakdown}</small>}
          </button>
        ))}
      </div>
    </section>
  );
}

function Backpack({ sheet, edit, names, collections, gm }: { sheet: Sheet; edit(p: SheetPatch[]): void; names: Map<string, string>; collections: SheetCollection[]; gm: boolean }) {
  const limits = limitsFor(useLive((s) => s.sheetLimits), sheet.character);
  const items = rows(sheet, 'inventory');
  const currency = rows(sheet, 'currency');
  const load = weightLoad(sheet.character, collections, limits);
  const unit = (row: Record<string, unknown>) => Number(row.weight ?? findEntry(collections, String(row.itemRef ?? ''))?.entry.weight) || 0;
  const bandFx = load ? limits.weightEffects?.[load.band] ?? [] : [];
  return (
    <>
      {gm && (
        <section className="dock-section">
          <LimitStepper label="Peso ideal" value={limits.weightIdeal} from={load?.weight ?? 0} onSet={(v) => edit([{ path: ['weightIdeal'], value: v }])} />
          <LimitStepper label="Peso máximo (sobrepeso acima)" value={limits.weightMax} from={load?.weight ?? 0} onSet={(v) => edit([{ path: ['weightMax'], value: v }])} />
        </section>
      )}
      {load && (
        <section className={`dock-section weight-box band-${load.band}`}>
          <div className="weight-head">
            <b className="weight-chip">{WEIGHT_LABEL[load.band]}</b>
            <span>{load.weight} {load.max !== undefined ? `/ ${load.max}` : ''}{load.ideal !== undefined ? ` (ideal ${load.ideal})` : ''}</span>
          </div>
          {bandFx.length > 0 && <ul className="weight-fx">{bandFx.map((e, i) => <li key={i} className={isNegative(e) ? 'bad' : 'good'}>{describeEffect(e, names)}</li>)}</ul>}
        </section>
      )}
      <section className="dock-section">
        {items.length === 0 && <p className="muted small">A mochila está vazia.</p>}
        <ul className="pack-list">
          {items.map((it, i) => (
            <li key={i}>
              {(() => { const pic = typeof it.image === 'string' && it.image ? it.image : findEntry(collections, String(it.itemRef ?? ''))?.entry.image; return pic ? <img className="item-thumb" src={`/maps/${pic}`} alt="" /> : null; })()}
              <span className="pack-name">{rowName(it, names, i)}{it.notes ? <small>{String(it.notes)}</small> : null}{unit(it) > 0 && <small className="pack-weight">Peso {unit(it)} × {Number(it.quantity) || 0}</small>}</span>
              <NumberField label={`Quantidade de ${rowName(it, names, i)}`} value={Number(it.quantity) || 0} min={0} width="4.2rem" onCommit={(v) => edit([{ path: ['inventory', i, 'quantity'], value: v }])} />
              <button type="button" className="icon-btn" aria-label={`Tirar ${rowName(it, names, i)} da mochila`} title="Tirar da mochila" onClick={() => window.confirm(`Tirar «${rowName(it, names, i)}» da mochila?`) && edit([{ path: ['inventory'], value: items.filter((_, k) => k !== i) }])}><Icon name="x" size={14} /></button>
              <label className="pack-equip"><input type="checkbox" checked={it.equipped === true} onChange={(e) => edit([{ path: ['inventory', i, 'equipped'], value: e.target.checked }])} /> <span>Equipado</span></label>
            </li>
          ))}
        </ul>
        <AddItem collections={collections} onAdd={(row) => edit([{ path: ['inventory'], value: [...items, { id: `inv_${Date.now().toString(36)}`, quantity: 1, equipped: false, ...row }] }])} />
      </section>
      {currency.length > 0 && (
        <section className="dock-section">
          <h3>Moedas</h3>
          <ul className="pack-list">
            {currency.map((c, i) => (
              <li key={i}>
                <span className="pack-name">{rowName(c, names, i)}</span>
                <NumberField label={rowName(c, names, i)} value={Number(c.value) || 0} width="6rem" onCommit={(v) => edit([{ path: ['currency', i, 'value'], value: v }])} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Limite de um personagem com −1 / +1: só o mestre o vê. Vazio = usa o do sistema (ou sem limite). */
function LimitStepper({ label, value, onSet, min = 0, from }: { label: string; value: number | undefined; onSet(v: number): void; min?: number; from?: number }) {
  return (
    <div className="limit-step">
      <span>{label}: <b>{value === undefined ? 'sem limite' : value}</b></span>
      <span className="limit-btns">
        <button type="button" className="btn small" aria-label={`Menos 1: ${label}`} disabled={value !== undefined && value <= min} onClick={() => onSet(Math.max(min, (value ?? from ?? min) - 1))}>−1</button>
        <button type="button" className="btn small" aria-label={`Mais 1: ${label}`} onClick={() => onSet((value ?? from ?? min) + 1)}>+1</button>
      </span>
    </div>
  );
}

/** Acrescentar à mochila: um item do sistema ou um nome livre. */
function AddItem({ collections, onAdd }: { collections: SheetCollection[]; onAdd(row: { itemRef?: string; name?: string }): void }) {
  const [value, setValue] = useState('');
  const [free, setFree] = useState('');
  const options = collections.filter((c) => c.role === 'items').flatMap((c) => c.entries);
  return (
    <div className="add-item">
      <div className="inline-form">
        <select aria-label="Acrescentar item do sistema" value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">Acrescentar item…</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <button type="button" className="btn" disabled={!value} onClick={() => { onAdd({ itemRef: value }); setValue(''); }}>Adicionar</button>
      </div>
      <div className="inline-form">
        <input aria-label="Nome de um item livre" placeholder="Ou um item com nome livre…" value={free} maxLength={60} onChange={(e) => setFree(e.target.value)} />
        <button type="button" className="btn" disabled={!free.trim()} onClick={() => { onAdd({ name: free.trim() }); setFree(''); }}>Adicionar</button>
      </div>
    </div>
  );
}

function Weapons({ sheet, collections, roll }: { sheet: Sheet; collections: SheetCollection[]; roll(o: RollOption): void }) {
  const limits = useLive((s) => s.sheetLimits);
  const abilities = useMemo(() => abilitiesOf(sheet, collections, limits), [sheet, collections, limits]);
  const weapons = useMemo(() => weaponsOf(sheet, collections, limits), [sheet, collections, limits]);
  const hands = unarmedOf(sheet, collections, limits);
  const manual = useUi((s) => s.manualBonus);
  return (
    <>
      <h3 className="subhead">Armas e itens de ataque</h3>
      {hands && (
        <div className="ability hands">
          <strong>Mãos</strong>
          <div className="weapon-uses"><button type="button" className="use-btn" title={hands.breakdown} onClick={() => roll(hands)}><span>Ataque desarmado</span><b>{rollWithManual(hands, manual)}</b></button></div>
        </div>
      )}
      {weapons.length === 0 && !hands && <p className="muted small">Não tens armas na mochila.</p>}
      <ul className="ability-list">
        {weapons.map((w) => (
          <li key={w.rowIndex} className="ability">
            <strong>{w.itemName}{w.equipped ? ' (equipado)' : ''}</strong>
            <div className="weapon-uses">
              {w.uses.map((u) => (
                <button key={u.use} type="button" className="use-btn" title={u.breakdown} onClick={() => roll(u)}>
                  <span>{u.use}</span>
                  <b>{rollWithManual(u, manual)}</b>
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <h3 className="subhead">Habilidades</h3>
      {abilities.length === 0 && <p className="muted small">Ainda não tens habilidades.</p>}
      <ul className="ability-list">
        {abilities.map((ab) => (
          <li key={`${ab.name}-${ab.rowIndex}`} className="ability">
            <strong>{ab.image && <img className="item-thumb" src={`/maps/${ab.image}`} alt="" />}{ab.name}</strong>
            {ab.summary && <p>{ab.summary}</p>}
            {ab.note && <p className="muted small">{ab.note}</p>}
            {ab.uses.length > 0 && (
              <div className="weapon-uses">
                {ab.uses.map((u) => (
                  <button key={u.use} type="button" className="use-btn" title={u.breakdown} onClick={() => roll(u)}>
                    <span>{u.use}</span>
                    <b>{rollWithManual(u, manual)}</b>
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

const ADD: Array<{ section: string; label: string; role: string; refKey: 'ref' | 'itemRef' }> = [
  { section: 'attributes', label: 'Atributo', role: 'attributes', refKey: 'ref' },
  { section: 'skills', label: 'Perícia', role: 'skills', refKey: 'ref' },
  { section: 'abilities', label: 'Habilidade', role: 'talents', refKey: 'ref' },
  { section: 'conditions', label: 'Condição', role: 'conditions', refKey: 'ref' },
  { section: 'inventory', label: 'Item', role: 'items', refKey: 'itemRef' },
  { section: 'currency', label: 'Moeda', role: 'currencies', refKey: 'ref' },
];

function FullSheet({ sheet, collections, limits, edit, names, gm, readOnly }: { sheet: Sheet; collections: SheetCollection[]; limits: SheetLimits; edit(p: SheetPatch[]): void; names: Map<string, string>; gm: boolean; readOnly?: boolean }) {
  const draft = !readOnly && gm;
  const playerEdits = (section: string) => !readOnly && (gm || section === 'resources' || section === 'inventory' || section === 'currency');
  const c = sheet.character;
  const choices = (role: string) => collections.filter((x) => x.role === role).flatMap((x) => x.entries);
  const remove = (section: string, i: number) => edit([{ path: [section], value: rows(sheet, section).filter((_, k) => k !== i) }]);
  const valueKey: Record<string, string> = { attributes: 'value', skills: 'value', conditions: 'value', currency: 'value', inventory: 'quantity' };
  return (
    <>
      {draft && (
        <section className="dock-section">
          <h3>Identidade</h3>
          <div className="field"><label>Nome<input defaultValue={String(c.name ?? '')} maxLength={60} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && edit([{ path: ['name'], value: e.target.value }])} /></label></div>
          <div className="row-actions">
            <label className="field">Nível<NumberField label="Nível" value={Number(c.level) || 1} min={0} max={1000} onCommit={(v) => edit([{ path: ['level'], value: v }])} /></label>
            {(['class', 'species'] as const).map((key) => (
              <label className="field" key={key}>{key === 'class' ? 'Classe' : 'Espécie'}
                <select value={String(c[key] ?? '')} onChange={(e) => edit([{ path: [key], value: e.target.value }])}>
                  <option value="">—</option>
                  {choices(key === 'class' ? 'classes' : 'species').map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </label>
            ))}
          </div>
          {(['species', 'class'] as const).map((key) => (c[key] ? <TraitCard key={key} entry={findEntry(collections, String(c[key]))?.entry} names={names} /> : null))}
        </section>
      )}
      {[...ADD.map((a) => a.section), 'resources'].map((section) => {
        const list = rows(sheet, section);
        const add = ADD.find((a) => a.section === section);
        if (list.length === 0 && !draft) return null;
        const editable = playerEdits(section);
        const label = section === 'resources' ? 'Recursos' : add!.label + 's';
        // Atributos, perícias, habilidades, condições e moedas não se repetem na ficha: o que já lá está sai das opções.
        const taken = new Set(list.map((r) => String(r[add?.refKey ?? 'ref'] ?? '')));
        const all = add ? choices(add.role) : [];
        const options = section === 'inventory' ? all : all.filter((o) => !taken.has(o.id));
        const budget = budgetFor(section, limits);
        const used = pointsUsed(list);
        const abilityFull = section === 'abilities' && limits.abilityMax !== undefined && list.length >= limits.abilityMax;
        return (
          <section className="dock-section" key={section}>
            <h3>{label}</h3>
            {budget !== undefined && <p className={`points${used > budget ? ' over' : ''}`}>Pontos: {used} de {budget} ({used > budget ? `${used - budget} a mais` : `restam ${budget - used}`})</p>}
            {section === 'abilities' && limits.abilityMax !== undefined && <p className="points">Habilidades: {list.length} de {limits.abilityMax}</p>}
            {gm && (section === 'attributes' || section === 'skills') && <LimitStepper label={section === 'attributes' ? 'Pontos de atributos' : 'Pontos de perícias'} value={section === 'attributes' ? limits.attributePoints : limits.skillPoints} onSet={(v) => edit([{ path: [section === 'attributes' ? 'attributePoints' : 'skillPoints'], value: v }])} />}
            {gm && section === 'abilities' && <LimitStepper label="Máximo de habilidades" value={limits.abilityMax} onSet={(v) => edit([{ path: ['abilityMax'], value: v }])} />}
            <ul className="pack-list">
              {list.map((row, i) => {
                const bounds = boundsFor(section, row, collections, limits);
                const room = budget !== undefined && !gm ? Math.max(0, budget - used) + (Number(row.value) || 0) : undefined;
                const ceiling = bounds.max !== undefined && room !== undefined ? Math.min(bounds.max, room) : bounds.max ?? room;
                return (
                <li key={i}>
                  <span className="pack-name">{rowName(row, names, i)}{section === 'abilities' && (() => { const en = findEntry(collections, String(row.ref ?? row.abilityRef ?? ''))?.entry; return en?.summary ? <small>{en.summary}</small> : null; })()}</span>
                  {section === 'resources' ? (
                    <span className="resource-nums">
                      <NumberField label={`${row.name} atual`} value={Number(row.current) || 0} min={0} width="4rem" onCommit={(v) => edit([{ path: ['resources', i, 'current'], value: v }])} />
                      {gm ? <>/ <NumberField label={`${row.name} máximo`} value={Number(row.max) || 0} min={0} width="4rem" onCommit={(v) => edit([{ path: ['resources', i, 'max'], value: v }])} /></> : <span>/ {Number(row.max) || 0}</span>}
                    </span>
                  ) : section === 'abilities' ? null : !editable ? (
                    <b className="static-value">{Number(row[valueKey[section]!]) || 0}</b>
                  ) : (
                    <NumberField label={`${rowName(row, names, i)}`} value={Number(row[valueKey[section]!]) || 0} width="4.5rem" {...(ceiling !== undefined ? { max: ceiling } : {})} {...(bounds.min !== undefined ? { min: bounds.min } : {})} onCommit={(v) => edit([{ path: [section, i, valueKey[section]!], value: v }])} />
                  )}
                  {draft && <button type="button" className="icon-btn" aria-label={`Remover ${rowName(row, names, i)}`} onClick={() => remove(section, i)}><Icon name="x" size={14} /></button>}
                </li>
                );
              })}
            </ul>
            {draft && section !== 'resources' && add && !abilityFull && <AddRow options={options} total={all.length} label={add.label} preview={(id) => <TraitCard entry={findEntry(collections, id)?.entry} names={names} />} onAdd={(entry) => edit([{ path: [section], value: [...list, section === 'inventory' ? { id: `inv_${Date.now().toString(36)}`, itemRef: entry, quantity: 1, equipped: false } : { [add.refKey]: entry, value: 0 }] }])} />}
            {draft && abilityFull && <p className="muted small">Chegaste ao máximo de habilidades do sistema.</p>}
            {draft && section === 'resources' && <AddResource onAdd={(name, max) => edit([{ path: ['resources'], value: [...list, { name, current: max, max }] }])} />}
          </section>
        );
      })}
      {gm && (
        <section className="dock-section">
          <h3>Movimento e armadura</h3>
          <LimitStepper label="Movimento atual (casas)" value={movementOf(c, collections, limits)} min={1} onSet={(v) => edit([{ path: ['movementAdjust'], value: (Number(c.movementAdjust) || 0) + v - movementOf(c, collections, limits) }])} />
          <LimitStepper label="Armadura atual" value={armorOf(c, collections, limits)} onSet={(v) => edit([{ path: ['armorAdjust'], value: (Number(c.armorAdjust) || 0) + v - armorOf(c, collections, limits) }])} />
          <p className="muted small">Armadura só existe com peças equipadas. O ajuste soma-se ao que a espécie, a carreira e os itens dão.</p>
        </section>
      )}
      {!gm && !readOnly && <p className="help">Os valores, os limites e as características só o mestre os altera. Tu mudas a vida, a stamina, a mochila e as moedas.</p>}
    </>
  );
}

const isNegative = (e: SheetEffect) => (e.mode === 'mul' ? e.value < 1 : e.value < 0);

/** Descrição de uma espécie, classe ou habilidade e o que ela muda (positivo a verde, negativo a vermelho). */
function TraitCard({ entry, names }: { entry: SheetEntry | undefined; names: Map<string, string> }) {
  if (!entry) return null;
  const good = (entry.effects ?? []).filter((e) => !isNegative(e));
  const bad = (entry.effects ?? []).filter(isNegative);
  if (!entry.summary && good.length === 0 && bad.length === 0) return null;
  return (
    <div className="trait-card">
      {entry.summary && <p className="trait-text">{entry.summary}</p>}
      {good.length > 0 && <p className="trait-line good"><span>Positivo</span> {good.map((e) => describeEffect(e, names)).join(' · ')}</p>}
      {bad.length > 0 && <p className="trait-line bad"><span>Negativo</span> {bad.map((e) => describeEffect(e, names)).join(' · ')}</p>}
    </div>
  );
}

function AddRow({ options, total, label, onAdd, preview }: { options: Array<{ id: string; name: string }>; total: number; label: string; onAdd(id: string): void; preview?(id: string): ReactNode }) {
  const [value, setValue] = useState('');
  if (options.length === 0 && total > 0) return <p className="muted small">Já tens na ficha todos os {label.toLowerCase()}s do sistema.</p>;
  if (options.length === 0) return <p className="muted small">O sistema ainda não tem {label.toLowerCase()}s para escolher.</p>;
  return (
    <div className="inline-form">
      <select aria-label={`Escolher ${label.toLowerCase()}`} value={value} onChange={(e) => setValue(e.target.value)}>
        <option value="">Escolher {label.toLowerCase()}…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <button type="button" className="btn" disabled={!value} onClick={() => { onAdd(value); setValue(''); }}>Adicionar</button>
      {value && preview?.(value)}
    </div>
  );
}

function AddResource({ onAdd }: { onAdd(name: string, max: number): void }) {
  const [name, setName] = useState('');
  const [max, setMax] = useState(10);
  return (
    <div className="inline-form">
      <input aria-label="Nome do recurso" placeholder="Vida, Stamina, Mana…" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <input aria-label="Máximo" type="number" min={1} style={{ width: '5rem', flex: 'none' }} value={max} onChange={(e) => setMax(Number(e.target.value))} />
      <button type="button" className="btn" disabled={!name.trim() || !(max > 0)} onClick={() => { onAdd(name.trim(), max); setName(''); }}>Adicionar</button>
    </div>
  );
}

/** Valores anteriores da ficha (só o mestre): guardar agora, ver o que mudaria e restaurar. */
function Saves({ sheet, saves, names }: { sheet: Sheet; saves: SheetSave[]; names: Map<string, string> }) {
  const send = useLive((s) => s.send);
  const updateDoc = useApp((s) => s.updateDoc);
  const [label, setLabel] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const when = (iso: string) => new Date(iso).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  const save = () => {
    void send({ type: 'sheet.save', characterId: sheet.characterId, character: sheet.character, ...(label.trim() ? { label: label.trim() } : {}) });
    setLabel('');
  };
  const restore = (s: SheetSave) => {
    if (!window.confirm(`Restaurar «${s.label}» (${when(s.at)})? Os valores atuais ficam guardados antes de voltar atrás.`)) return;
    void send({ type: 'sheet.save', characterId: sheet.characterId, character: sheet.character, label: `Antes de restaurar «${s.label}»` });
    // A campanha manda: ao mudar a ficha aqui, a sincronização publica-a no servidor e o jogador vê os valores restaurados.
    updateDoc((d) => ({ ...d, characters: ((d.characters as Array<Record<string, unknown>>) ?? []).map((c) => (c.id === sheet.characterId ? { ...s.character, id: sheet.characterId } : c)) }));
  };

  return (
    <section className="dock-section">
      <h3>Valores anteriores</h3>
      <p className="help">O programa guarda os valores ao concluir a criação, ao mudar o bloqueio, ao passar o personagem para outro jogador e antes das alterações do jogador (no máximo uma vez a cada 30 minutos). Guarda também quando quiseres. Ficam os 20 mais recentes.</p>
      <div className="inline-form">
        <input aria-label="Nome do ponto de restauro" placeholder="Nome (opcional), por ex. «Antes do chefe»" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <button type="button" className="btn primary" onClick={save}>Guardar valores agora</button>
      </div>
      {saves.length === 0 && <p className="muted small">Ainda não há valores guardados desta ficha.</p>}
      <ul className="pack-list saves">
        {[...saves].reverse().map((s) => {
          const lines = open === s.id ? diffLines(sheet.character, s.character, names) : [];
          return (
            <li key={s.id}>
              <span className="pack-name">{s.label}<small>{when(s.at)} · {s.kind === 'manual' ? 'guardado pelo mestre' : 'automático (apaga-se aos 30 min)'}</small></span>
              <button type="button" className="btn small" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>O que muda</button>
              <button type="button" className="btn small primary" onClick={() => restore(s)}>Restaurar</button>
              <button type="button" className="icon-btn" aria-label={`Apagar ${s.label}`} onClick={() => void send({ type: 'sheet.save.delete', characterId: sheet.characterId, saveId: s.id })}><Icon name="x" size={14} /></button>
              {open === s.id && (
                <div className="save-diff">
                  {lines.length === 0 ? <p className="muted small">Igual aos valores atuais.</p> : <ul>{lines.slice(0, 12).map((l, i) => <li key={i}>{l}</li>)}{lines.length > 12 && <li>e mais {lines.length - 12}…</li>}</ul>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
