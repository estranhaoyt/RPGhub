# Arquitetura e decisões

## Resumo

```
Browser do mestre ──┐                          ┌── systems/  campaigns/  tables/  assets/
Browser do jogador ─┼─ HTTP + SSE ─▶ Servidor local (Node) ──▶ .backups/  .trash/  .invites.json
Browser do jogador ─┘      src/web             src/server
                              └──── ambos usam ────┘
                                    src/core  (modelo, validação, regras da mesa; puro, sem DOM nem Node)
```

| Camada | Pasta | Responsabilidade |
|---|---|---|
| Modelo | `core/model` | Schemas Zod = tipos + validação estrutural (`system.ts`, `campaign.ts`). |
| Formato | `core/format` | Serialização estável, localização de erros JSON, migrações, nomes de ficheiro. |
| Validação | `core/validation` | Estrutura → consistência interna → consistência com o sistema; analisador de referências. |
| Documentos | `core/doc` | Criar, abrir, editar itens/categorias, pesquisar, «guardar como». |
| Registo de secções | `core/sections` | Descritores que geram os formulários **e** dizem onde estão as referências. |
| Mesa | `core/table` | Dados (`dice`), comandos e permissões (`reducer`), filtro por papel (`viewFor`), chat (`chat`). |
| Ficheiros | `server/fileStore.ts`, `atomic.ts`, `legacy.ts` | Gravação atómica, cópias, conflitos, reciclagem, migração de pastas. |
| API e tempo real | `server/app.ts`, `api.ts`, `live.ts`, `auth.ts` | Rotas do mestre e dos jogadores, hub SSE, convites, imagens. |
| Interface | `web` | Estado (Zustand), formulários gerados, mapa SVG, conversa. |

## Vocabulário

| Termo | Significa | Ficheiro |
|---|---|---|
| **Sistema** | Regras e categorias reutilizáveis (atributos, perícias, itens, …). | `systems/*.system.json`, `kind: "rpg-system"` |
| **Campanha** | O jogo concreto: personagens, NPCs, locais, quests, estado, mesa ao vivo. Referencia um sistema. | `campaigns/*.campaign.json`, `kind: "rpg-campaign"` |
| **Mesa ao vivo** | Mapa, tokens, dados e conversa de uma campanha, em tempo real. | `tables/<id-da-campanha>.table.json` |

(Na primeira versão estes nomes eram outros: «campanha» = regras e «sessão» = estado de jogo. Ver *Migração*.)

## Decisões técnicas

**Plataforma: programa de desktop (Electron) que embebe o servidor local Node + a interface web.** A janela do Electron carrega a mesma interface do servidor local (`electron/main.mjs`); a ponte `window.rpgDesktop` (preload) só expõe abrir pasta, mudar pasta, ecrã inteiro e sair. Os jogadores continuam a usar o browser. O servidor local Node Web pura com acesso direto a ficheiros só funciona em Chrome/Edge (o Firefox não permite «guardar no ficheiro original»); Electron é pesado; Tauri exige Rust. O servidor local grava no ficheiro original, faz gravação atómica e cópias, funciona em qualquer browser, e é o que permite aos jogadores ligarem-se.

**Multijogador: o mestre é o anfitrião e o servidor é a autoridade.** Alternativa descartada: P2P (WebRTC/PeerJS, como no VTT antigo): precisa de um servidor de sinalização externo (contraria «sem serviços externos»), e sem autoridade central é difícil garantir que os jogadores não veem o que está escondido. Com o servidor como árbitro: cada comando é validado, os dados são rolados no servidor, e cada ligação recebe só a vista a que tem direito.

**Tempo real: Server-Sent Events + POST** (não WebSocket). Sem dependências (o Node não traz servidor de WebSocket), funciona em Firefox/Chrome/Safari, reconecta sozinho, atravessa túneis HTTP normais. O sentido jogador→servidor são pedidos POST normais.

**Formato: JSON.** Sem dependências, serialização determinística (comparar texto dá o indicador «alterações por guardar»), fácil de editar à mão. **Validação: Zod** com `looseObject`: campos desconhecidos são válidos e **preservados**; o documento nunca é substituído pelo resultado do parse.

