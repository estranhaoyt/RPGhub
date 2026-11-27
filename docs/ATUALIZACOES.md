# Atualizações pelo GitHub

Os jogadores carregam em **Procurar atualizações** (ecrã inicial do programa, e na barra lateral do ecrã principal do mestre). O programa pergunta ao GitHub qual é a última *release*, compara com a versão instalada e, se houver uma nova, descarrega o `.exe` e substitui-se a si próprio (reinicia sozinho). Ao abrir, o ecrã inicial também procura em silêncio e mostra um aviso se houver versão nova.

## Configurar uma vez

1. Cria um repositório no GitHub (ex.: `ana/rpg-gestor`). **Tem de ser público** — o programa não tem login. Se não queres o código público, cria um repositório público só para as versões (ex.: `ana/rpg-gestor-releases`) e usa esse nome abaixo.
2. No `package.json` troca `"rpgUpdates": { "repo": "O-TEU-UTILIZADOR/rpg-gestor" }` pelo teu `utilizador/repositório`. (Alternativa sem recompilar: no `settings.json` da pasta de dados do programa, `"updateRepo": "ana/rpg-gestor"`.)
3. Envia o código para o repositório (`git push`). O ficheiro `.github/workflows/release.yml` já está pronto.

## Publicar uma versão nova

```
git tag v0.2.0
git push origin v0.2.0
```

O GitHub Actions compila no Windows e anexa o `RPG Gestor 0.2.0.exe` à release `v0.2.0` (demora uns minutos). A partir daí, quem carregar em «Procurar atualizações» recebe-a. O número da versão vem da etiqueta; tem de ser maior que o da versão instalada.

Sem Actions, também funciona à mão: no GitHub, *Releases → Draft a new release*, etiqueta `v0.2.0`, e anexa o `.exe` gerado por `npx electron-builder --win portable --x64`.

## Notas

- Só se descarrega de endereços do GitHub e só o `.exe` da release.
- A troca do ficheiro acontece no computador de quem atualiza: o programa fecha, um pequeno script substitui o `.exe` e volta a abri-lo. Se o antivírus bloquear, o ficheiro novo fica em `%APPDATA%/RPG Gestor/updates`.
- O `.exe` não está assinado, por isso o Windows SmartScreen pode avisar na primeira vez.
- O mestre e os jogadores devem ter versões iguais ou muito próximas (a mesa ao vivo é compatível entre versões do mesmo formato, mas mudanças grandes podem exigir que todos atualizem).
