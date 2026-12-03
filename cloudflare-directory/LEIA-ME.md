# Diretório de salas (faz-se uma única vez)

Serve para os jogadores escolherem a sala e escreverem só o código, mesmo fora da tua rede.
Não guarda códigos de jogador, fichas nem dados de jogo: só "nome da sala → endereço atual do túnel".
Plano gratuito da Cloudflare chega (100 000 pedidos/dia).

## Pelo site da Cloudflare (sem instalar nada)
1. Cria conta grátis em https://dash.cloudflare.com (só email).
2. Menu **Workers & Pages → KV → Create a namespace**. Nome: `rpg-gestor-salas`.
3. **Workers & Pages → Create → Create Worker**. Nome: `rpg-gestor-salas` → **Deploy**.
4. Abre o worker → **Edit code**: apaga tudo, cola o conteúdo de `worker.js` → **Deploy**.
5. No worker: **Settings → Bindings → Add → KV namespace**. Variable name: `ROOMS` (maiúsculas), escolhe o KV do passo 2 → **Deploy**.
6. Copia o endereço do worker (algo como `https://rpg-gestor-salas.TEUNOME.workers.dev`) e abre-o: deve aparecer `{"app":"rpg-gestor-directory","ok":true}`.
7. Envia-me esse endereço: eu embuto-o no programa e os jogadores não têm de configurar nada.

## Alternativa com a linha de comandos
`npx wrangler kv namespace create ROOMS`, põe o id em `wrangler.toml` e `npx wrangler deploy`.

## Segurança
- O dono de uma sala é quem a registou primeiro (segredo guardado só no teu computador).
- Só endereços https públicos são aceites. Salas "invisíveis" só se encontram pelo nome exato.
