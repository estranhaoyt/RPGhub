# Gestor de campanhas de RPG

Aplicação **local** para preparar e conduzir campanhas de RPG, com uma **mesa ao vivo** (mapa, tokens, dados e conversa) a que os teus jogadores se ligam pelo browser.
Tudo vive em ficheiros JSON no teu computador: sem conta e sem serviços externos.

Há dois tipos de ficheiro:

- **Sistema** (`*.system.json`): as regras e as categorias editáveis do jogo (atributos, perícias, itens, criaturas, tabelas, …), regras da casa e notas do mestre. Serve várias campanhas.
- **Campanha** (`*.campaign.json`): personagens, inventários, NPCs, locais, encontros, quests, diário, estado do mundo, histórico e a mesa ao vivo. Aponta para um sistema.

## Programa de desktop

O Gestor é um **programa** (Electron): abre a sua própria janela, sem browser e sem terminal. A **Mesa ao vivo** é o ecrã principal: o mapa ocupa tudo e o resto flutua por cima, como no Tabletop Simulator. Os menus do topo abrem **ao passar o rato**:

| Menu | Para quê |
|---|---|
| **Mesa** | Voltar ao mapa; conversa e dados; ferramentas do mestre (cenas, tokens, convites, consulta rápida, «ver como jogador»). |
| **Para todos** (verde) | O que a mesa conhece: personagens, inventário partilhado, locais, quests, diário, histórico. |
| **Só o mestre** (violeta, cadeado) | Preparação e segredos: NPCs e criaturas, encontros, notas do mestre, estado do mundo. |
| **Sistema** | Consultar regras sem sair da mesa; editar ou trocar o sistema. |
| **Ficheiro** | Guardar, guardar como, exportar, cópias, dados brutos, trocar de campanha, pasta, ecrã inteiro. |

Na mesa: **1–7** rolam d4…d100 (quantidade e bónus na barra), **Enter** abre a conversa, **M** é a régua, **Ctrl+K** pesquisa o sistema e a campanha, **F11** ecrã inteiro, clique direito num token (mestre) esconde, duplica ou remove. Tudo o que é só do mestre é violeta e desaparece em «Ver como jogador».

### Gerar o executável

```powershell
npm install
npm run dist:win      # cria release\RPGhub 0.1.0.exe (portátil, duplo clique) e o instalador
npm run desktop       # ou: correr já, sem empacotar
```

Para correr em modo programa sem empacotar basta o Node.js 20+ (`iniciar.bat` faz isso). Os jogadores **não instalam nada**: entram pelo browser com o link do convite.

### Só no browser (modo antigo)

`npm run build && npm start` continua a funcionar e abre a área do mestre no browser.

Opções:

```powershell
npm start -- --dir D:\RPG        # pasta dos ficheiros (por omissão: ~/RPGhub)
npm start -- --no-open           # não abrir o browser
npm start -- --local-only        # só neste computador (sem jogadores)
$env:PORT=6000; npm start        # outra porta (PowerShell)
```

### Onde ficam os ficheiros

```
RPGhub/
├── systems/      *.system.json
├── campaigns/    *.campaign.json
├── tables/       estado da mesa ao vivo de cada campanha
├── assets/       imagens dos mapas
├── .backups/     cópias automáticas (as 20 mais recentes de cada ficheiro)
├── .trash/       ficheiros eliminados (recuperáveis)
└── .invites.json convites dos jogadores (credenciais: não partilhes este ficheiro)
```

Se vens da versão anterior, a pasta é atualizada sozinha no arranque (as regras passam para `systems/`, o estado de jogo para `campaigns/`); os ficheiros antigos são migrados quando os abres e guardas, e o original fica numa cópia de segurança.

## Jogar com outras pessoas (mesa ao vivo)

