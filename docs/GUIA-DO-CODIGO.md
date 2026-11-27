# Guia do código: que ficheiro faz o quê

Para editares à tua maneira. Os caminhos são relativos à pasta `rpg-gestor/`.

## 0. A ideia geral (3 camadas)

```
Janela do programa (Electron)  →  mostra a interface (React)  ←→  servidor local (Node)  →  ficheiros JSON
        electron/                        src/web/                      src/server/            systems/ campaigns/ tables/ assets/
                                   ambos usam: src/core/ (regras e formatos, sem ecrã nem disco)
```
- **Os jogadores** abrem a mesma interface no browser, com o link do convite. O servidor é o árbitro: valida tudo e só lhes envia o que podem ver.
- **Para mudar o aspeto:** `src/web/styles/`. **Para mudar o que aparece/onde:** `src/web/shell` e `src/web/table`. **Para mudar regras da mesa ou o formato dos ficheiros:** `src/core`.

## 1. Como editar e ver o resultado

| Quero… | Comando |
|---|---|
| Ver alterações ao vivo enquanto edito | `npm run dev` (o endereço do mestre aparece no terminal) |
| Correr como programa, sem empacotar | `npm run desktop` |
| Gerar o `.exe` | `npm run dist:win` (sai em `release/`) |
| Verificar que nada partiu | `npm test` e `npm run typecheck` |

## 2. Programa de desktop: `electron/`

| Ficheiro | O que faz | Edita para… |
|---|---|---|
| `electron/main.mjs` | Arranca o servidor dentro do programa, cria a janela (tamanho, título, ecrã inteiro com F11), bloqueia links externos, pergunta antes de sair com alterações por guardar, guarda a pasta escolhida em `settings.json`. | Mudar tamanho/título da janela, comportamento ao sair. |
| `electron/preload.cjs` | Ponte segura: só expõe 4 ações à interface (abrir pasta, mudar pasta, ecrã inteiro, sair). | Acrescentar uma ação do sistema operativo. Tem de ser também registada no `main.mjs` (`ipcMain.handle`) e em `src/web/desktop.ts`. |
| `package.json` → `"build"` | Nome do programa, ícone, alvos do Windows (portátil + instalador). | Mudar nome (`productName`) ou formato do instalador. |
| `build/icon.png` | Ícone da aplicação. | Trocar por outro PNG de 512×512. |
| `iniciar.bat` | Atalho Windows: instala, compila e abre o programa. | — |

## 3. Interface: `src/web/`

### 3.1 O casco (barra de topo, menus, páginas) — `src/web/shell/`
| Ficheiro | O que faz |
|---|---|
| `Shell.tsx` | **O ecrã da aplicação com um ficheiro aberto.** Junta a barra de topo, a mesa (sempre montada, escondida quando estás numa página) e as páginas de edição. Aqui ficam os atalhos (Ctrl+S, Esc volta à mesa), o interruptor «Aceitar jogadores» e a execução de cada comando dos menus (`command()`). |
| `menus.ts` | **Define os menus do topo** (Mesa, Para todos, Só o mestre, Sistema, Ficheiro) e o que cada opção faz. **É aqui que acrescentas, tiras ou renomeias opções de menu.** Não tem desenho, só dados. |
| `TopBar.tsx` | O desenho dos menus e o comportamento de passar o rato (abre ao entrar, fecha 220 ms depois de sair; também abre com clique e teclado). O atraso está na constante `CLOSE_DELAY_MS`. |
| `Page.tsx` | Páginas de edição: o que mostra cada secção (`ActiveView`), a pesquisa «Pesquisar em tudo» e a barra de erros/avisos em baixo. |
| `ui.ts` | Pequeno estado só visual: painel do mestre aberto, «ver como jogador», ferramenta ativa (régua), se a mesa está visível. |
| `Icon.tsx` | Todos os ícones (desenhos SVG). Para um ícone novo, acrescenta uma linha em `PATHS`. |

