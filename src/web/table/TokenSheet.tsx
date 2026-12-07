import { useRef, useState } from 'react';
import { addCharacterToCampaign, parseCharacterFile } from '../../core/characterfile';
import type { JsonObject } from '../../core/lib/path';
import { GM_OWNER } from '../../core/table/types';
import type { Token } from '../../core/table/types';
import { findSystem } from '../state/packages';
import { useLive } from '../live/store';
import { useApp } from '../state/app';
import { useUi } from '../shell/ui';

/** Ficha do token (NPC ou personagem) sem precisar de criar um jogador: fica do mestre, que a abre e rola por ela. */
export function TokenSheet({ token }: { token: Token }) {
  const sheets = useLive((s) => s.sheets);
  const send = useLive((s) => s.send);
  const doc = useApp((s) => s.current?.doc) as JsonObject | undefined;
  const updateDoc = useApp((s) => s.updateDoc);
  const [problems, setProblems] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const sheet = token.characterId ? sheets.find((x) => x.characterId === token.characterId) : undefined;
  const open = () => { if (!sheet) return; useUi.getState().setFocusCharacter(sheet.characterId); useUi.getState().setPanel('sheet'); };
  const inCampaign = token.characterId && Array.isArray(doc?.characters) ? (doc!.characters as JsonObject[]).find((c) => c.id === token.characterId) : undefined;

  const activate = () => {
    if (!inCampaign || !token.characterId) return;
    void send({ type: 'sheet.assign', characterId: token.characterId, playerId: GM_OWNER, character: inCampaign });
  };
  const importFile = async (f: File) => {
    setProblems([]);
    try {
      if (!doc) return setProblems(['Abre a campanha primeiro.']);
      const parsed = parseCharacterFile(JSON.parse(await f.text()));
      if ('error' in parsed) return setProblems([`Isto não é uma ficha válida: ${parsed.error}`]);
      const systemId = (doc.systemRef as JsonObject | undefined)?.id;
      const sys = typeof systemId === 'string' ? await findSystem(systemId) : null;
      if (!sys) return setProblems(['O sistema desta campanha não está disponível para validar a ficha.']);
      const result = addCharacterToCampaign(doc, parsed.file, sys.doc);
      if ('problems' in result) return setProblems(result.problems);
      const character: JsonObject = { ...result.character, player: '' };
      updateDoc((d) => ({ ...d, characters: [...((d.characters as JsonObject[]) ?? []), character] }));
      void send({ type: 'sheet.assign', characterId: String(character.id), playerId: GM_OWNER, character, ...(token.npcId ? { npcId: token.npcId } : {}) });
    } catch (e) { setProblems([`Não foi possível importar: ${(e as Error).message}`]); }
  };

  return (
    <div className="token-sheet">
      <h4 className="token-group">Ficha</h4>
      {sheet ? (
        <div className="row-actions">
          <button type="button" className="btn small primary" onClick={open}>Abrir ficha completa</button>
          {sheet.playerId === GM_OWNER && <button type="button" className="btn small" onClick={() => void send({ type: 'sheet.unassign', characterId: sheet.characterId })}>Tirar ficha</button>}
        </div>
      ) : (
        <>
          <p className="help">Sem ficha na mesa. Não é preciso criar um jogador: a ficha fica contigo.</p>
          <div className="row-actions">
            {inCampaign && <button type="button" className="btn small primary" onClick={activate}>Usar a ficha da campanha</button>}
            <button type="button" className="btn small" onClick={() => file.current?.click()}>Importar ficha (.json)</button>
            <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
          </div>
        </>
      )}
      {problems.length > 0 && <div className="note error" role="alert">{problems.map((m, i) => <p key={i}>{m}</p>)}</div>}
    </div>
  );
}
