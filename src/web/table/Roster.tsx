import { useLive } from '../live/store';
import { initials } from '../live/geometry';

/** Quem está na mesa (canto superior direito). */
export function Roster() {
  const presence = useLive((s) => s.presence);
  const you = useLive((s) => s.you);
  if (presence.length === 0) return null;
  return (
    <ul className="roster" aria-label="Jogadores">
      {presence.map((p) => (
        <li key={p.id} className={`${p.online ? 'online' : 'offline'}${you?.id === p.id ? ' me' : ''}`} title={`${p.name} — ${p.online ? 'ligado' : 'desligado'}`}>
          <span className="avatar" aria-hidden="true">
            {initials(p.name)}
          </span>
          <span className="roster-name">{p.name}</span>
          <span className="sr">{p.online ? ' (ligado)' : ' (desligado)'}</span>
        </li>
      ))}
    </ul>
  );
}
