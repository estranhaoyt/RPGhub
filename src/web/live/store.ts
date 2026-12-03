import { create } from 'zustand';
import type { Command } from '../../core/table/types';
import { gmApi, type GmLiveInfo, type NetworkInfo } from '../api/client';
import { useApp } from '../state/app';
import { initialLive, reduceLiveEvent, type LiveData } from './events';

type Role = 'gm' | 'player';
const EVENTS = ['hello', 'scene', 'chat', 'chat-cleared', 'presence', 'closed', 'sheet', 'round', 'docs'] as const;

interface LiveStore extends LiveData {
  role: Role | null;
  connect(role: Role): void;
  disconnect(): void;
  send(command: Command): Promise<boolean>;
}

let source: EventSource | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryCount = 0;
let wake: (() => void) | null = null;

/** Esperas entre tentativas de religar (ms): rápido ao início, nunca mais de 10 s. */
export const RETRY_DELAYS = [1000, 2000, 3000, 5000, 8000, 10000];
export const retryDelay = (attempt: number): number => RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]!;

/** Ligação em tempo real à mesa (a mesma para o mestre e para os jogadores; muda só o endereço). */
export const useLive = create<LiveStore>()((set, get) => {
  const stop = () => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    source?.close();
    source = null;
    if (wake && typeof window !== 'undefined') {
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
    }
    wake = null;
  };

  /** O convite foi revogado? (401 = sim, para sempre; qualquer outra coisa = o mestre ainda não abriu a mesa ou caiu a rede.) */
  const revoked = async (role: Role): Promise<boolean> => {
    if (role !== 'player') return false;
    try {
      return (await fetch('/live/me', { cache: 'no-store' })).status === 401;
    } catch {
      return false;
    }
  };

  const open = (role: Role) => {
    source?.close();
    const es = new EventSource(role === 'gm' ? '/api/live/events' : '/live/events');
    source = es;
    for (const name of EVENTS) {
      es.addEventListener(name, (event) => {
        let payload: unknown;
        try {
          payload = JSON.parse((event as MessageEvent).data);
        } catch {
          return;
        }
        if (name === 'hello') retryCount = 0;
        set(reduceLiveEvent(get(), name, payload));
      });
    }
    const retry = (quiet = false) => {
      if (source !== es) return; // já há outra ligação
      es.close();
      if (retryTimer) clearTimeout(retryTimer);
      if (!quiet) set({ status: 'connecting' });
      void revoked(role).then((gone) => {
        if (source !== es) return;
        if (gone) {
          stop();
          set({ status: 'error', error: 'O teu convite foi revogado pelo mestre.' });
          return;
        }
        retryTimer = setTimeout(() => source === es && open(role), retryDelay(retryCount++));
      });
    };
    es.onerror = () => {
      // O browser religa sozinho em quedas de rede; se o servidor recusou (CLOSED) — por exemplo depois de reiniciar,
      // com o acesso ainda fechado — religamos nós, com espera crescente, até a mesa voltar.
      if (es.readyState === EventSource.CLOSED) retry();
      else set({ status: 'connecting' });
    };
    // O mestre fechou o acesso/mesa: o servidor avisa e fecha. Continuamos à espera para voltar quando reabrir.
    es.addEventListener('closed', () => retry(true));
  };

  return {
    ...initialLive,
    role: null,

    connect(role) {
      get().disconnect();
      retryCount = 0;
      set({ ...initialLive, role, status: 'connecting' });
      open(role);
      wake = () => {
        if (document.visibilityState === 'hidden' || get().status === 'open' || !get().role) return;
        if (retryTimer) clearTimeout(retryTimer);
        retryCount = 0;
        open(role);
      };
      window.addEventListener('online', wake);
      document.addEventListener('visibilitychange', wake);
    },

    disconnect() {
      stop();
      set({ ...initialLive, role: null });
    },

    async send(command) {
      const role = get().role;
      if (!role) return false;
      try {
        const response = await fetch(role === 'gm' ? '/api/live/command' : '/live/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ command }),
        });
        if (response.ok) return true;
        const data = (await response.json().catch(() => ({}))) as { message?: string };
        useApp.getState().toast('error', data.message ?? `Erro ${response.status}.`);
        return false;
      } catch {
        useApp.getState().toast('error', 'Sem ligação ao servidor.');
        return false;
      }
    },
  };
});

// ---------------------------------------------------------------------------
// Administração do mestre (abrir/fechar a mesa, convites, rede)
// ---------------------------------------------------------------------------
interface GmStore {
  info: GmLiveInfo | null;
  error: string | null;
  busy: boolean;
  refresh(): Promise<void>;
  run(action: () => Promise<GmLiveInfo | void>, success?: string): Promise<boolean>;
}

export const useGmLive = create<GmStore>()((set, get) => ({
  info: null,
  error: null,
  busy: false,
  async refresh() {
    try {
      set({ info: await gmApi.info(), error: null });
    } catch (error) {
      set({ error: (error as Error).message });
    }
  },
  async run(action, success) {
    set({ busy: true });
    try {
      const info = await action();
      if (info) set({ info, error: null });
      else await get().refresh();
      if (success) useApp.getState().toast('success', success);
      return true;
    } catch (error) {
      useApp.getState().toast('error', (error as Error).message);
      return false;
    } finally {
      set({ busy: false });
    }
  },
}));

/** Códigos curtos para o programa (sem links): «endereço:porta/segredo». O primeiro é o público, se existir. */
export function inviteCodes(token: string, network: NetworkInfo): Array<{ label: string; code: string }> {
  const out: Array<{ label: string; code: string }> = [];
  if (network.publicUrl) {
    try {
      const u = new URL(network.publicUrl);
      out.push({ label: 'Pela internet', code: `${u.protocol === 'https:' ? 'https://' : ''}${u.host}/${encodeURIComponent(token)}` });
    } catch {
      /* endereço público inválido: ignora */
    }
  }
  for (const ip of network.lan) out.push({ label: `Mesma rede (${ip})`, code: `${ip}:${network.port}/${encodeURIComponent(token)}` });
  return out;
}

/** Endereços que se podem enviar aos jogadores: o público (túnel), se existir, e os da rede local. */
export function inviteLinks(token: string, network: NetworkInfo): Array<{ label: string; url: string }> {
  const path = `/join/${encodeURIComponent(token)}`;
  const links: Array<{ label: string; url: string }> = [];
  if (network.publicUrl) links.push({ label: 'Pela internet', url: `${network.publicUrl}${path}` });
  for (const ip of network.lan) links.push({ label: `Mesma rede (${ip})`, url: `http://${ip}:${network.port}${path}` });
  return links;
}
