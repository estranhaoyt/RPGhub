import { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../../core/table/types';
import { useLive } from '../live/store';

/** Mostra a rolagem mais recente em grande, no centro, durante uns segundos (para toda a mesa ver). */
export function RollBanner() {
  const chat = useLive((s) => s.chat);
  const status = useLive((s) => s.status);
  const [shown, setShown] = useState<ChatMessage | null>(null);
  const last = useRef<string | null>(null);
  const primed = useRef(false);

  useEffect(() => {
    const latest = chat[chat.length - 1];
    if (status !== 'open') return;
    if (!primed.current) {
      // As mensagens que já lá estavam ao entrar não são «novidade».
      primed.current = true;
      last.current = latest?.id ?? null;
      return;
    }
    if (!latest || latest.id === last.current) return;
    last.current = latest.id;
    if (latest.kind !== 'roll' || !latest.roll) return;
    setShown(latest);
    const timer = setTimeout(() => setShown((current) => (current?.id === latest.id ? null : current)), 4500);
    return () => clearTimeout(timer);
  }, [chat, status]);

  if (!shown?.roll) return null;
  return (
    <div className={`roll-banner${shown.to === 'gm' ? ' secret' : ''}`} key={shown.id} role="status">
      <span className="roll-banner-who">
        {shown.from.name}
        {shown.to === 'gm' && ' · só o mestre'}
      </span>
      <span className="roll-banner-total">{shown.roll.total}</span>
      <span className="roll-banner-detail">{shown.text}</span>
    </div>
  );
}