### 3.2 A mesa — `src/web/table/` e `src/web/live/`
| Ficheiro | O que faz |
|---|---|
| `table/TableStage.tsx` | **A mesa completa**, igual para mestre e jogadores (muda o parâmetro `role`). Põe o mapa a ecrã inteiro e posiciona por cima: cenas, jogadores, conversa, dados, régua. Também abre a mesa automaticamente e trata das teclas (Enter, M, V, Esc, Ctrl+K). |
| `table/GmDock.tsx` | **Tudo o que é só do mestre**: o trilho violeta e os 4 painéis (Cenas e mapas, Tokens, Jogadores e convites, Consulta rápida). |
| `table/ChatDock.tsx` | Conversa (canto inferior esquerdo) e o aspeto de cada mensagem. |
| `table/DiceTray.tsx` | Barra de dados: botões d4–d100, quantidade, bónus, «Secreto/Privado», teclas 1–7. A função `trayExpression` monta `2d6+3`. |
| `table/RollBanner.tsx` | O resultado grande no centro do ecrã durante 4,5 s (`4500` no ficheiro). |
| `table/Roster.tsx` | Quem está ligado (canto superior direito). |
| `table/SceneBar.tsx` | Separadores de cenas e o olho «mostrar aos jogadores». |
| `table/TokenMenu.tsx` | Menu de clique direito num token (esconder, duplicar, maior, menor, remover). |
| `table/util.tsx` | Utilitários partilhados (copiar link, campo que só envia ao sair dele). |
| `live/MapView.tsx` | **O mapa**: desenha imagem, grelha e tokens; zoom com a roda; arrastar o fundo; arrastar tokens; régua; clique direito. |
| `live/geometry.ts` | Contas do mapa (enquadrar, zoom, alinhar à grelha, tamanho dos tokens). |
| `live/store.ts` | Ligação em tempo real ao servidor (eventos) e administração do mestre (abrir/fechar mesa, convites, rede). |
| `live/events.ts` | Aplica cada mensagem do servidor ao estado local. |
| `live/PlayerApp.tsx` | O que os jogadores veem: entra pelo convite, mostra barra fina + a mesma `TableStage` em modo jogador. |
| `live/image.ts` | Lê e prepara a imagem do mapa antes de a enviar. |

### 3.3 Ecrã inicial, formulários e ficheiros — `src/web/components/` e raiz
| Ficheiro | O que faz |
|---|---|
| `App.tsx` | Decide o ecrã: jogador (`/join`, `/play`), ou mestre (ecrã inicial sem ficheiro, `Shell` com ficheiro aberto). |
| `components/Launcher.tsx` | **Ecrã inicial**: «Continuar a jogar», listas de campanhas e sistemas, apagar, importar. |
| `components/views.tsx` | Páginas de lista/detalhe (personagens, NPCs…), formulários simples e «Gerir categorias». |
| `components/fields.tsx` | Cada tipo de campo dos formulários (texto, número, lista, referência ao sistema, etc.). |
| `components/dialogs.tsx` | Diálogos: novo ficheiro, guardar como, cópias de segurança. |
| `components/RawEditor.tsx` | Editor do JSON bruto. |
| `components/ui.tsx` | Diálogo base e avisos que aparecem no topo. |
| `state/app.ts` | **O cérebro do ficheiro aberto**: abrir, guardar, guardar como, exportar, importar, apagar, editar sistema/voltar à campanha, avisos. |
| `api/client.ts` | Todos os pedidos da interface ao servidor. |
| `desktop.ts` | Deteta se estás no programa (para mostrar «Ecrã inteiro», «Sair», «Mudar pasta»). |
| `context.ts` | Passa o documento aberto aos formulários. |

### 3.4 Aspeto (cores, tamanhos) — `src/web/styles/`
| Ficheiro | O que controla |
|---|---|
| `base.css` | **Cores e tema** (variáveis no topo: `--accent` amarelo, `--all` verde, `--gm` violeta, `--bg`…), botões, campos, interruptor, avisos, diálogos. **Muda as variáveis `:root` e o programa todo muda de cor.** |
| `shell.css` | Barra de topo, menus e dropdowns, ecrã inicial. |
| `table.css` | A mesa: tecido, tokens, conversa, dados, resultado grande, trilho e painéis do mestre. A cor do tecido está em `.stage-map`. |
| `pages.css` | Páginas de edição (listas, formulários, barra de erros). |
| `styles.css` | Só importa os quatro acima. |

## 4. Regras e formatos: `src/core/` (não mexe em ecrã nem disco)