**Sem sistema de RPG embutido.** Cada sistema define as suas categorias (`collections`); cada categoria tem uma **função** (`role`: attributes, skills, items, …) que decide que entradas aparecem em cada seletor das campanhas. Se um sistema não tiver categoria com a função certa, o seletor mostra tudo e explica porquê.

**Formulários gerados por descritores** (`core/sections/registry.ts`). Cada secção/campo é dados, não JSX. Campos secundários têm `advanced: true` e ficam em «Mais campos» (abre sozinho se tiver dados). Um teste garante que o registo e os schemas concordam.

## Formato dos ficheiros (formatVersion 2)

Os blocos mostram a *estrutura*; não são dados da aplicação.

```jsonc
// *.system.json
{
  "kind": "rpg-system", "formatVersion": 2, "id": "sys_k3m9x2q8ab", "revision": 7,
  "meta": { "name": "…", "description": "…", "notes": "…" },
  "ruleset": { "name": "variante", "rulesVersion": "…", "config": { } },
  "rules":      [ { "id": "combate", "title": "…", "topic": "combat", "text": "…" } ],
  "houseRules": [ { "id": "…", "title": "…", "text": "…" } ],
  "collections": {
    "atributos": { "label": "Atributos", "role": "attributes", "entries": [
      { "id": "forca", "name": "Força", "summary": "…", "tags": [], "data": { "min": 1, "max": 20 } }
    ] }
  },
  "gmNotes": "…"
}
```

```jsonc
// *.campaign.json
{
  "kind": "rpg-campaign", "formatVersion": 2, "id": "camp_…", "revision": 3,
  "systemRef": { "id": "sys_k3m9x2q8ab", "name": "…", "file": "….system.json", "revisionSeen": 7 },
  "meta": { "name": "…", "number": 4, "date": "2026-10-30", "prepStatus": "ready", "summary": "…", "objectives": ["…"] },
  "characters": [ { "id": "pc_…", "name": "…", "player": "Rita",
      "attributes": [ { "ref": "forca", "value": 14 } ],          // "ref" = id de uma entrada do sistema
      "inventory":  [ { "id": "inv_…", "itemRef": "espada-longa", "quantity": 1, "equipped": true } ] } ],
  "sharedInventory": [ ], "sharedCurrency": [ ],
  "npcs": [ ], "locations": [ ], "encounters": [ ], "quests": [ ],
  "journal": [ ], "gmNotes": [ ], "worldState": [ ], "history": [ ]
}
```

```jsonc
// tables/<id-da-campanha>.table.json   (estado da mesa ao vivo)
{ "version": 1, "campaignId": "camp_…", "activeSceneId": "scn_…",
  "scenes": [ { "id": "scn_…", "name": "…", "width": 1400, "height": 1000, "grid": { "size": 70, "show": true },
                "image": { "asset": "<hash>.png", "width": 1400, "height": 1000 },
                "tokens": [ { "id": "tok_…", "name": "…", "x": 100, "y": 100, "size": 1, "color": "#2e86c1", "hidden": false, "owners": ["pl_…"] } ] } ],
  "chat": [ ] }
```

Nenhuma categoria da campanha é obrigatória; qualquer objeto aceita campos extra. Ids de entradas do sistema são *slugs* legíveis (`espada-longa`), únicos em todo o sistema e **nunca mudam**; os da campanha são aleatórios.

## Relação campanha ↔ sistema

- A campanha guarda `systemRef.id` (não o nome do ficheiro): mudar o nome do ficheiro do sistema não quebra nada.
- O sistema **define**, a campanha **referencia por id** e guarda só o estado. Nada é duplicado; nomes, pesos e regras vêm sempre do sistema. Itens «livres» (campo `name` em vez de `itemRef`) são permitidos.
- **«Guardar como»** cria identidade nova (`id`, `revision: 0`, `derivedFrom`). **Exportar** mantém o `id`.

### Política de alterações ao sistema

