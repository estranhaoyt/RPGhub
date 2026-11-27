import { useEffect, useState } from 'react';
import { useApp } from '../state/app';

/** Campo que só envia a alteração quando se sai dele (evita um comando por tecla). */
export function CommitInput({ label, value, onCommit, type = 'text', ...rest }: { label: string; value: string; onCommit(value: string): void; type?: string } & Record<string, unknown>) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="field">
      <label>
        {label}
        <input {...rest} type={type} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text !== value && onCommit(text)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      </label>
    </div>
  );
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    useApp.getState().toast('success', 'Link copiado.');
  } catch {
    window.prompt('Copia o link (Ctrl+C):', text);
  }
}

/** Escreve-se a dizer quem, o que e quando; igual para o mestre e para os jogadores. */
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
