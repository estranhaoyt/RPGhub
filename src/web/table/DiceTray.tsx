import { useEffect, useState } from 'react';
import { useLive } from '../live/store';
import { Icon } from '../shell/Icon';
import { useUi } from '../shell/ui';

const FACES = [4, 6, 8, 10, 12, 20, 100] as const;

/** Expressão que o botão envia (ex.: 2d6+3). Pura: testada à parte. */
export function trayExpression(count: number, faces: number, modifier: number): string {
  return `${count}d${faces}${modifier > 0 ? `+${modifier}` : modifier < 0 ? String(modifier) : ''}`;
}

function Stepper({ label, value, onChange, min, max, format }: { label: string; value: number; onChange(v: number): void; min: number; max: number; format?(v: number): string }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Menos ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span aria-live="polite">
        <small>{label}</small>
        <b>{format ? format(value) : value}</b>
      </span>
      <button type="button" aria-label={`Mais ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

/**
 * Barra de dados ao fundo, ao centro. Teclas 1–7 rolam d4…d100 (fora dos campos de texto).
 * «Privado» envia a rolagem só ao mestre (para o mestre: rolagem secreta).
 */
export function DiceTray({ role }: { role: 'gm' | 'player' }) {
  const send = useLive((s) => s.send);
  const [count, setCount] = useState(1);
  const [modifier, setModifier] = useState(0);
  const secret = useUi((s) => s.secretRolls);
  const setSecret = useUi((s) => s.setSecret);
  const open = useUi((s) => s.diceOpen);
  const setOpen = useUi((s) => s.setDiceOpen);

  const roll = (faces: number) => void send({ type: 'dice.roll', expr: trayExpression(count, faces, modifier), ...(secret ? { to: 'gm' as const } : {}) });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!useUi.getState().tableVisible || !useUi.getState().diceOpen) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const n = Number(event.key);
      if (n >= 1 && n <= FACES.length) {
        event.preventDefault();
        void useLive.getState().send({ type: 'dice.roll', expr: trayExpression(count, FACES[n - 1]!, modifier), ...(secret ? { to: 'gm' as const } : {}) });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count, modifier, secret]);

  if (!open)
    return (
      <button type="button" className="dice-open" aria-expanded={false} onClick={() => setOpen(true)} title="Abrir todos os dados para rolagens livres">
        <Icon name="dice" size={18} /> Dados livres
      </button>
    );

  return (
    <div className="dice-tray" role="group" aria-label="Rolar dados">
      <button type="button" className="icon-btn" aria-label="Fechar dados livres" onClick={() => setOpen(false)}>
        <Icon name="x" size={14} />
      </button>
      <Stepper label="Dados" value={count} min={1} max={10} onChange={setCount} />
      <div className="dice-row">
        {FACES.map((faces, i) => (
          <button key={faces} type="button" className={`die d${faces}`} title={`${trayExpression(count, faces, modifier)} (tecla ${i + 1})`} aria-label={`Rolar ${trayExpression(count, faces, modifier)}`} onClick={() => roll(faces)}>
            <span>d{faces}</span>
          </button>
        ))}
      </div>
      <Stepper label="Bónus" value={modifier} min={-20} max={20} onChange={setModifier} format={(v) => (v > 0 ? `+${v}` : String(v))} />
      <button type="button" className={`secret-toggle${secret ? ' on' : ''}`} aria-pressed={secret} title={role === 'gm' ? 'Rolagem secreta: só tu a vês' : 'Rolagem privada: só o mestre a vê'} onClick={() => setSecret(!secret)}>
        <Icon name="lock" size={16} />
        <span>{role === 'gm' ? 'Secreto' : 'Privado'}</span>
      </button>
    </div>
  );
}