| Alteração no sistema | Efeito nas campanhas |
|---|---|
| Renomear / editar uma entrada | Reflete-se de imediato (a campanha só guarda o id). |
| Acrescentar entradas ou categorias | Passam a aparecer nas listas. |
| **Remover** uma entrada | A referência fica **órfã**: aparece como **aviso**; o dado da campanha **não é apagado nem alterado**. Antes de remover, a aplicação lista as campanhas que a usam. |
| Remover uma categoria inteira | Idem, entrada a entrada. |
| Qualquer gravação | `revision` sobe. Ao abrir a campanha, se for maior que `revisionSeen`, aparece a nota «o sistema mudou»; «Marcar como verificado» atualiza-o. |
| **Eliminar** o sistema | A campanha abre com o estado «sistema não encontrado»; referências por verificar; nada se perde. A aplicação avisa quantas campanhas o usam. |

Erros (impedem guardar): campos obrigatórios em falta, tipos errados, ids repetidos, ficheiro do tipo errado, sistema carregado com `id` diferente do referido. Referências órfãs são sempre avisos, para não bloquear o mestre a meio de uma sessão.

## Mesa ao vivo

- **Estado** em memória no servidor e gravado (com atraso de 400 ms, atomicamente) em `tables/`. Fica fora do ficheiro da campanha para que o mestre possa editar a campanha enquanto os jogadores movem tokens, sem conflitos de gravação.
- **Comandos** (`core/table/reducer.ts`): função pura `applyCommand(estado, quem, comando)` com todas as permissões. O mestre pode tudo; um jogador só move tokens **seus**, **visíveis** e da **cena ativa**, e fala/rola dados. Valores são validados e limitados (posição dentro do mapa, cores `#rrggbb`, tamanhos, comprimentos, ≤50 cenas, ≤300 tokens por cena, 500 mensagens).
- **Vistas** (`viewFor`): o jogador recebe só a cena ativa, sem tokens escondidos, e as mensagens públicas e as suas. Sussurros ao mestre e rolagens secretas nunca lhe chegam. O servidor só reenvia a cena a quem a *vista* mudou (mexer num token escondido não envia nada aos jogadores).
- **Dados** (`core/table/dice.ts`): `NdM`, `kh/kl/dh/dl`, modificadores, gerador criptográfico sem enviesamento; limites 100 dados por termo, 200 no total, 1000 faces.
- **Eventos SSE:** `hello` (vista completa ao ligar), `scene`, `chat`, `chat-cleared`, `presence`, `closed`. Batimento a cada 20 s. Máximo 64 ligações; 25 comandos/s por jogador.
- **Imagens** (`assets/<hash>.<ext>`): validadas pelos primeiros bytes (PNG/JPEG/WebP/GIF; **SVG recusado**), ≤15 MB, servidas só ao mestre e a jogadores autorizados, com `nosniff` e CSP restritiva.

## Segurança

| Quem | Como se identifica | O que alcança |
|---|---|---|
| **Mestre** | O socket vem de loopback **e** `Host` é `localhost` **e** cookie com o segredo aleatório do arranque (`/?gm=…` → cookie HttpOnly, SameSite=Strict) | Tudo: ficheiros, mesa, convites. |
| **Jogador** | Cookie HttpOnly com o token do seu convite (SameSite=Lax, `Secure` atrás de HTTPS) | Só `/live/*` e `/maps/*`, e só com «Aceitar jogadores» ligado. |
| Outros | — | Só a página (código estático). |

- A verificação do socket impede que alguém na rede local forje `Host: localhost`; o segredo impede que um túnel (que chega por loopback) ou um site malicioso se faça passar pelo mestre. Os testes cobrem cada um dos três fatores em separado e removê-los faz falhar a suite.
- Pedidos que mudam estado exigem `Content-Type: application/json` e `Origin` igual ao `Host` quando existe; `Sec-Fetch-Site: cross-site` é recusado.
- Convites: token de 18 bytes aleatórios, revogáveis (cortam a ligação aberta), guardados em `.invites.json` com permissão 0600 (em Windows a permissão é ignorada).
- Por omissão o servidor escuta em todas as interfaces para a rede local funcionar; `--local-only` restringe a `127.0.0.1`.
- **Internet:** quem se liga por um túnel chega por loopback com o `Host` público, por isso nunca é «mestre». Convém usar HTTPS (o cookie do jogador passa a `Secure` quando `X-Forwarded-Proto: https`).

