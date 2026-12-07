import { useEffect, useMemo, useRef, useState } from 'react';
import { CHARACTER_FILE_ID, addCharacterToCampaign, checkCharacterAgainstSystem, checkCharacterFile, parseCharacterFile, slugId, systemIds, type CharacterFile } from '../../core/characterfile';
import { describeEffect } from '../../core/table/conditions';
import { cleanLimits } from '../../core/table/limits';
import type { SheetEffect } from '../../core/table/types';
import { Icon } from '../shell/Icon';
import { api, charApi } from '../api/client';

type Json = Record<string, any>;
interface Entry { id: string; name: string; summary?: string; max?: number; min?: number; effects?: SheetEffect[]; weight?: number; armor?: number }
interface Sys { filename: string; id: string; name: string; doc: Json }

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const entriesOf = (sys: Sys, role: string): Entry[] =>
  Object.values(isObj(sys.doc.collections) ? sys.doc.collections : {}).filter((c: any) => isObj(c) && (c.role ?? '') === role).flatMap((c: any) => (Array.isArray(c.entries) ? c.entries : []).filter((e: any) => isObj(e) && e.id && e.name) as Entry[]);
const isNeg = (e: SheetEffect) => (e.mode === 'mul' ? e.value < 1 : e.value < 0);
const download = (name: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

async function loadSystems(): Promise<Sys[]> {
  const ws = await api.workspace();
  const out: Sys[] = [];
  for (const s of ws.systems) {
    if (s.status === 'invalid-json') continue;
    try {
      const doc = JSON.parse((await api.read('system', s.filename)).text);
      if (isObj(doc) && typeof doc.id === 'string') out.push({ filename: s.filename, id: doc.id, name: String(doc.meta?.name ?? s.filename), doc });
    } catch { /* ignora sistemas ilegíveis */ }
  }
  return out;
}

function blank(sys: Sys, name: string): Json {
  const limits = cleanLimits(sys.doc.ruleset);
  void limits;
  return {
    id: `pc_${Date.now().toString(36)}`, name, level: 1, species: '', class: '',
    attributes: entriesOf(sys, 'attributes').map((e) => ({ ref: e.id, value: e.min ?? 0 })),
    skills: entriesOf(sys, 'skills').map((e) => ({ ref: e.id, value: e.min ?? 0 })),
    abilities: [], inventory: [], conditions: [],
    currency: entriesOf(sys, 'currencies').map((e) => ({ ref: e.id, value: 0 })),
    resources: [{ name: 'Vida', current: 10, max: 10 }, { name: 'Stamina', current: 10, max: 10 }],
    notes: '',
  };
}

function Traits({ entry, names }: { entry: Entry | undefined; names: Map<string, string> }) {
  if (!entry) return null;
  const fx = entry.effects ?? [];
  const good = fx.filter((e) => !isNeg(e));
  const bad = fx.filter(isNeg);
  if (!entry.summary && !fx.length) return null;
  return (
    <div className="trait-card">
      {entry.summary && <p className="trait-text">{entry.summary}</p>}
      {good.length > 0 && <p className="trait-line good"><span>Positivo</span> {good.map((e) => describeEffect(e, names)).join(' · ')}</p>}
      {bad.length > 0 && <p className="trait-line bad"><span>Negativo</span> {bad.map((e) => describeEffect(e, names)).join(' · ')}</p>}
    </div>
  );
}

export function CharacterMaker({ onExit }: { onExit(): void }) {
  const [systems, setSystems] = useState<Sys[] | null>(null);
  const [files, setFiles] = useState<CharacterFile[] | null>(null);
  const [error, setError] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ file: CharacterFile; isNew: boolean } | null>(null);
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState<CharacterFile | null>(null);
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    try {
      const [s, f] = await Promise.all([loadSystems(), charApi.list()]);
      setSystems(s);
      setFiles(f.characters);
    } catch (e) { setError([(e as Error).message]); }
  };
  useEffect(() => { void refresh(); }, []);
  const sysOf = (id: string) => systems?.find((s) => s.id === id);

  const importJson = async (file: File) => {
    setError([]);
    try {
      const parsed = parseCharacterFile(JSON.parse(await file.text()));
      if ('error' in parsed) return setError([`Isto não é uma ficha válida: ${parsed.error}`]);
      const sys = sysOf(parsed.file.systemRef.id);
      if (!sys) return setError([`O sistema desta ficha («${parsed.file.systemRef.name ?? parsed.file.systemRef.id}») não existe neste espaço. Importa primeiro o sistema.`]);
      const problems = checkCharacterFile(parsed.file, sys.doc, sys.id);
      if (problems.length) return setError(problems);
      const id = `${slugId(String(parsed.file.character.name))}-${Date.now().toString(36)}`.slice(0, 64);
      await charApi.put({ ...parsed.file, id });
      await refresh();
    } catch (e) { setError([`Não foi possível importar: ${(e as Error).message}`]); }
  };

  if (editing) {
    const sys = sysOf(editing.file.systemRef.id);
    if (!sys) return <div className="mm-page"><p className="mm-error">O sistema desta ficha já não existe.</p><button className="button-outline" onClick={() => setEditing(null)}>Voltar</button></div>;
    return <Editor sys={sys} systems={systems ?? []} initial={editing.file} onClose={() => { setEditing(null); void refresh(); }} />;
  }

  return (
    <div className="mm-page">
      <header className="mm-head">
        <button type="button" className="button-outline" onClick={onExit}><Icon name="arrowLeft" size={15} /> Menu principal</button>
        <div><p className="section-kicker">CRIADOR DE FICHAS</p><h1>Fichas de personagem</h1></div>
        <div className="mm-head-actions">
          <button type="button" className="button-outline" onClick={() => input.current?.click()}><Icon name="folder" size={15} /> Importar ficha</button>
          <button type="button" className="button-solid" disabled={!systems?.length} onClick={() => setCreating(true)}><Icon name="plus" size={16} /> Nova ficha</button>
          <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importJson(f); }} />
        </div>
      </header>
      {error.length > 0 && <div className="mm-error">{error.map((m, i) => <p key={i}>{m}</p>)}</div>}
      {notice && <div className="mm-ok" role="status">{notice}</div>}
      {systems && systems.length === 0 && <div className="mm-empty"><strong>Ainda não tens sistemas.</strong><span>Cria um sistema primeiro: a ficha é feita para um sistema.</span></div>}
      {files && files.length === 0 && systems && systems.length > 0 && <div className="mm-empty"><strong>Ainda não tens fichas.</strong><span>Escolhe um sistema e cria a primeira. Cada ficha só funciona no sistema para que foi feita.</span></div>}
      <ul className="mm-grid">
        {(files ?? []).map((f) => (
          <li key={f.id} className="mm-card cm-card">
            <button type="button" className="mm-card-open" onClick={() => setEditing({ file: f, isNew: false })}>
              <strong>{String(f.character.name)}</strong>
              <small>{sysOf(f.systemRef.id)?.name ?? `${f.systemRef.name ?? f.systemRef.id} (sistema em falta)`}</small>
            </button>
            <div className="cm-actions">
              <button type="button" className="button-solid" disabled={!sysOf(f.systemRef.id)} onClick={() => { setNotice(''); setAdding(f); }}>Adicionar a campanha</button>
              <button type="button" className="button-outline" onClick={() => download(`${f.id}.character.json`, JSON.stringify(f, null, 2))}>Exportar</button>
              <button type="button" className="button-outline" onClick={() => window.confirm(`Apagar a ficha «${String(f.character.name)}»?`) && void charApi.remove(f.id).then(refresh)}>Apagar</button>
            </div>
          </li>
        ))}
      </ul>
      {adding && sysOf(adding.systemRef.id) && <AddToCampaignDialog file={adding} sys={sysOf(adding.systemRef.id)!} onClose={() => setAdding(null)} onDone={(msg) => { setAdding(null); setNotice(msg); }} />}
      {creating && systems && <NewDialog systems={systems} onClose={() => setCreating(false)} onCreate={(sys, name) => {
        setCreating(false);
        const id = `${slugId(name)}-${Date.now().toString(36)}`.slice(0, 64);
        if (!CHARACTER_FILE_ID.test(id)) return;
        setEditing({ isNew: true, file: { kind: 'rpg-character', formatVersion: 2, id, systemRef: { id: sys.id, name: sys.name }, character: blank(sys, name) } as CharacterFile });
      }} />}
    </div>
  );
}

