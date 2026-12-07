import { itemsOf } from '../../core/sections/registry';
import type { NavItem } from '../../core/sections/types';
import { useEditorContext } from '../context';
import { Icon } from '../shell/Icon';
import { useApp } from '../state/app';

const HINTS: Record<string, string> = {
  rules: 'Como se joga: regras, tabelas e procedimentos.',
  houseRules: 'Ajustes e variantes da tua mesa.',
  categories: 'Os tipos de coisas que existem: Armas, Classes, Magias…',
  gmNotes: 'Lembretes só para ti.',
};

/** Porta de entrada do sistema: o que já tem e o que podes acrescentar, sem falar em ficheiros nem identificadores. */
export function SystemOverview({ nav }: { nav: readonly NavItem[] }) {
  const { doc } = useEditorContext();
  const goTo = useApp((s) => s.goTo);
  const cards = nav.filter((n) => n.id !== 'meta' && n.id !== 'live');
  const meta = (doc.meta ?? {}) as Record<string, unknown>;
  return (
    <section className="sys-overview" aria-label="Resumo do sistema">
      <header className="sys-hero">
        <p className="sys-kicker">O TEU SISTEMA DE JOGO</p>
        <h2>{typeof meta.name === 'string' && meta.name ? meta.name : 'Sistema sem nome'}</h2>
        <p className="sys-lead">Aqui defines as regras do jogo: que atributos e perícias existem, que dados se rolam em cada teste, que armas e magias há. As campanhas que usam este sistema ficam com tudo isto à mão na mesa.</p>
      </header>
      <ul className="sys-cards">
        {cards.map((n) => {
          const count = n.type === 'collection' ? itemsOf(doc, n.section).length : null;
          return (
            <li key={n.id}>
              <button type="button" className="sys-card" onClick={() => goTo(n.id)}>
                <span className="sys-card-title">{n.label}</span>
                <span className="sys-card-hint">{HINTS[n.id] ?? (n.type === 'collection' ? `Lista de ${n.label.toLowerCase()} que os jogadores podem usar.` : '')}</span>
                <span className="sys-card-foot">
                  {count !== null && <b>{count}</b>}
                  <span>{count === 0 ? 'Começar' : 'Abrir'} <Icon name="chevron" size={12} /></span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="sys-tip">Dica: para os testes funcionarem com um só clique («rolar Atletismo»), abre uma categoria de Atributos ou Perícias e escolhe o dado de cada entrada.</p>
    </section>
  );
}
