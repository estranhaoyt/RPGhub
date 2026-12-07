import { useEffect, useMemo, useRef, useState } from 'react';
import { serialize, type ParseFailure } from '../../core/format/serialize';
import { useApp } from '../state/app';

function offsetOf(text: string, line: number, column: number): number {
  const lines = text.split('\n');
  let offset = 0;
  for (let i = 0; i < Math.min(line - 1, lines.length); i++) offset += lines[i]!.length + 1;
  return Math.min(offset + Math.max(column - 1, 0), text.length);
}

/** Edição direta do JSON, para utilizadores avançados. "Aplicar" valida a sintaxe antes de substituir os dados. */
export function RawEditor() {
  const current = useApp((s) => s.current)!;
  const applyRaw = useApp((s) => s.applyRaw);
  const setRawPending = useApp((s) => s.setRawPending);
  const toast = useApp((s) => s.toast);
  const canonical = useMemo(() => (current.doc ? serialize(current.doc) : current.savedText), [current.doc, current.savedText]);
  const [text, setText] = useState(canonical);
  const [error, setError] = useState<ParseFailure | null>(current.parseError);
  const area = useRef<HTMLTextAreaElement>(null);
  const pending = text !== canonical;

  // Se os dados mudarem por outra via (ex.: cópia de segurança carregada) e não há edição por aplicar, acompanha.
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  useEffect(() => {
    if (!pendingRef.current) setText(canonical);
  }, [canonical]);
  useEffect(() => {
    setRawPending(pending);
    return () => setRawPending(false);
  }, [pending, setRawPending]);

  const apply = () => {
    const result = applyRaw(text);
    if (result.ok) {
      setText(result.canonical); // o JSON aplicado passa a ser o texto de referência, qualquer que fosse a formatação
      setError(null);
      toast('success', 'Dados aplicados. Guarda para os escrever no ficheiro.');
    } else {
      setError(result.error);
    }
  };
  const goToError = () => {
    if (!error?.line || !area.current) return;
    const at = offsetOf(text, error.line, error.column ?? 1);
    area.current.focus();
    area.current.setSelectionRange(at, at);
    const lineHeight = 20;
    area.current.scrollTop = Math.max(0, (error.line - 4) * lineHeight);
  };

  return (
    <section className="pane raw">
      <h2>Dados brutos</h2>
      <p className="help">É o conteúdo exato do ficheiro (JSON). Campos que a aplicação não conhece são preservados. Depois de editar, usa «Aplicar» para validar e passar as alterações aos formulários.</p>
      {error && (
        <div className="note warn" role="alert">
          <p>
            {error.message}
            {error.line ? ` (linha ${error.line}${error.column ? `, coluna ${error.column}` : ''})` : ''}
          </p>
          {error.line && (
            <button type="button" className="btn small" onClick={goToError}>
              Ir para o erro
            </button>
          )}
        </div>
      )}
      <textarea ref={area} className="raw-text" spellCheck={false} aria-label="Conteúdo do ficheiro em JSON" value={text} readOnly={current.readOnly} onChange={(e) => setText(e.target.value)} />
      <div className="raw-actions">
        <button type="button" className="btn primary" disabled={!pending || current.readOnly} onClick={apply}>
          Aplicar alterações
        </button>
        <button type="button" className="btn" disabled={!pending} onClick={() => { setText(canonical); setError(null); }}>
          Descartar alterações
        </button>
        {pending && <span className="muted small">Alterações por aplicar</span>}
      </div>
    </section>
  );
}