/** Escolhe a campanha (só as do mesmo sistema da ficha) e acrescenta lá a ficha. */
function AddToCampaignDialog({ file, sys, onClose, onDone }: { file: CharacterFile; sys: Sys; onClose(): void; onDone(message: string): void }) {
  const [campaigns, setCampaigns] = useState<Array<{ filename: string; name: string }> | null>(null);
  const [pick, setPick] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api.workspace().then(async (ws) => {
      const ok: Array<{ filename: string; name: string }> = [];
      for (const camp of ws.campaigns) {
        if (camp.status === 'invalid-json' || camp.status === 'wrong-kind' || camp.status === 'too-large') continue;
        try {
          const doc = JSON.parse((await api.read('campaign', camp.filename)).text);
          if (doc?.systemRef?.id === sys.id) ok.push({ filename: camp.filename, name: String(doc.meta?.name ?? camp.filename) });
        } catch { /* ignora */ }
      }
      setCampaigns(ok);
      if (ok.length === 1) setPick(ok[0]!.filename);
    }).catch((e) => { setCampaigns([]); setProblems([(e as Error).message]); });
  }, [sys.id]);
  const add = async () => {
    setBusy(true);
    setProblems([]);
    try {
      const read = await api.read('campaign', pick);
      const result = addCharacterToCampaign(JSON.parse(read.text), file, sys.doc);
      if ('problems' in result) { setProblems(result.problems); return; }
      await api.save('campaign', pick, result.campaign, read.etag);
      onDone(`«${String(result.character.name)}» foi adicionada à campanha «${campaigns?.find((k) => k.filename === pick)?.name ?? pick}». Na mesa, atribui-a a um jogador em «Jogadores e convites».`);
    } catch (e) { setProblems([(e as Error).message]); } finally { setBusy(false); }
  };
  return (
    <div className="mm-modal" role="dialog" aria-modal="true" aria-label="Adicionar a uma campanha">
      <div className="mm-dialog">
        <h2>Adicionar «{String(file.character.name)}» a uma campanha</h2>
        {campaigns === null ? <p className="mm-note">A procurar campanhas…</p> : campaigns.length === 0
          ? <p className="mm-note">Não há campanhas do sistema «{sys.name}». A ficha só pode entrar numa campanha do mesmo sistema.</p>
          : <label>Campanha<select value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Escolhe a campanha…</option>{campaigns.map((k) => <option key={k.filename} value={k.filename}>{campaigns.filter((o) => o.name === k.name).length > 1 ? `${k.name} — ${k.filename.replace(/\.campaign\.json$/, '')}` : k.name}</option>)}</select></label>}
        {problems.length > 0 && <div className="mm-error">{problems.map((m, i) => <p key={i}>{m}</p>)}</div>}
        <div className="mm-actions">
          <button type="button" className="button-outline" onClick={onClose}>Cancelar</button>
          <button type="button" className="button-solid" disabled={!pick || busy} onClick={() => void add()}>Adicionar</button>
        </div>
      </div>
    </div>
  );
}