| Ficheiro | O que faz |
|---|---|
| `sections/audience.ts` | **Define o que é «Para todos» e o que é «Só o mestre»**, em dois quadros no topo (`CAMPAIGN_AUDIENCE`, `SYSTEM_AUDIENCE`). Muda um item de lado aqui. Na dúvida, é «só mestre». |
| `sections/registry.ts` | **Descreve os campos de cada secção** (personagens, NPCs, quests…). Acrescentar um campo a um formulário é uma linha aqui. Também define a ordem do menu da campanha (`campaignNav`). |
| `sections/types.ts` | Tipos dos descritores de campos. |
| `model/campaign.ts`, `system.ts`, `common.ts` | O formato exato dos ficheiros de campanha e sistema (validação). |
| `format/*` | Gravar JSON de forma estável, migrar versões antigas, nomes de ficheiro, resumo para o ecrã inicial. |
| `validation/*` | Erros e avisos (ids repetidos, referências a entradas que já não existem). |
| `doc/*` | Criar, abrir, pesquisar e copiar documentos. |
| `table/types.ts` | Tipos da mesa: token, cena, mensagem, comandos. |
| `table/reducer.ts` | **As regras da mesa e permissões**: quem pode mover o quê, limites (50 cenas, 300 tokens…). |
| `table/dice.ts` | Os dados (`2d6+3`, `4d6dl1`, `2d20kh1`). |
| `table/chat.ts` | Interpreta o que escreves (`/r`, `/gr`, `/gm`, `/clear`). |
| `table/schema.ts` | Validação dos comandos recebidos. |

## 5. Servidor: `src/server/` (ficheiros, segurança, tempo real)

| Ficheiro | O que faz |
|---|---|
| `main.ts` | Arranca o servidor (`startServer`); serve a interface; porta 5177 (ou `PORT`). |
| `app.ts` / `api.ts` | Todas as rotas (ficheiros, mesa, convites, mapas). |
| `live.ts` | Tempo real com os jogadores (eventos), presença, e o filtro do que cada um vê. |
| `auth.ts`, `invites.ts` | Quem é o mestre (segredo + máquina local) e os convites dos jogadores. |
| `fileStore.ts`, `atomic.ts` | Ler/gravar ficheiros com segurança: gravação atómica, cópias, reciclagem. |
| `tableStore.ts` | Guarda o estado da mesa em `tables/`. |
| `assets.ts` | Imagens de mapa (validadas, sem SVG). |
| `config.ts` | Pasta dos ficheiros (por omissão `~/RPG-Gestor`). |
| `legacy.ts`, `summary.ts`, `devApi.ts` | Migração de pastas antigas, resumos, modo `npm run dev`. |

## 6. Receitas rápidas

| Quero… | Onde |
|---|---|
| Mudar as cores (amarelo, verde, violeta) | `styles/base.css` → `:root` |
| Mudar a cor do tecido da mesa | `styles/table.css` → `.stage-map` |
| Tornar os dados maiores | `styles/table.css` → `.die` (`width`/`height`) |
| Acrescentar/mover uma opção de menu | `shell/menus.ts` (+ se for ação nova, um `case` em `Shell.tsx` → `command()`) |
| Passar «Locais» de «Para todos» para «Só o mestre» | `core/sections/audience.ts` → `CAMPAIGN_AUDIENCE` |
| Acrescentar um campo à ficha de personagem | `core/sections/registry.ts` → secção `characters` |
| Mudar os dados rápidos (d4…d100) | `table/DiceTray.tsx` → `FACES` (as teclas seguem a ordem) |
| Mudar quanto tempo o resultado fica no ecrã | `table/RollBanner.tsx` → `4500` |
| Mudar a largura da conversa | `styles/table.css` → `.chat-dock` |
| Mudar o atraso de fecho dos menus | `shell/TopBar.tsx` → `CLOSE_DELAY_MS` |
| Novo painel do mestre | `shell/ui.ts` (tipo `Panel`), `table/GmDock.tsx` (lista `PANELS` + componente) |
| Novo comando de mesa (nevoeiro, iniciativa) | `core/table/types.ts` + `reducer.ts` (com permissões) + botão na interface |
| Tamanho inicial da janela | `electron/main.mjs` → `createWindow` |

## 7. Os testes (`*.test.ts(x)`)
Ficam ao lado do código. Se mudares um texto da interface, um teste pode falhar porque procura esse texto: corrige o teste. `npm test` diz qual.

## Novidades da ronda 2 e 3 (onde mexer)

