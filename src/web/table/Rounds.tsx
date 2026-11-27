import { useMemo } from 'react';
import { playerOwnsToken } from '../../core/table/ownership';
import type { RoundEntry, Scene, Token } from '../../core/table/types';
import { Icon } from '../shell/Icon';
import { useLive } from '../live/store';

const entryOfToken = (t: Token): RoundEntry => ({ id: `r_${t.id}`, name: t.name, tokenId: t.id, ...(t.characterId ? { characterId: t.characterId } : {}), ...(t.hidden ? { hidden: true } : {}) });

/** Painel do mestre: liga o modo ronda e escolhe quem joga e em que ordem. */
export function RoundPanel({ scene }: { scene: Scene | null }) {
  const round = useLive((s) => s.round);
  const send = useLive((s) => s.send);
  const order = round.order;
  const inOrder = new Set(order.map((e) => e.tokenId));
  const free = (scene?.tokens ?? []).filter((t) => !inOrder.has(t.id));
  const save = (next: RoundEntry[]) => void send({ type: 'round.config', order: next });
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j]!, next[i]!];
    save(next);
  };
  const setInit = (id: string, value: number | undefined) => save(order.map((e) => (e.id === id ? { ...e, ...(value === undefined ? {} : { initiative: value }) } : e)));
  return (
    <div className="round-panel">
      <p className="help">
        Liga o modo ronda para jogar por turnos. As condições dos personagens só agem na vez de quem as tem: no início ou no fim da sua ronda.
      </p>
      <div className="round-actions">
        {!round.active ? (
          <button type="button" className="btn primary" disabled={order.length === 0} onClick={() => void send({ type: 'round.start' })}>
            <Icon name="clock" size={14} /> Começar rondas
          </button>
        ) : (
          <>
            <button type="button" className="btn primary" onClick={() => void send({ type: 'round.next' })}>Próxima vez</button>
            <button type="button" className="btn" onClick={() => window.confirm('Terminar o modo ronda?') && void send({ type: 'round.stop' })}>Terminar</button>
          </>
        )}
        <button type="button" className="btn" disabled={order.length === 0} onClick={() => void send({ type: 'round.roll' })} title="Rola a iniciativa dos NPCs e monstros (o dado de testes do sistema). Cada jogador rola a do seu personagem.">
          Rolar NPCs e monstros
        </button>
      </div>
      {round.active && <p className="round-now"><b>Ronda {round.number}</b></p>}

      <h3 className="subhead">Ordem de jogo</h3>
      {order.length === 0 && <p className="muted small">Ninguém ainda. Acrescenta os tokens da cena abaixo.</p>}
      <ol className="round-order">
        {order.map((e, i) => (
          <li key={e.id} className={round.currentId === e.id ? 'now' : ''}>
            <span className="round-name">{e.name}{e.hidden && <Icon name="eyeOff" size={12} />}</span>
            <input className="num" type="number" aria-label={`Iniciativa de ${e.name}`} title="Iniciativa" value={e.initiative ?? ''} placeholder="—" onChange={(ev) => setInit(e.id, ev.target.value === '' ? undefined : Number(ev.target.value))} />
            <button type="button" className="icon-btn" aria-label={`Subir ${e.name}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" className="icon-btn" aria-label={`Descer ${e.name}`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button type="button" className="icon-btn" aria-label={`Tirar ${e.name} da ordem`} onClick={() => save(order.filter((x) => x.id !== e.id))}><Icon name="x" size={14} /></button>
          </li>
        ))}
      </ol>
      {order.length > 1 && (
        <button type="button" className="btn small" onClick={() => save(order.map(({ initiative: _i, ...e }) => e))}>Limpar iniciativas</button>
      )}
      {order.length > 1 && (
        <button type="button" className="btn small" onClick={() => save([...order].sort((a, b) => (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity)))}>Ordenar pela iniciativa</button>
      )}

      <h3 className="subhead">Adicionar à ordem</h3>
      {free.length === 0 ? (
        <p className="muted small">Todos os tokens da cena já estão na ordem.</p>
      ) : (
        <>
          <ul className="round-free">
            {free.map((t) => (
              <li key={t.id}>
                <span>{t.name}{t.hidden ? ' (escondido)' : ''}</span>
                <button type="button" className="btn small" onClick={() => save([...order, entryOfToken(t)])}>Adicionar</button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn small" onClick={() => save([...order, ...free.map(entryOfToken)])}>Adicionar todos</button>
        </>
      )}
    </div>
  );
}

/** Barra de vez, visível para todos enquanto o modo ronda está ligado. Quem joga (ou o mestre) passa a vez. */
export function RoundBar({ gm, scene }: { gm: boolean; scene: Scene | null }) {
  const round = useLive((s) => s.round);
  const you = useLive((s) => s.you);
  const sheets = useLive((s) => s.sheets);
  const send = useLive((s) => s.send);
  const current = round.order.find((e) => e.id === round.currentId);
  const mine = useMemo(() => {
    if (!current || !you || gm) return false;
    if (current.characterId && sheets.some((s) => s.characterId === current.characterId && s.playerId === you.id)) return true;
    const token = scene?.tokens.find((t) => t.id === current.tokenId);
    return !!token && playerOwnsToken(token, you.id, sheets);
  }, [current, you, sheets, scene, gm]);
  const myRoll = !gm && you ? round.order.filter((e) => e.initiative === undefined && ((e.characterId && sheets.some((s) => s.characterId === e.characterId && s.playerId === you.id)) || (() => { const t = scene?.tokens.find((x) => x.id === e.tokenId); return !!t && playerOwnsToken(t, you.id, sheets); })())) : [];
  if (!round.active && myRoll.length === 0) return null;
  return (
    <div className="round-bar" role="status" aria-label="Ordem de jogo">
      <span className="round-chip">{round.active ? `Ronda ${round.number}` : 'Iniciativa'}</span>
      <ol>
        {round.order.map((e) => (
          <li key={e.id} className={round.currentId === e.id ? 'now' : ''} aria-current={round.currentId === e.id ? 'step' : undefined}>{e.name}{e.initiative !== undefined ? ` · ${e.initiative}` : ''}</li>
        ))}
      </ol>
      {myRoll.map((e) => (
        <button key={e.id} type="button" className="btn small primary" onClick={() => void send({ type: 'round.roll', entryId: e.id })}>Rolar iniciativa{myRoll.length > 1 ? `: ${e.name}` : ''}</button>
      ))}
      {round.active && (gm || mine) && (
        <button type="button" className="btn small primary" onClick={() => void send({ type: 'round.next' })}>{gm ? 'Próxima vez' : 'Terminar a minha vez'}</button>
      )}
    </div>
  );
}