function NewDialog({ systems, onClose, onCreate }: { systems: Sys[]; onClose(): void; onCreate(s: Sys, name: string): void }) {
  const [sid, setSid] = useState(systems[0]!.id);
  const [name, setName] = useState('');
  return (
    <div className="mm-modal" role="dialog" aria-modal="true" aria-label="Nova ficha">
      <form className="mm-dialog" onSubmit={(e) => { e.preventDefault(); onCreate(systems.find((s) => s.id === sid)!, name.trim() || 'Novo personagem'); }}>
        <h2>Nova ficha</h2>
        <label>Sistema<select value={sid} onChange={(e) => setSid(e.target.value)}>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Nome do personagem<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Brynn Pedraferro" /></label>
        <p className="mm-note">A ficha usa os atributos, perícias, espécies, classes e itens deste sistema, e só funciona nele.</p>
        <div className="mm-actions">
          <button type="button" className="button-outline" onClick={onClose}>Cancelar</button>
          <button type="submit" className="button-solid">Criar</button>
        </div>
      </form>
    </div>
  );
}

function Editor({ sys, systems, initial, onClose }: { sys: Sys; systems: Sys[]; initial: CharacterFile; onClose(): void }) {
  const [c, setC] = useState<Json>(initial.character as Json);
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState('');
  const [campaigns, setCampaigns] = useState<Array<{ filename: string; name: string }>>([]);
  const limits = useMemo(() => cleanLimits(sys.doc.ruleset), [sys]);
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const role of ['attributes', 'skills', 'species', 'classes', 'talents', 'items', 'currencies', 'conditions']) for (const e of entriesOf(sys, role)) m.set(e.id, e.name);
    return m;
  }, [sys]);
  const attrs = entriesOf(sys, 'attributes'), skills = entriesOf(sys, 'skills'), talents = entriesOf(sys, 'talents'), items = entriesOf(sys, 'items'), species = entriesOf(sys, 'species'), classes = entriesOf(sys, 'classes'), currencies = entriesOf(sys, 'currencies');
  void systems;
  useEffect(() => {
    void api.workspace().then(async (ws) => {
      const ok: Array<{ filename: string; name: string }> = [];
      for (const camp of ws.campaigns) {
        try {
          const doc = JSON.parse((await api.read('campaign', camp.filename)).text);
          if (doc?.systemRef?.id === sys.id) ok.push({ filename: camp.filename, name: String(doc.meta?.name ?? camp.filename) });
        } catch { /* ignora */ }
      }
      setCampaigns(ok);
    }).catch(() => undefined);
  }, [sys.id]);

  const set = (patch: Json) => setC((x) => ({ ...x, ...patch }));
  const rows = (k: string): Json[] => (Array.isArray(c[k]) ? c[k] : []);
  const valueOf = (k: string, ref: string) => Number(rows(k).find((r) => r.ref === ref)?.value) || 0;
  const setValue = (k: string, ref: string, v: number) => set({ [k]: rows(k).some((r) => r.ref === ref) ? rows(k).map((r) => (r.ref === ref ? { ...r, value: v } : r)) : [...rows(k), { ref, value: v }] });
  const used = (k: string) => rows(k).reduce((n, r) => n + (Number(r.value) || 0), 0);
  const have = (ref: string) => rows('abilities').some((r) => r.ref === ref);

  const validate = (): string[] => {
    const out: string[] = [];
    if (!String(c.name ?? '').trim()) out.push('O nome não pode ficar vazio.');
    if (limits.attributePoints !== undefined && used('attributes') > limits.attributePoints) out.push(`Atributos: ${used('attributes')} pontos gastos, o sistema permite ${limits.attributePoints}.`);
    if (limits.skillPoints !== undefined && used('skills') > limits.skillPoints) out.push(`Perícias: ${used('skills')} pontos gastos, o sistema permite ${limits.skillPoints}.`);
    if (limits.abilityMax !== undefined && rows('abilities').length > limits.abilityMax) out.push(`Habilidades: no máximo ${limits.abilityMax}.`);
    for (const [k, list, cap] of [['attributes', attrs, limits.attributeMax], ['skills', skills, limits.skillMax]] as const)
      for (const r of rows(k)) {
        const e = list.find((x) => x.id === r.ref);
        const max = e?.max ?? cap;
        if (max !== undefined && Number(r.value) > max) out.push(`${e?.name ?? r.ref}: máximo ${max}.`);
      }
    return [...out, ...checkCharacterAgainstSystem(c, sys.doc)];
  };
  const save = async () => {
    const found = validate();
    setProblems(found);
    if (found.length) return;
    await charApi.put({ ...initial, character: c, systemRef: { id: sys.id, name: sys.name } } as CharacterFile);
    setSaved('Ficha guardada.');
  };
  const addToCampaign = async (filename: string) => {
    const found = validate();
    setProblems(found);
    if (found.length) return;
    try {
      const file = await api.read('campaign', filename);
      const result = addCharacterToCampaign(JSON.parse(file.text), { ...initial, character: c, systemRef: { id: sys.id, name: sys.name } } as CharacterFile, sys.doc);
      if ('problems' in result) return setProblems(result.problems);
      await api.save('campaign', filename, result.campaign, file.etag);
      setSaved(`«${String(c.name)}» foi adicionado à campanha.`);
    } catch (e) { setProblems([(e as Error).message]); }
  };

  const speciesEntry = species.find((e) => e.id === c.species);
  const classEntry = classes.find((e) => e.id === c.class);
  const budget = (label: string, spent: number, total?: number) => total !== undefined ? <p className={`points${spent > total ? ' over' : ''}`}>{label}: {spent} de {total} ({spent > total ? `${spent - total} a mais` : `restam ${total - spent}`})</p> : null;

  return (
    <div className="mm-page cm-editor">
      <header className="mm-head">
        <button type="button" className="button-outline" onClick={onClose}><Icon name="arrowLeft" size={15} /> Fichas</button>
        <div><p className="section-kicker">FICHA PARA {sys.name.toUpperCase()}</p><h1>{String(c.name || 'Personagem')}</h1></div>
        <div className="mm-head-actions">
          <button type="button" className="button-outline" onClick={() => { const f = validate(); setProblems(f); if (!f.length) download(`${initial.id}.character.json`, JSON.stringify({ ...initial, character: c }, null, 2)); }}>Exportar</button>
          <button type="button" className="button-solid" onClick={() => void save()}>Guardar</button>
        </div>
      </header>
      {problems.length > 0 && <div className="mm-error">{problems.map((m, i) => <p key={i}>{m}</p>)}</div>}
      {saved && <p className="mm-note">{saved}</p>}
      <div className="cm-body">
        <section className="cm-block"><h3>Identidade</h3>
          <label>Nome<input value={String(c.name ?? '')} maxLength={60} onChange={(e) => set({ name: e.target.value })} /></label>
          <label>Nível<input type="number" min={0} max={1000} value={Number(c.level) || 0} onChange={(e) => set({ level: Number(e.target.value) })} /></label>
          <label>Espécie<select value={String(c.species ?? '')} onChange={(e) => set({ species: e.target.value })}><option value="">—</option>{species.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <Traits entry={speciesEntry} names={names} />
          <label>Classe<select value={String(c.class ?? '')} onChange={(e) => set({ class: e.target.value })}><option value="">—</option>{classes.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <Traits entry={classEntry} names={names} />
        </section>
        {([['attributes', 'Atributos', attrs, limits.attributePoints, limits.attributeMax], ['skills', 'Perícias', skills, limits.skillPoints, limits.skillMax]] as const).map(([k, label, list, total, cap]) => (
          <section className="cm-block" key={k}><h3>{label}</h3>{budget('Pontos', used(k), total)}
            {list.length === 0 && <p className="muted small">O sistema não tem {label.toLowerCase()}.</p>}
            {list.map((e) => <label className="cm-row" key={e.id}><span>{e.name}{e.summary && <small>{e.summary}</small>}</span><input type="number" min={e.min ?? 0} {...((e.max ?? cap) !== undefined ? { max: e.max ?? cap } : {})} value={valueOf(k, e.id)} onChange={(ev) => setValue(k, e.id, Number(ev.target.value))} /></label>)}
          </section>
        ))}
        <section className="cm-block"><h3>Habilidades{limits.abilityMax !== undefined ? ` (${rows('abilities').length} de ${limits.abilityMax})` : ''}</h3>
          {talents.length === 0 && <p className="muted small">O sistema não tem habilidades.</p>}
          {talents.map((e) => (
            <label className="cm-check" key={e.id}><input type="checkbox" checked={have(e.id)} onChange={(ev) => set({ abilities: ev.target.checked ? [...rows('abilities'), { ref: e.id }] : rows('abilities').filter((r) => r.ref !== e.id) })} /><span><b>{e.name}</b>{e.summary && <small>{e.summary}</small>}</span></label>
          ))}
        </section>
        <section className="cm-block"><h3>Mochila</h3>
          {rows('inventory').map((r, i) => (
            <div className="cm-row" key={String(r.id ?? i)}>
              <span>{names.get(r.itemRef) ?? r.name ?? r.itemRef}</span>
              <input type="number" min={0} value={Number(r.quantity) || 0} aria-label="Quantidade" onChange={(ev) => set({ inventory: rows('inventory').map((x, k) => (k === i ? { ...x, quantity: Number(ev.target.value) } : x)) })} />
              <label className="cm-inline"><input type="checkbox" checked={r.equipped === true} onChange={(ev) => set({ inventory: rows('inventory').map((x, k) => (k === i ? { ...x, equipped: ev.target.checked } : x)) })} /> Equipado</label>
              <button type="button" className="button-outline" onClick={() => set({ inventory: rows('inventory').filter((_, k) => k !== i) })}>Tirar</button>
            </div>
          ))}
          <select value="" onChange={(ev) => ev.target.value && set({ inventory: [...rows('inventory'), { id: `inv_${Date.now().toString(36)}`, itemRef: ev.target.value, quantity: 1, equipped: false }] })}>
            <option value="">Acrescentar item…</option>{items.map((e) => <option key={e.id} value={e.id}>{e.name}{e.weight ? ` (peso ${e.weight})` : ''}{e.armor ? ` · armadura ${e.armor}` : ''}</option>)}
          </select>
        </section>
        {currencies.length > 0 && <section className="cm-block"><h3>Moedas</h3>{currencies.map((e) => <label className="cm-row" key={e.id}><span>{e.name}</span><input type="number" min={0} value={valueOf('currency', e.id)} onChange={(ev) => setValue('currency', e.id, Number(ev.target.value))} /></label>)}</section>}
        <section className="cm-block"><h3>Vida, stamina e outros recursos</h3>
          {rows('resources').map((r, i) => (
            <div className="cm-row" key={i}>
              <input value={String(r.name)} aria-label="Nome do recurso" onChange={(ev) => set({ resources: rows('resources').map((x, k) => (k === i ? { ...x, name: ev.target.value } : x)) })} />
              <input type="number" min={0} value={Number(r.max) || 0} aria-label="Máximo" onChange={(ev) => set({ resources: rows('resources').map((x, k) => (k === i ? { ...x, max: Number(ev.target.value), current: Number(ev.target.value) } : x)) })} />
              <button type="button" className="button-outline" onClick={() => set({ resources: rows('resources').filter((_, k) => k !== i) })}>Tirar</button>
            </div>
          ))}
          <button type="button" className="button-outline" onClick={() => set({ resources: [...rows('resources'), { name: 'Novo recurso', current: 10, max: 10 }] })}>Acrescentar recurso</button>
        </section>
        <section className="cm-block"><h3>Notas</h3><textarea rows={4} value={String(c.notes ?? '')} onChange={(e) => set({ notes: e.target.value })} /></section>
        <section className="cm-block"><h3>Adicionar a uma campanha</h3>
          {campaigns.length === 0 ? <p className="muted small">Não há campanhas deste sistema.</p> : campaigns.map((k) => <button type="button" key={k.filename} className="button-outline" onClick={() => void addToCampaign(k.filename)}>{k.name}</button>)}
          <p className="muted small">Só aparecem campanhas que usam {sys.name}. {systemIds(sys.doc).size === 0 ? 'Este sistema ainda não tem conteúdo.' : ''}</p>
        </section>
      </div>
    </div>
  );
}