| Quero mudar… | Ficheiro |
|---|---|
| Ecrã inicial «Sou o mestre / Sou jogador» | `electron/start.html` (+ `electron/start-preload.cjs`) |
| Como o código de convite é lido/criado | `electron/code.mjs` (teste: `src/core/table/inviteCode.test.ts`) |
| O que o jogador pode fazer na janela (só «sair da mesa») | `electron/player-preload.cjs` |
| Arranque, janelas e entrada na mesa | `electron/main.mjs` |
| Painel do personagem do jogador (resumo, mochila, armas, ficha) | `src/web/table/CharacterPanel.tsx` |
| Atribuir fichas aos jogadores, bloquear/desbloquear | `AssignSheets` em `src/web/table/GmDock.tsx` |
| Sincronizar fichas com a campanha e avisar o mestre | `src/web/table/SheetSync.tsx`, `src/core/table/sheetSync.ts` |
| Dados de cada teste/arma e cálculo do bónus | `src/core/table/rolls.ts`; dados definidos no sistema (campos `dice`, `bonusRef`, `uses`, `testDice`) |
| Dados livres (aba recolhida) | `src/web/table/DiceTray.tsx` |
| Régua vs. mover tokens | `startDrag` e `onKey` em `src/web/live/MapView.tsx` |
| Visual das páginas de edição | fim de `src/web/styles/pages.css` |

## Tema (teu) fundido com as funcionalidades novas
- `src/web/styles/full-text.css` é carregado por último e impede que qualquer tema corte texto com «…».
- O painel do personagem (`.char-dock` em `table.css`) define as suas próprias cores para funcionar em qualquer tema.
- `src/web/shell/appearance.ts`, `WorkspaceSidebar.tsx` e os CSS `atelier/interior/appearance/theme-*` são os do teu zip, sem alterações.

## Entrada dos jogadores (código curto + descoberta)
- `electron/discovery.mjs`: o mestre responde por UDP (porta 5178) e o jogador procura mesas na rede.
- `electron/start.html`: o ecrã «Sou o mestre / Sou jogador». `electron/main.mjs`: `start:discover` e `start:join`.
- `src/server/invites.ts`: cada convite tem `code` (6 caracteres). `src/server/app.ts`: `/live/hello` (público, sem segredos) e `/live/join` (aceita `token` ou `code`, com limite de tentativas falhadas).

## Ronda 4 (tokens, efeitos, campanha na mesa)
| Quero mudar… | Ficheiro |
|---|---|
| Efeitos do mapa (desenho e animações) | `src/web/live/EffectsLayer.tsx` + bloco «Efeitos do mapa» em `styles/table.css` |
| Painel e botões dos efeitos | `src/web/table/EffectsPanel.tsx`; comandos `scene.effects` / `scene.burst` em `core/table/reducer.ts` |
| Imagem, barras e clique nos tokens | `MapView.tsx` (desenho), `reducer.ts` (`barsOf`, `syncBars`), `TableStage.tsx` (`openSheetFor`), `GmDock.tsx` (painel Tokens) |
| Campanha dentro da mesa | `src/web/table/CampaignPanel.tsx`; o encaminhamento está em `onAction` de `shell/Shell.tsx` |
| Bloqueio da ficha na campanha | banner «Concluir e bloquear» em `components/views.tsx` (campo `locked` da personagem) |
| Página inicial do sistema | `src/web/components/SystemOverview.tsx` |
| Nomes dos menus e da barra superior | `shell/menus.ts`; layout de uma linha no fim de `styles/themes-final.css` |
| Temas escuros (Bosque, Arcano, Brasa) | `styles/themes-final.css` (paletas curtas `--d-*`) e `shell/appearance.ts` |

## Ronda 5

| O quê | Onde |
|---|---|
| Cores totalmente personalizáveis (fundo, painéis, texto, principal, complementar) | `src/web/shell/appearance.ts` (`skinTokens`), `TopBar.tsx` (`ThemeControl`), `styles/themes-final.css` + `styles/skin.css` (`data-skin="tokens"`) |
| Legibilidade dos temas escuros, etiquetas do trilho, identidade no topo | `src/web/styles/skin.css` |
| Brasas e cinzas | `src/web/live/EffectsLayer.tsx`, fim de `styles/table.css` |
| Fichas: visibilidade por separador (o dono esconde; o servidor filtra) | `core/table/sheets.ts` (`publicSheet`), `reducer.ts` (`sheet.visibility`, `viewFor.others`) |
| Separadores Resumo/Atributos/Perícias/Armas/Mochila/Ficha, rolls do mestre (secreto ou não) | `src/web/table/CharacterPanel.tsx` |
| Painel «Campanha e fichas» do mestre | `src/web/table/GmDock.tsx` |
| Teclado de código no ecrã | `electron/start.html`, `electron/main.mjs` |