1. Abre a campanha → separador **Mesa ao vivo** → **Abrir a mesa desta campanha**.
2. Em **Jogadores e convites**, cria um convite por jogador e envia-lhe o link (botão *Copiar*). Cada link é pessoal.
3. Liga **Aceitar jogadores**. (Volta a ficar desligado de cada vez que o programa arranca.)
4. Em **Cenas e mapa**: cria uma cena, escolhe a imagem do mapa, usa «Adicionar personagens e NPCs» (os personagens ficam atribuídos ao convite com o mesmo nome do jogador) e arrasta os tokens. Marca um token como *escondido* para os jogadores não o verem (nem o receberem). «Mostrar aos jogadores» escolhe a cena que eles veem.

**Dados e conversa:** `/r 2d6+3` rola (também `4d6dl1`, `2d20kh1+5`); `/gm texto` fala só com o mestre; o mestre tem `/gr 1d20` (rolagem secreta) e `/clear`. Os dados são sempre rolados no servidor.

**Mesma rede (mesma sala/Wi-Fi):** os links já vêm com o endereço do teu computador. Se não ligar, permite o programa na firewall do Windows (redes privadas).

**Pela internet:** nenhum programa abre o teu computador à internet sozinho. É preciso um túnel (por exemplo [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) ou [Tailscale](https://tailscale.com)) ou redirecionar uma porta no router. Depois cola o endereço público em *Jogar pela internet* e os links passam a usá-lo. **Não foi possível testar túneis durante o desenvolvimento**; usa um túnel com HTTPS.

## Na mesa: o que já existe

- **Rondas e condições:** ordem de jogo, condições com efeitos automáticos (veneno tira vida na vez de quem o tem, atordoado perde a vez, duração em rondas).
- **Fichas:** o mestre atribui um personagem a um jogador (a ficha e o token ficam logo ligados a ele). A ficha tem estados **EM CRIAÇÃO**, **BLOQUEADA** (só valores) e **TUDO BLOQUEADO**, pontos de restauro automáticos e imagens em itens, espécies e habilidades.
- **Limites do sistema:** máximo por atributo/perícia, pontos a distribuir, máximo de habilidades e **limite TOTAL dos bónus** (a soma de todos os bónus de espécie, classe, itens e condições; configurável no sistema e por atributo). Os valores nunca passam dos limites: ficam limitados ao atribuir e ao publicar a ficha, e o valor efetivo é sempre limitado pelo máximo.
- **Espécies e carreiras:** têm **características positivas e negativas** (+1 Força, −2 Carisma, vida máxima…) aplicadas automaticamente à ficha. Também podem mudar o **movimento**, mas só se o criador do sistema o definir: não é obrigatório.
- **Armadura (1 a 20):** vem da ficha, de itens equipados e de efeitos; reduz cada golpe. O dano de condições ignora a armadura, salvo se a condição disser «reduzido pela armadura».
- **Movimento** é uma característica da ficha (editável pelo mestre); o círculo de movimento no mapa vem dela.
- **Tokens:** a aba lista **todos os jogadores e NPCs** da campanha (criados sozinhos). O **olho** tem 3 estados: fechado (escondido e invisível), meio aberto (só o mestre vê), aberto (todos vêem). Clicar no nome abre a página do personagem, onde se escolhe a imagem, cor e forma do token (corpo inteiro ou círculo).
- **Nevoeiro de guerra:** liga-se por cena. Os jogadores só vêem o que foi descoberto (e os tokens dessas zonas); os tokens dos jogadores descobrem sozinhos a zona à volta (visão configurável). Pincel do mestre na barra do mapa (tecla **F**): arrastar descobre, **Shift** cobre; «Cobrir tudo» e «Descobrir tudo».
- **Documentos** com lupa circular (premir e segurar), PDFs de várias páginas e **Esc** para sair; **camadas** de mapa (importar PSD); **Criador de mapas** no menu principal (2D e 3D); **reconexão automática** dos jogadores.

## Como usar o resto

- **Sistema:** preenche as informações gerais; em «Gerir categorias» acrescenta as categorias do *teu* sistema e dá a cada uma uma **função** (Atributos, Perícias, Itens, …). Cada entrada tem campos fixos e «Dados do sistema» livres (dano, peso, fórmulas, …).
- **Campanha:** em «Campanha e sistema» escolhe o sistema. Daí em diante, os campos de atributo, perícia, item, condição… mostram **só as entradas da categoria certa** (o campo «Atributo» só mostra atributos), e guardam apenas o identificador; quantidades e estado ficam na campanha. Cada linha mostra só o essencial; o resto está em «Mais campos».
- **Guardar** (`Ctrl+S`) escreve no ficheiro original; **Guardar como…** cria uma cópia com identidade nova; **Exportar** descarrega o ficheiro; **Cópias de segurança** lista as versões anteriores; **Dados brutos** edita o JSON exato.
- **Eliminar** (no ecrã inicial, em cada ficheiro): o ficheiro vai para `.trash/` (e, numa campanha, o estado da mesa ao vivo vai junto). Ao eliminar um sistema, a aplicação diz quantas campanhas o usam; elas continuam a existir e passam a mostrar avisos.
- A barra inferior lista **erros** (impedem guardar), **avisos** e **notas**; clicar num problema leva ao sítio.

### E se alterar o sistema depois de haver campanhas?

Nada se perde nem se apaga em silêncio. Ver [docs/ARQUITETURA.md](docs/ARQUITETURA.md#política-de-alterações-ao-sistema).

## Proteção dos dados e dos jogadores

- Validação antes de gravar (estrutura, ids repetidos, tipos); o servidor volta a validar.
- Gravação atómica; cópia de segurança antes de substituir; recusa de gravar por cima de alterações feitas fora da aplicação.
- Campos desconhecidos são preservados; ficheiros de formato mais recente abrem só para leitura; JSON inválido abre nos dados brutos, com a linha do erro.
- A área do mestre exige estar na própria máquina **e** o segredo do arranque; os jogadores só têm o que o servidor lhes envia (sem tokens escondidos, sem outras cenas, sem notas do mestre), e só depois de ligares o acesso.
- Os convites são revogáveis e cortam a ligação aberta. Imagens de mapa são validadas pelos bytes (PNG/JPEG/WebP/GIF; SVG é recusado).

## Desenvolvimento

```powershell
npm run dev          # desenvolvimento (o endereço do mestre aparece no terminal)
npm test             # testes (vitest)
npm run typecheck
npm run build        # tsc + interface (dist/) + servidor (dist-server/)
```

Dependências: `react`/`react-dom` (interface), `zod` (validação estrutural e tipos), `zustand` (estado da interface); em desenvolvimento `vite`, `vitest`, `typescript`. O servidor usa só módulos do Node (o tempo real usa Server-Sent Events, sem bibliotecas). Nada é carregado da internet.

Código: [`src/core`](src/core) (modelo, validação, regras da mesa; sem DOM nem Node), [`src/server`](src/server) (ficheiros, API, tempo real) e [`src/web`](src/web) (interface). Decisões e formatos: [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## Limitações conhecidas

- A interface foi validada por testes automáticos (lógica, renderização, e mestre + jogadores reais contra o servidor), mas **não por uma sessão manual em browsers reais**; em particular o arrastar de tokens com rato/toque e o zoom do mapa dependem de eventos do browser que os testes não exercitam.
- Túnel/internet e Windows (firewall, `iniciar.bat`) não foram testados.
- O nevoeiro de guerra esconde os **tokens** aos jogadores no servidor, mas a imagem do mapa em si é enviada inteira (a cobertura é visual): não uses mapas com segredos desenhados que um jogador técnico não possa descobrir.
- Não há «renomear» ficheiros na interface; o estado da mesa ao vivo (cenas, tokens, conversa) fica em `tables/`, fora do ficheiro da campanha.


## Jogar com amigos (sem links)

1. **Mestre:** abre o programa, escolhe **Sou o mestre**, cria um convite por jogador em *Jogadores e convites* e liga **Aceitar jogadores**. Cada convite tem um **código de 6 letras/números** (ex.: `K7M2QX`).
2. **Jogador:** abre o mesmo programa, escolhe **Sou jogador**, clica na mesa do mestre (aparece sozinha na lista, na mesma rede) e escreve o código. Há um botão **Colar**.
3. Fora da mesma rede: usa uma VPN (Tailscale, Radmin) ou um túnel e escreve o endereço do mestre em «A mesa não aparece?».
4. Depois de 8 códigos errados seguidos, o servidor espera 1 minuto antes de aceitar novas tentativas.

## Peso, armadura e movimento (derivados)
- **Peso**: cada item tem `weight`. O sistema define `weightIdeal` e `weightMax`; a mochila mostra SOB PESO / PESO IDEAL / SOBREPESO e aplica os efeitos configurados para cada faixa.
- **Movimento**: não se edita. É `baseMovement` do sistema (6 por omissão) ± efeitos de espécie, carreira, condições e peso; mínimo 1.
- **Armadura**: não se edita. Vem só dos itens equipados (1–20); espécie/carreira/condições só a alteram com armadura equipada; mínimo 0, máximo 20.
- Fichas: separadores laterais com ícones; duplo clique no token abre a ficha.

## Fichas: quem muda o quê
- Os **jogadores** só mudam vida e stamina (valor atual), a mochila (quantidade e equipado) e as moedas, e podem rolar dados. Cada alteração gera um aviso ao mestre.
- Tudo o resto (atributos, perícias, habilidades, máximos, espécie, classe) é **só do mestre**. Já não existem os estados «em criação» / «bloqueada» / «tudo bloqueado».
- O mestre define por personagem: pontos de atributos e perícias, máximo de habilidades, movimento máximo, peso ideal e máximo, e o máximo de vida/stamina.
- **Valores anteriores**: cada alteração à ficha (do jogador ou do mestre) guarda um ponto automático; os automáticos apagam-se passados 30 minutos. Os pontos guardados à mão pelo mestre ficam.

## Fichas (CS) e pacotes de campanha
- **Criador de fichas** (menu lateral): escolhes o sistema e crias a ficha com os atributos, perícias, espécies, classes, habilidades e itens desse sistema. Cada ficha é um ficheiro `fichas/<id>.character.json` que só funciona no sistema para que foi feita; pode exportar-se, importar-se e adicionar-se a campanhas desse sistema.
- **Pacote de campanha** (`.rpgcampanha.zip`): botão «Exportar .zip» no cartão da campanha. Contém `campanha.campaign.json` (sem fichas) e `fichas/<nome>.character.json` por personagem. Ao importar (botão Importar, aceita `.zip` e `.json`) o sistema da campanha tem de existir e tudo tem de ser compatível, senão aparece o erro e nada é importado.
- **Ataques**: o sistema pode definir um ataque com as mãos (dado e o que soma) e cada forma de usar de uma arma ou habilidade pode somar até 3 atributos/perícias.
- **Mover tokens**: por omissão nada se move. **B** liga/desliga o movimento por seta (jogadores e mestre); **Shift+B** liga/desliga o arrastar (só o mestre). Com nenhum ligado, o token só se seleciona.


## Estilos e atualizações

- **Temas e estilos**: o tema escolhido (ecrã principal ou dentro da mesa) é o mesmo em todo o programa e fica guardado na pasta de dados, mesmo depois de reiniciar. No ecrã principal, o separador **Estilos** permite editar cores, letra, tamanho e cantos por página (ecrã principal, editor, mesa, mesa do jogador, criadores) e escrever CSS próprio; os estilos exportam-se e importam-se como `.rpgstyle.json`.
- **Atualizações**: ver `docs/ATUALIZACOES.md` (releases do GitHub; botão «Procurar atualizações»).
- **Iniciativa**: cada jogador rola a sua; o mestre rola NPCs e monstros. **Mochila**: os jogadores adicionam e tiram itens.
- **Fichas em campanhas**: no *Criador de fichas*, «Adicionar a campanha» põe a ficha numa campanha do mesmo sistema. Dentro da mesa, em *Jogadores e convites*, «Importar ficha (.json)» importa uma ficha exportada e entrega-a logo a esse jogador. Fichas de outro sistema, ou com itens/perícias que o sistema não tem, são recusadas com a explicação.
- **Aparência**: todos os temas passaram por uma verificação automática de contraste (texto, botões, etiquetas) no ecrã principal, no editor, na mesa, na mesa do jogador e nos criadores.
