import type React from 'react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { parseChatInput } from '../../core/table/chat';
import type { ChatMessage } from '../../core/table/types';
import { useLive } from '../live/store';
import { Icon } from '../shell/Icon';
import { useUi } from '../shell/ui';
import { timeOf } from './util';

export function Message({ message }: { message: ChatMessage }) {
  const whisper = message.to === 'gm';
  return (
    <li className={`msg ${message.kind}${whisper ? ' whisper' : ''}${message.from.role === 'gm' ? ' from-gm' : ''}`}>
      <div className="msg-head">
        <strong>{message.from.name}</strong>
        {whisper && <span className="chip secret">só o mestre</span>}
        <span className="msg-time">{timeOf(message.at)}</span>
      </div>
      {message.kind === 'roll' && message.roll ? (
        <p className="roll">
          <span className="roll-total" aria-label={`Resultado ${message.roll.total}`}>
            {message.roll.total}
          </span>
          <span className="roll-detail">{message.text}</span>
        </p>
      ) : (
        <p>{message.text}</p>
      )}
    </li>
  );
}

const SIZE_KEY = 'rpg-gestor.chatSize';
const MIN_W = 260;
const MIN_H = 90;
const DEFAULT_SIZE = { w: 320, h: 200 };
const clampSize = (w: number, h: number) => ({
  w: Math.round(Math.min(Math.max(w, MIN_W), Math.max(MIN_W, Math.min(900, window.innerWidth - 40)))),
  h: Math.round(Math.min(Math.max(h, MIN_H), Math.max(MIN_H, window.innerHeight - 220))),
});
function readSize(): { w: number; h: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(SIZE_KEY) ?? 'null') as { w?: unknown; h?: unknown } | null;
    if (raw && typeof raw.w === 'number' && typeof raw.h === 'number') return clampSize(raw.w, raw.h);
  } catch { /* sem armazenamento: usa o tamanho normal */ }
  return DEFAULT_SIZE;
}

/** Conversa no canto inferior esquerdo (como no Tabletop Simulator). Enter foca; /r rola; /gm sussurra ao mestre. */
export function ChatDock({ role }: { role: 'gm' | 'player' }) {
  const chat = useLive((s) => s.chat);
  const send = useLive((s) => s.send);
  const focusNonce = useUi((s) => s.chatFocusNonce);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  const [unread, setUnread] = useState(0);
  const end = useRef<HTMLLIElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const seen = useRef(chat.length);
  const [size, setSize] = useState(readSize);
  const drag = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
    if (!open && chat.length > seen.current) setUnread((n) => n + (chat.length - seen.current));
    seen.current = chat.length;
  }, [chat.length]); // eslint-disable-line
  useEffect(() => {
    if (focusNonce === 0) return;
    setOpen(true);
    setUnread(0);
    setTimeout(() => input.current?.focus(), 0);
  }, [focusNonce]);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    (event.currentTarget as HTMLDivElement).setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, w: size.w, h: size.h };
  };
  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // O chat está no canto inferior esquerdo: puxar para a direita alarga, puxar para cima aumenta a altura.
    setSize(clampSize(d.w + (event.clientX - d.x), d.h - (event.clientY - d.y)));
  };
  const endResize = () => {
    if (!drag.current) return;
    drag.current = null;
    try { localStorage.setItem(SIZE_KEY, JSON.stringify(size)); } catch { /* ignora */ }
  };
  const resetSize = () => {
    setSize(DEFAULT_SIZE);
    try { localStorage.removeItem(SIZE_KEY); } catch { /* ignora */ }
  };

  const submit = async () => {
    const parsed = parseChatInput(text, role);
    if (!parsed.ok) return setError(parsed.error);
    setError(null);
    if (await send(parsed.command)) setText('');
  };

  return (
    <section className={`chat-dock${open ? '' : ' collapsed'}`} aria-label="Conversa e dados" style={open ? ({ '--chat-w': `${size.w}px` } as React.CSSProperties) : undefined}>
      {open && (
        <div
          className="chat-resize"
          role="separator"
          aria-label="Puxar para mudar o tamanho da conversa (duplo clique repõe)"
          title="Puxa para mudar o tamanho · duplo clique repõe"
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onDoubleClick={resetSize}
        />
      )}
      <button
        type="button"
        className="chat-toggle"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setUnread(0);
        }}
      >
        <Icon name="chat" size={16} />
        <span>Conversa</span>
        {!open && unread > 0 && <span className="badge">{unread}</span>}
      </button>
      {open && (
        <>
          <ul className="messages" aria-live="polite" style={{ height: size.h, maxHeight: size.h }}>
            {chat.length === 0 && <li className="muted small pad">Ainda não há mensagens. Escreve ou rola um dado.</li>}
            {chat.map((message) => (
              <Message key={message.id} message={message} />
            ))}
            <li ref={end} aria-hidden="true" />
          </ul>
          <div className="chat-input">
            <input
              ref={input}
              aria-label="Mensagem ou comando"
              placeholder="Mensagem ou comando"
              value={text}
              maxLength={1000}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit();
                if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
              }}
            />
            <button type="button" className="btn primary" disabled={!text.trim()} onClick={() => void submit()}>
              Enviar
            </button>
          </div>
          <p className="help chat-hint">{role === 'gm' ? '/r 2d6+3 rola · /gr 1d20 rola em segredo' : '/r 2d6+3 rola · /gm só para o mestre'}</p>
          {error && (
            <p className="help error-text" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