## Fiabilidade dos ficheiros

1. Validar antes de gravar (cliente e servidor). 2. **ETag** do conteúdo lido: gravar sobre alterações externas exige confirmação. 3. **Cópia de segurança** da versão anterior (`.backups/<tipo>/<ficheiro>/<data>-NN.json`; nomes ordenáveis mesmo no mesmo milissegundo); se a cópia falhar, a gravação aborta. 4. **Gravação atómica** (temporário → `fsync` → `rename`, com *retry* para Windows). 5. **Criação exclusiva**: importar/criar nunca substitui; nomes repetidos ganham `-2`. 6. Importar guarda o texto original sem reformatar. 7. Gravações do mesmo ficheiro são serializadas. 8. **Eliminar move para `.trash/`**, nunca apaga de vez.

## Migração

- **Conteúdo** (`core/format/migrations.ts`): formato 1 → 2 muda os nomes (`rpg-campaign`→`rpg-system`, `rpg-session`→`rpg-campaign`, `system`→`ruleset`, `campaignRef`→`systemRef`); nenhum campo se perde. O ficheiro migrado abre como «alterações por guardar»; ao guardar, o original fica numa cópia. Um `formatVersion` maior que o suportado abre só para leitura.
- **Pastas** (`server/legacy.ts`): `campaigns/`→`systems/`, `sessions/`→`campaigns/`, e os nomes dos ficheiros e das cópias. Idempotente, retomável se interrompida, e recusa avançar (sem tocar em nada) em estado ambíguo. A marca é o ficheiro `.layout`.

## Como expandir

| Quero… | Onde |
|---|---|
| Nova categoria num sistema | Interface: «Gerir categorias» (e a sua função). |
| Novo campo num formulário | Descritor em `core/sections/registry.ts` (+ schema Zod se for obrigatório/tipado). |
| Nova secção na campanha | Schema em `model/campaign.ts` + `section(...)` em `CAMPAIGN_SECTIONS` + `campaignNav()`. |
| Novo comando na mesa (medir, iniciativa, nevoeiro) | Tipo em `core/table/types.ts` + `case` em `reducer.ts` (permissões incluídas) + teste; a vista `viewFor` decide o que cada um vê. |
| Mudar o formato (incompatível) | Subir `FORMAT_VERSION` e registar a migração. |
| Regras de um sistema concreto (cálculos, fichas) | Módulo em `core/systems/<sistema>/` que lê `ruleset` e `collections`, ligado ao `validateDocument` como camada extra. |

## Relação com o projeto VTT existente (`mmrpg-vtt-auth`)

O VTT enviado usa PeerJS (P2P com servidor de sinalização externo), Supabase e IndexedDB, sem operações de ficheiros nem editor. Este projeto é **novo e independente** e não o altera. Reaproveitou-se a stack (Vite, React, TypeScript estrito, Vitest, Zustand, Zod) e a ideia de separar regras de estado de jogo. A mesa ao vivo substitui a parte multijogador P2P por um servidor anfitrião (decisão acima).

## Interface (v0.2)

- `web/shell`: `Shell` (barra de topo + mesa + páginas), `TopBar` (menus com hover), `menus.ts` (puro, testado), `ui.ts` (painéis, «ver como jogador», régua).
- `web/table`: `TableStage` (partilhado por mestre e jogadores), `ChatDock`, `DiceTray`, `RollBanner`, `Roster`, `SceneBar`, `GmDock` (painéis só do mestre), `TokenMenu`.
- `core/sections/audience.ts`: classifica cada secção em **para todos** ou **só o mestre** (por omissão, só o mestre). É organização da interface; o que o servidor envia aos jogadores continua a decidir-se só em `core/table/viewFor`.
- A campanha abre direto na mesa e abre a mesa no servidor se não houver outra aberta. O sistema edita-se como antes (um ficheiro de cada vez), com «Voltar à campanha».
