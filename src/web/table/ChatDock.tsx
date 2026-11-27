import { useEffect, useRef, useState } from 'react';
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

  const submit = async () => {
    const parsed = parseChatInput(text, role);
    if (!parsed.ok) return setError(parsed.error);
    setError(null);
    if (await send(parsed.command)) setText('');
  };

  return (
    <section className={`chat-dock${open ? '' : ' collapsed'}`} aria-label="Conversa e dados">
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
          <ul className="messages" aria-live="polite">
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
