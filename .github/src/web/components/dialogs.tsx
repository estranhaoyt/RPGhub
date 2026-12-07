import { useEffect, useState, type FormEvent } from 'react';
import type { BackupInfo } from '../../core/format/summary';
import { KIND_LABEL, type FileKind } from '../../core/model/common';
import { api } from '../api/client';
import { isDirty, useApp } from '../state/app';
import { Dialog } from './ui';

export function NewFileDialog({ kind, onClose }: { kind: FileKind; onClose(): void }) {
  const workspace = useApp((s) => s.workspace);
  const createFile = useApp((s) => s.createFile);
  const [name, setName] = useState('');
  const [systemFilename, setSystemFilename] = useState('');
  const systems = (workspace?.systems ?? []).filter((c) => c.docId);
  const label = KIND_LABEL[kind];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    onClose();
    void createFile(kind, { name, ...(systemFilename ? { systemFilename } : {}) });
  };

  return (
    <Dialog title={label.new} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="new-name">Nome {label.of}</label>
          <input id="new-name" autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {kind === 'campaign' && (
          <div className="field">
            <label htmlFor="new-system">Sistema de referência</label>
            <select id="new-system" value={systemFilename} onChange={(e) => setSystemFilename(e.target.value)}>
              <option value="">Sem sistema (podes associar depois)</option>
              {systems.map((c) => (
                <option key={c.filename} value={c.filename}>
                  {c.name ?? c.filename}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            Criar {label.singular}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function SaveAsDialog({ onClose }: { onClose(): void }) {
  const current = useApp((s) => s.current);
  const saveAs = useApp((s) => s.saveAs);
  const meta = current?.doc && typeof current.doc.meta === 'object' && current.doc.meta ? (current.doc.meta as Record<string, unknown>) : {};
  const [name, setName] = useState(`${typeof meta.name === 'string' ? meta.name : ''} (cópia)`);
  if (!current) return null;
  const isSystem = current.kind === 'system';
  return (
    <Dialog title="Guardar como" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onClose();
          void saveAs(name);
        }}
      >
        <p className="help">
          Cria um novo ficheiro com uma identidade própria; o original fica como está.
          {isSystem ? ' As campanhas que existem continuam associadas ao sistema original.' : ' A cópia mantém o sistema de referência.'}
        </p>
        <div className="field">
          <label htmlFor="saveas-name">Nome da cópia</label>
          <input id="saveas-name" autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            Guardar cópia
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function BackupsDialog({ onClose }: { onClose(): void }) {
  const current = useApp((s) => s.current);
  const loadBackup = useApp((s) => s.loadBackup);
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!current) return;
    api.backups(current.kind, current.filename).then((r) => setBackups(r.backups), (e: Error) => setError(e.message));
  }, [current?.kind, current?.filename]);
  return (
    <Dialog title="Cópias de segurança" onClose={onClose}>
      <p className="help">Cada vez que guardas, a versão anterior é copiada para a pasta .backups (as 20 mais recentes de cada ficheiro). Carregar uma cópia não altera o ficheiro até guardares.</p>
      {error && <p className="note warn">{error}</p>}
      {backups === null && !error && <p className="muted">A carregar…</p>}
      {backups?.length === 0 && <p className="muted">Ainda não há cópias: só são criadas quando um ficheiro existente é substituído.</p>}
      <ul className="backups">
        {backups?.map((b) => (
          <li key={b.id}>
            <span>{new Date(b.createdAt).toLocaleString('pt-PT')}</span>
            <span className="muted small">{(b.size / 1024).toFixed(1)} kB</span>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                if (isDirty(useApp.getState().current) && !window.confirm('Carregar esta cópia substitui as alterações que tens no editor. Continuar?')) return;
                onClose();
                void loadBackup(b.id);
              }}
            >
              Carregar no editor
            </button>
          </li>
        ))}
      </ul>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Fechar
        </button>
      </div>
    </Dialog>
  );
}
