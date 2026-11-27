import { useState } from 'react';
import { Icon } from '../shell/Icon';

interface UpdateInfo { error?: string; available?: boolean; current?: string; latest?: string; asset?: unknown }
interface UpdateBridge {
  check(): Promise<UpdateInfo>;
  install(): Promise<{ error?: string; restarting?: boolean }>;
  openPage(): Promise<void>;
  onProgress(cb: (pct: number) => void): void;
}
const bridge = (): UpdateBridge | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { rpgUpdate?: UpdateBridge }).rpgUpdate);

/** «Procurar atualizações» (só no programa de ambiente de trabalho): vê a última versão no GitHub e instala-a. */
export function UpdateButton() {
  const b = bridge();
  const [text, setText] = useState('');
  const [found, setFound] = useState<UpdateInfo | null>(null);
  const [busy, setBusy] = useState(false);
  if (!b) return null;
  const check = async () => {
    setBusy(true); setText('A procurar…'); setFound(null);
    const r = await b.check();
    setBusy(false);
    if (r.error) setText(r.error);
    else if (r.available) { setFound(r); setText(`Versão nova: ${r.latest} (tens a ${r.current}).`); }
    else setText(`Já tens a versão mais recente (${r.current}).`);
  };
  const install = async () => {
    setBusy(true);
    b.onProgress((p) => setText(`A descarregar… ${p}%`));
    const r = await b.install();
    setBusy(false);
    setText(r.error ?? (r.restarting ? 'Pronto! A reiniciar com a versão nova…' : 'Descarregado: abre o ficheiro novo na pasta.'));
  };
  return (
    <div className="update-box">
      <button type="button" className="folder-change" disabled={busy} onClick={() => void check()}><Icon name="save" size={15} /> Procurar atualizações</button>
      {text && <small role="status">{text}</small>}
      {found?.asset ? <button type="button" className="button-solid" disabled={busy} onClick={() => void install()}>Atualizar agora</button> : null}
      {found && !found.asset ? <button type="button" className="button-outline" onClick={() => void b.openPage()}>Abrir página da versão</button> : null}
    </div>
  );
}