## Ronda 6 (bloqueio total, limites de pontos, saves, movimento)
| Quero mudar… | Ficheiro |
|---|---|
| Estados da ficha: criação / bloqueada (valores livres) / **totalmente bloqueada** | `core/table/types.ts` (`SheetStatus`), `sheets.ts` (`checkPatch`), `reducer.ts` (`sheet.status`); botões em `AssignSheets` (`table/GmDock.tsx`) |
| Limites de pontos (máximo por perícia/atributo, pontos a distribuir, máximo de habilidades) | Sistema → «Versão e configuração» (`ruleset`), máximos por entrada nos atributos/perícias; regras em `core/table/limits.ts` |
| Valores anteriores (pontos de restauro) | `reducer.ts` (`addSave`, `sheet.save`, `SAVE_LIMITS`), aba «Valores anteriores» (`Saves` em `table/CharacterPanel.tsx`), diferenças em `core/table/saves.ts` |
| Quem pode mover um token (dono marcado **ou** dono da ficha) | `core/table/ownership.ts` (`playerOwnsToken`), usado em `reducer.ts` e `table/TableStage.tsx` |
| Atribuir/passar personagens entre jogadores | `AssignSheets` em `table/GmDock.tsx`; o reducer move a ficha e o dono do token |
| «Adicionar» sem repetir o que já está na ficha | `FullSheet`/`AddRow` em `CharacterPanel.tsx` e `ListField`/`RefSelect` em `components/fields.tsx` |

## Ronda 7 (movimento, condições com efeitos, efeitos do mapa, limpeza visual)
| Quero mudar… | Ficheiro |
|---|---|
| Movimento por turno (círculo): origem, alcance, limite no servidor, «Novo turno» | `core/table/reducer.ts` (`token.move`, `token.resetMovement`, `syncBars`), tipos em `types.ts` (`Token.origin/reach/movement`); círculo desenhado em `web/live/MapView.tsx` |
| De onde vem o movimento (ficha > espécie > classe > sistema) e como as condições o mudam | `core/table/conditions.ts` (`movementOf`, `modifiersOf`, `effectiveMax`) |
| Condições com efeitos (movimento, atributos, perícias, vida máxima, todos os testes) | Sistema → Condições → «Efeitos na ficha» (`rollFields` em `core/sections/registry.ts`); mostradas no separador Resumo (`Summary` em `web/table/CharacterPanel.tsx`) |
| Limite de movimento base | Sistema → «Versão e configuração» → «Movimento base» (`ruleset.baseMovement`) |
| Efeitos do mapa com posição e tamanho; efeitos novos | `web/live/BurstFx.tsx` (desenho SVG), `web/styles/effects.css` (animações), painel em `web/table/EffectsPanel.tsx`, comando `scene.burst` (`x`, `y`, `size`) |
| Armas **e habilidades** na mesma aba | `Weapons` em `web/table/CharacterPanel.tsx` |
| Correções visuais finais (botões de perigo, topo, listas, ficha, Consulta rápida, fundo sem losangos) | `web/styles/round7.css` (carrega por último) |
| Página «Inventário partilhado» | Escondida dos menus (`hidden: true` em `core/sections/registry.ts`); os dados antigos continuam válidos |

## Ronda 8 (movimento por seta, menos números)
| Quero mudar… | Ficheiro |
|---|---|
| Mover por seta (carregar no token, puxar até ao destino, soltar; distância em casas) — único modo dos jogadores | `web/live/MapView.tsx` (`aiming`, `moveMode`), estilo `.aim-arrow` em `styles/table.css` |
| Mestre alterna seta / movimento livre (botão e tecla B) | `web/table/TableStage.tsx`, `shell/ui.ts` (`moveMode`) |
| Contadores removidos (menus, barra lateral, listas, convidados) | `shell/TopBar.tsx`, `shell/WorkspaceSidebar.tsx`, `shell/Shell.tsx`, `components/views.tsx`, `components/fields.tsx` |


## Rondas, condições e habilidades
- `src/core/table/rounds.ts`: estado de ronda (ordem/iniciativa), efeitos de condição por turno (`turnEffects`: dano/cura/saltar, início ou fim do turno do portador, duração) e `advanceRound`. Comandos `round.*` em `reducer.ts`; UI em `src/web/table/Rounds.tsx`.
- Habilidades (talentos com `uses`) aparecem como rolagens configuráveis na ficha (`rolls.ts` → `abilitiesOf`).

