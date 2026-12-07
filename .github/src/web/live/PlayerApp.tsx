import { useEffect, useState, type CSSProperties } from 'react';
import { playerApi } from '../api/client';
import { TableStage } from '../table/TableStage';
import { foregroundFor, fullTokens, skinTokens } from '../shell/appearance';
import { useAppearance } from '../shell/appearanceStore';
import { usePage } from '../shell/StyleHost';
import { Icon } from '../shell/Icon';
import { ThemeControl } from '../shell/TopBar';
import { useLive } from './store';

const leaveTable = () => (window as unknown as { rpgPlayer?: { leave(): void } }).rpgPlayer?.leave();

type Phase = { name: 'loading' } | { name: 'error'; message: string; code: string } | { name: 'ready'; player: { id: string; name: string } };

/** O que os jogadores veem. O convite entra por /join/<token>; depois fica só /play (o token sai do endereço). */
export function PlayerApp({ initialPath = typeof window === 'undefined' ? '/play' : window.location.pathname }: { initialPath?: string }) {
  const [phase, setPhase] = useState<Phase>({ name: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const token = /^\/join\/([^/]+)/.exec(initialPath)?.[1];
    (async () => {
      try {
        const result = token ? await playerApi.join(decodeURIComponent(token)) : await playerApi.me();
        if (cancelled) return;
        if (token) window.history.replaceState(null, '', '/play'); // o convite é uma credencial: não fica no endereço nem no histórico
        setPhase({ name: 'ready', player: result.player });
      } catch (error) {
        if (!cancelled) setPhase({ name: 'error', message: (error as Error).message, code: (error as { code?: string }).code ?? '' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialPath, attempt]);

  useEffect(() => {
    if (phase.name !== 'ready') return;
    useLive.getState().connect('player');
    return () => useLive.getState().disconnect();
  }, [phase.name]);

  if (phase.name === 'loading') {
    return (
      <main className="center-card" role="status">
        <p>A entrar na mesa…</p>
      </main>
    );
  }
  if (phase.name === 'error') {
    const retry = phase.code === 'sharing-off';
    return (
      <main className="center-card">
        <h1>Não foi possível entrar</h1>
        <p className="note warn" role="alert">
          {phase.message}
        </p>
        {retry && (
          <button type="button" className="btn primary" onClick={() => setAttempt((n) => n + 1)}>
            Tentar outra vez
          </button>
        )}
      </main>
    );
  }
  return <Table playerName={phase.player.name} />;
}

export function Table({ playerName }: { playerName: string }) {
  const live = useLive();
  // O tema do jogador é só dele: fica guardado neste computador e não afeta mais ninguém.
  const appearance = useAppearance((st) => st.appearance);
  const setAppearance = useAppearance((st) => st.setAppearance);
  const skin = skinTokens(appearance);
  usePage('player');
  const label = live.status === 'open' ? 'Ligado' : live.status === 'connecting' ? (live.campaignName ? 'A reconectar…' : 'A ligar…') : live.status === 'closed' ? 'Mesa fechada' : 'Sem ligação';
  return (
    <div className="app player-app" data-theme={appearance.theme} data-skin={skin ? 'tokens' : undefined} style={{ ...fullTokens(appearance), ...skin, '--user-accent': appearance.accent, '--user-accent-ink': foregroundFor(appearance.accent), '--user-secondary': appearance.secondary, '--user-secondary-ink': foregroundFor(appearance.secondary) } as CSSProperties}>
      <header className="topbar player-bar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="dice" size={18} />
          </span>
          <div className="brand-text">
            <strong>{live.campaignName || 'Mesa'}</strong>
            <span>Entraste como {playerName}</span>
          </div>
        </div>
        <ThemeControl appearance={appearance} onChange={setAppearance} />
        <span className={`conn ${live.status === 'open' ? 'ok' : 'bad'}`} role="status">
          <span className="dot" aria-hidden="true" /> {label}
        </span>
        {typeof window !== 'undefined' && 'rpgPlayer' in window && (
          <button type="button" className="btn small" onClick={leaveTable}>
            Sair da mesa
          </button>
        )}
      </header>
      <main className="player-stage" id="main">
        <TableStage role="player" />
      </main>
    </div>
  );
}
