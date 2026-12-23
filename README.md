# NTMC • Bot para Discord

DISCORD APP NTMC. Consulte estatísticas, acompanhe o ranking do servidor, reproduza músicas em canais de voz e gerencie a comunidade pelo Discord.

[Instalação](#1-baixar-o-projeto) · [Discord](#2-configurar-o-discord) · [Configuração local](#3-instalar-as-dependências-e-criar-o-env) · [Música](#4-configurar-música-opcional) · [Execução](#5-iniciar-e-validar) · [Comandos](#comandos)

> [!IMPORTANT]
> Antes de iniciar o app, faça uma validação geral com o comando `node --test`.

> Veja o CHANGELOG para mais informações sobre atualizações recentes (https://github.com/Snoow32/NTMC/blob/main/CHANGELOG.md)*


## 1. Baixar o projeto

Instale o [Node.js 24 LTS com npm](https://nodejs.org/en/download). O projeto declara Node.js 22 ou superior, mas a dependência de voz exige pelo menos **22.12.0**. Use o [Git](https://git-scm.com/downloads) para clonar ou baixe o ZIP pelo GitHub.

- **Windows** — Use o instalador do Node.js para Windows.
- **Linux** — No download do Node.js, escolha Linux e siga as instruções para o seu sistema. Se já usa [nvm](https://github.com/nvm-sh/nvm), execute `nvm install 24` e depois `nvm use 24`.

Confirme as versões no terminal.

```sh
node --version
npm --version
```

**Com Git** — no GitHub, abra **Code → HTTPS** e copie a URL. Substitua `URL_DO_REPOSITORIO` pelo endereço copiado. Os comandos abaixo funcionam nos dois sistemas.

```sh
git clone URL_DO_REPOSITORIO ntmc
cd ntmc
```

**Sem Git** — selecione **Code → Download ZIP**, extraia o arquivo e abra o terminal na pasta que contém `package.json`, `index.js` e `.env-example`.

Execute os próximos comandos nessa pasta, a raiz do projeto.

## 2. Configurar o Discord

1. Abra o [Discord Developer Portal](https://discord.com/developers/applications) e crie uma aplicação em **New Application**. Para testes locais, prefira uma aplicação separada da usada em produção.
2. Em **General Information**, copie o **Application ID** para usar como `CLIENT_ID`.
3. Em **Bot**, obtenha o token para `DISCORD_TOKEN`. Se precisar gerar outro em **Reset Token**, lembre-se de atualizar as instalações que usam o token antigo.
4. Em **Bot → Privileged Gateway Intents**, ative **Server Members Intent** e **Message Content Intent**. Salve as alterações.
5. Em **Installation**, habilite **Guild Install**. Nas configurações de instalação do servidor, escolha os escopos `bot` e `applications.commands`.
6. Selecione as permissões conforme os recursos abaixo, salve e abra o **Install Link** para adicionar o bot ao servidor.

| Recurso | Permissões do bot |
| --- | --- |
| Respostas, cartões e histórico | Ver canais, enviar mensagens, inserir links, anexar arquivos e ler histórico de mensagens |
| Música | Conectar e falar no canal de voz |
| Auditoria e limpeza | Ver registro de auditoria e gerenciar mensagens |
| Cargos e moderação | Gerenciar cargos, expulsar membros, banir membros e mover membros conforme o uso |

Confira também as permissões específicas de cada canal. Para atribuir cargos ou moderar membros, posicione o cargo do bot acima dos cargos que ele precisa gerenciar.

## 3. Instalar as dependências e criar o .env

Instale os pacotes com `npm install`. Se o repositório incluir um `package-lock.json` sincronizado, você também pode usar `npm ci` para reproduzir as versões travadas.

Copie o modelo **apenas na primeira instalação**. Os comandos preservam um `.env` existente.

### Windows · PowerShell

```powershell
npm install
if (!(Test-Path .env)) { Copy-Item .env-example .env }
notepad .env
```

### Linux · Bash

```bash
npm install
test -f .env || cp .env-example .env
nano .env
```

Preencha o arquivo com suas credenciais. As duas primeiras variáveis são necessárias para o fluxo padrão de inicialização. As chaves dos jogos podem ficar vazias enquanto você testa o painel do Discord.

```dotenv
DISCORD_TOKEN=
CLIENT_ID=

PUBG_API_KEY=
STEAM_API_KEY=
LEETIFY_API_KEY=

VERSION=1.0.0
YT_DLP_PATH=./bin/yt-dlp.exe
```

**No Linux**, troque a última linha por `YT_DLP_PATH=./bin/yt-dlp`.

| Variável | Onde obter ou como usar |
| --- | --- |
| `DISCORD_TOKEN` | Token da aba **Bot**. Cole apenas o token, sem o prefixo `Bot`. |
| `CLIENT_ID` | ID numérico da aplicação. Não use o ID do servidor. |
| `PUBG_API_KEY` | [PUBG Developer Portal](https://developer.pubg.com/) para estatísticas, partidas e ranking. |
| `STEAM_API_KEY` | [Steam Web API](https://steamcommunity.com/dev/apikey) para perfis Steam do CS2. |
| `LEETIFY_API_KEY` | [Leetify](https://leetify.com/app/developer) para Gamers Club e pontuação Premier quando disponível. A consulta básica da Steam funciona sem essa chave. |
| `VERSION` | Versão exibida pelo bot. |
| `YT_DLP_PATH` | Caminho até o executável do yt-dlp, relativo à raiz do projeto ou absoluto. |

Se usar o Leetify, consulte as [diretrizes de atribuição](https://leetify.com/blog/leetify-api-developer-guidelines/). A variável opcional `LEETIFY_BADGE_URL` aceita a URL HTTPS pública do selo oficial.

Para habilitar a opção **FACEIT** do `/cs profile`, acrescente `FACEIT_API_KEY=` ao `.env` e preencha com uma chave do [FACEIT Developer Portal](https://developers.faceit.com/). Essa variável é opcional e não consta no modelo.

> [!IMPORTANT]
> Mantenha as credenciais somente no `.env` local. O arquivo `.env-example` deve continuar sem tokens. Se uma credencial for publicada, revogue-a e gere outra.

## 4. Configurar música (opcional)

Se quiser testar apenas os comandos de jogos e administração, avance para a [inicialização](#5-iniciar-e-validar).

O player usa **yt-dlp** para obter o áudio e aponta diretamente para a pasta **bin/ffmpeg**. Os executáveis `ffmpeg` e `ffprobe` precisam estar disponíveis nessa pasta. Se já estiverem presentes e forem compatíveis com o seu sistema, basta verificar as versões.

### Windows · PowerShell

1. Execute `New-Item -ItemType Directory -Force bin/ffmpeg` na raiz do projeto.
2. Baixe [yt-dlp.exe](https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe) e salve em `bin/yt-dlp.exe`.
3. Baixe uma [compilação do FFmpeg para Windows](https://ffmpeg.org/download.html#build-windows). Extraia o pacote e copie **ffmpeg.exe** e **ffprobe.exe** da pasta interna `bin` para `bin/ffmpeg/` do projeto.
4. Mantenha `YT_DLP_PATH=./bin/yt-dlp.exe` e verifique os executáveis.

```powershell
.\bin\yt-dlp.exe --version
.\bin\ffmpeg\ffmpeg.exe -version
.\bin\ffmpeg\ffprobe.exe -version
```

### Linux · Ubuntu ou Debian em x86-64

```bash
sudo apt update
sudo apt install -y curl ffmpeg
mkdir -p bin/ffmpeg
ln -s "$(command -v ffmpeg)" bin/ffmpeg/ffmpeg
ln -s "$(command -v ffprobe)" bin/ffmpeg/ffprobe
curl -fL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o bin/yt-dlp
chmod +x bin/yt-dlp
./bin/yt-dlp --version
./bin/ffmpeg/ffmpeg -version
./bin/ffmpeg/ffprobe -version
```

Em ARM64, use `yt-dlp_linux_aarch64` no lugar de `yt-dlp_linux` na URL. Confira as demais [versões do yt-dlp](https://github.com/yt-dlp/yt-dlp/releases/latest) se usar outra arquitetura. No `.env`, confirme `YT_DLP_PATH=./bin/yt-dlp`.

## 5. Iniciar e validar

Os comandos são iguais no Windows e no Linux.

```sh
npm run db:init
npm start
```

O primeiro comando lê `database/schema.sql`, inicializa o SQLite em `database/bot.db` e exibe `SQLite pronto.`. O próprio bot também inicializa o banco ao carregar o módulo. Não é preciso instalar um servidor de banco de dados.

**Atenção ao registro global.** O script `npm start` executa `node deploy-commands.js` e depois `node index.js`. O registro substitui a lista global de comandos da aplicação indicada por `CLIENT_ID`, inclusive em outros servidores que usam a mesma aplicação.

1. Confira no terminal se aparecem **Comandos registrados com sucesso!** e **Bot NTMC está online**. Se aparecer apenas a segunda mensagem, verifique os erros de registro.
2. No Discord, digite `/comandos`. O guia aparece apenas para você e mostra as opções conforme suas permissões.
3. Execute `/stats` para conferir o estado do bot. Com as chaves configuradas, teste também `/pubg profile` ou `/cs profile`.

Para encerrar, pressione **Ctrl+C**. O bot local fica disponível enquanto o processo estiver rodando e o computador estiver conectado. Para reiniciar sem registrar os comandos novamente, use `node index.js`. Após adicionar, remover ou renomear comandos, use `npm start`.

## Comandos

| Categoria | Comandos |
| --- | --- |
| Guia privado e diagnóstico | `/comandos`, `/stats` |
| Counter-Strike 2 | `/cs profile` com Steam por padrão, FACEIT ou Gamers Club |
| PUBG | `/pubg profile`, `/pubg matches`, `/pubg clip`, `/pubg status` |
| Ranking PUBG | `/rank top`, `/rank list` |
| Música | `/music` |
| Gestão do ranking | `/rank add`, `/rank remove`, `/rank reset` |
| Moderação | `/clear`, `/say`, `/mod ban`, `/mod kick`, `/mod block`, `/mod unblock` |
| Configuração | `/config welcome`, `/config logs`, `/config autorole`, `/config music`, `/config pubg-news` |
| Auto-kick | `/autokick set`, `/autokick list`, `/autokick clear` |

## Solução de problemas

| Sintoma | O que conferir |
| --- | --- |
| PowerShell bloqueia `npm.ps1` | Use `npm.cmd install`, `npm.cmd run db:init` e `npm.cmd start`. |
| Falha na instalação de `canvas` ou `better-sqlite3` | Confira a versão e a arquitetura do Node.js. Se o npm tentar compilar, consulte os requisitos do [node-canvas](https://github.com/Automattic/node-canvas#compiling) e do [node-gyp](https://github.com/nodejs/node-gyp#installation). |
| `Used disallowed intents` | Ative os dois intents privilegiados na aba **Bot**, salve e reinicie. |
| Bot online, mas sem comandos | Confira o log do registro, o `CLIENT_ID`, a aplicação do token e o escopo `applications.commands`. |
| SQLite não abre | Verifique se `database/schema.sql` existe e se o processo pode gravar em `database/`. |
| Música com erro `ENOENT` ou `EACCES` | Confira os três executáveis da etapa 4 e a permissão de execução no Linux. |
| Erro de codificador Opus | Se o log indicar que falta uma biblioteca Opus, execute `npm install opusscript` e reinicie. |
| Cartão de CS2 sem Premier | Confira a chave e a disponibilidade do perfil no Leetify. O rating pode estar ausente mesmo com as estatísticas da Steam disponíveis. |

## Dados locais e testes

O `.gitignore` exclui `.env`, `node_modules/` e os arquivos locais do SQLite. Para transferir os dados do servidor, pare o bot e faça backup do banco antes de mover a instalação. Clonar o repositório cria uma instalação sem esses dados.

Se a pasta `tests/` estiver presente, execute `node --test` para rodar os testes. O script `npm test` do projeto ainda não está configurado.

## Licença

ISC, conforme declarado no `package.json`.

Todos os direitos reservados

Snoow - 2027 - NTMC Clan