## Documentos, camadas, imagens, estilos
- Documentos: comandos `doc.*`, `src/web/table/Docs.tsx` (zoom, importar imagem/PDF, dar a um jogador, mostrar a todos).
- Camadas de cena: `Scene.layers`, `src/web/table/Layers.tsx` (importação de .psd com `ag-psd`; o tamanho da mesa deduz-se da imagem).
- Imagens por item: campo `image` nas secções (`registry.ts`). Tokens de corpo inteiro: `Token.shape = 'figure'`.
- Estilos guardados: `src/web/shell/appearance.ts` (`SavedStyle`).

## Criador de mapas (menu principal, `#mapas`)
- Dados partilhados 2D/3D: `src/core/mapmaker/` (modelo, terrenos/objetos em `catalog.ts`, cores em `colors.ts`, histórico). Ficheiros em `<pasta>/mapas/*.json` via `src/server/mapStore.ts` e rotas `/api/mapmaker`.
- UI: `src/web/mapmaker/` (`MapMaker.tsx` biblioteca+editor, `render2d.ts`, `View3D.tsx` com three.js). Os códigos de terreno gravados nunca podem mudar.

## Ligação dos jogadores (reconexão)
- `src/web/live/store.ts`: ligação SSE própria com religação automática (espera 1→10 s), reage a `online`/voltar ao separador, e só pára se o convite foi revogado (`/live/me` = 401). O mestre fechar a mesa não termina a espera.
- `LiveHub.dropPlayer` (`src/server/live.ts`): ao revogar um convite corta já as ligações abertas desse jogador; nunca toca na ficha.

## Diretório de salas (acesso fora da rede local)
- `src/directory/handler.ts` (Cloudflare Worker + KV) e `cloudflare-directory/` (worker.js empacotado + LEIA-ME). Ainda não ligado ao programa: falta o endereço do worker publicado.

## Armadura, características, limites, tokens automáticos, nevoeiro
- `core/table/conditions.ts` — `modifiersOf(character, collections, limits)`: junta efeitos de **espécie/classe** (`effects`, características permanentes), condições e itens equipados (`armor`); aplica o **limite total dos bónus** (`bonusMax` na entrada ou em `limits`) só ao lado positivo; `armorOf` (0–20); `effectiveValue` fica sempre limitado ao máximo.
- `core/table/limits.ts` — `clampCharacter` põe atributos/perícias dentro dos limites (usado em `sheet.assign` e `sheet.publish`).
- `core/table/rounds.ts` — `applyDamage` (armadura trava pontos) usado pelo comando `sheet.damage` e pelas consequências de condição com `armor: true`.
- `core/table/reducer.ts` — `ensureTokens` (cria o token escondido, olho fechado, de cada personagem/NPC; liga o jogador ao atribuir), `token.ensure`, `Token.off` (`hidden && off` = olho fechado), `fog.set/paint/all`, `revealAround` (visão dos tokens de jogador) e filtro de tokens por nevoeiro em `viewFor`.
- `web/table/TokenConfig.tsx` — olho de 3 estados e configuração do token (imagem, cor, forma); aparece na ficha (mestre) e na página de NPCs. `GmDock.tsx` (`TokensPanel`) cria sozinho os tokens em falta.
- `web/live/MapView.tsx` — camada `.fog` (retângulos por linha) e pincel (`tool: 'fog'`, tecla F).

## Peso / armadura / movimento
`core/table/conditions.ts`: `weightLoad` (faixas), `modifiersOf` (fonte 'weight'), `armorOf` (só itens equipados), `movementOf` (base + modificadores, mín. 1). Limites em `limits.ts` (`weightIdeal`, `weightMax`, `weightEffects`). UI em `CharacterPanel.tsx` (`Backpack`, `TraitCard`).


## Estilos, temas e atualizações

- `src/web/shell/appearance.ts` (temas, `fullTokens`), `appearanceStore.ts` (zustand; tema + estilo, gravados por `prefs.ts` → ficheiro `prefs.json` no Electron, localStorage no navegador).
- `src/web/shell/stylePack.ts`: formato `rpg-style`, limpeza (`cleanCss`, `parseStylePack`) e `buildStyleCss` (regras por `html[data-page="…"]`). `StyleHost.tsx` injeta o `<style id="rpg-user-style">`, `usePage()` marca a página e `SkinRoot` dá o tema ao ecrã principal e aos criadores.
- `src/web/components/StylesPage.tsx`: separador Estilos (`#estilos`). `src/web/styles/skin.css`.
- `electron/updater.mjs` (lógica pura, testada), `electron/main.mjs` (`update:check`, `update:install`), `electron/start.html` (UI), `src/web/components/UpdateButton.tsx`, `.github/workflows/release.yml`.
