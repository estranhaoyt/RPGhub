import { useMemo } from 'react';
import { navFor } from '../../core/sections/registry';
import { audienceOf } from '../../core/sections/audience';
import type { JsonObject } from '../../core/lib/path';
import { ActiveView } from '../shell/Page';
import { Icon } from '../shell/Icon';
import { useUi } from '../shell/ui';
import { TokenConfig } from './TokenConfig';

/** A campanha dentro da mesa: escolhes a secção e edita-la sem sair do mapa. */
export function CampaignPanel({ doc }: { doc: JsonObject }) {
  const navId = useUi((s) => s.campaignNav);
  const setNav = useUi((s) => s.setCampaignNav);
  const items = useMemo(() => navFor('campaign', doc).filter((n) => n.id !== 'meta' && n.id !== 'live' && !('hidden' in n && n.hidden)), [doc]);
  const focusNpc = useUi((s) => s.focusNpc);
  const setFocusNpc = useUi((s) => s.setFocusNpc);
  const current = items.find((n) => n.id === navId) ?? items[0];
  if (!current) return <p className="muted">Esta campanha ainda não tem secções.</p>;
  const groups = [
    { title: 'Mundo (os jogadores conhecem)', gm: false },
    { title: 'Segredos (só tu vês)', gm: true },
  ];
  return (
    <div className="campaign-panel">
      {focusNpc && (
        <section className="dock-section" aria-label="Token do personagem">
          <h3>Token no mapa <button type="button" className="link-btn" onClick={() => setFocusNpc(null)}>fechar</button></h3>
          <p className="help">Imagem, cor e forma do token configuram-se aqui, na página do personagem.</p>
          <TokenConfig tokenId={focusNpc.tokenId} />
        </section>
      )}
      <label className="field campaign-section">
        <select aria-label="Secção da campanha" value={current.id} onChange={(e) => setNav(e.target.value)}>
          {groups.map((g) => (
            <optgroup key={g.title} label={g.title}>
              {items.filter((n) => (audienceOf('campaign', n, doc) === 'gm') === g.gm).map((n) => (
                <option key={n.id} value={n.id}>{n.label}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className="help"><Icon name={audienceOf('campaign', current, doc) === 'gm' ? 'lock' : 'users'} size={12} /> {audienceOf('campaign', current, doc) === 'gm' ? 'Só tu vês esta secção.' : 'Os jogadores conhecem esta secção.'} As alterações guardam-se com o botão Guardar.</p>
      <ActiveView nav={current} />
    </div>
  );
}
