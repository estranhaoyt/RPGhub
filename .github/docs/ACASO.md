# Tabelas de acaso (Wild/Chaos Magic)

No editor do sistema (**Regras › Editar as regras… › Tabelas de acaso**; o painel "Tabelas de acaso" da mesa permite rolar e ligar/desligar o disparo) crias tabelas de intervalos. O filtro "Só nas rolagens de" liga-se a entradas concretas do sistema (magias, perícias, atributos, itens): a tabela só dispara quando a rolagem vem dessa entrada:

| De | Até | Resultado |
|----|-----|-----------|
| 1  | 50  | Nada acontece |
| 51 | 90  | Bola de fogo centrada em ti |
| 91 | 100 | Explosão arcana |

- **Dado da tabela:** `1d100` por omissão (aceita `1d20`, `2d6`…).
- **Corresponde a:** liga o intervalo a uma magia, item ou criatura do sistema (o nome aparece no resultado).
- **Dispara sozinha?**
  - *Com uma chance (%)*: depois de cada rolagem de um jogador há essa chance de rolar a tabela.
  - *Dado natural*: dispara quando o dado (por omissão o d20) mostra certas faces (`1`, `1, 20`, `5-6`).
  - *Só nas rolagens com este nome*: limita o disparo (ex.: «Magia»).
- **Resultado só para o mestre:** a mensagem não vai aos jogadores.
- No painel **Tabelas de acaso** da mesa vês os avisos (buracos, valores repetidos), rolas à mão e ligas/desligas o disparo.

Código: `src/core/table/chance.ts` (puro, com testes), comandos `chance.sync` e `chance.roll` no reducer.
