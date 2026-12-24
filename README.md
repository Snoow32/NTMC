# NTMC • Bot para Discord

DISCORD APP NTMC. Consulte estatísticas, acompanhe o ranking do servidor, reproduza músicas em canais de voz e gerencie a comunidade pelo Discord.

[Instalação](#1-baixar-o-projeto) · [Discord](#2-configurar-o-discord) · [Configuração local](#3-instalar-as-dependências-e-criar-o-env) · [Música](#4-configurar-música-opcional) · [Execução](#5-iniciar-e-validar) · [Comandos](#comandos) · [Painel web](#painel-web-opcional)

> [!IMPORTANT]
> Antes de iniciar o app, faça uma validação geral com `npm test` e `npm run check`.

> Consulte o [CHANGELOG](CHANGELOG.md) para as atualizações recentes.

## 1. Baixar o projeto

Instale o [Node.js 24 LTS com npm](https://nodejs.org/en/download). O mínimo declarado pelo projeto é **Node.js 22.12.0**; prefira o Node.js 24 LTS. Use o [Git](https://git-scm.com/downloads) para clonar ou baixe o ZIP pelo GitHub.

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
| Notificações de status | Ver canal e enviar mensagens no canal configurado |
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

Preencha o arquivo com suas credenciais. `DISCORD_TOKEN` é obrigatório para iniciar. `CLIENT_ID` é obrigatório apenas para registrar os comandos (`npm run deploy`). As chaves dos jogos podem ficar vazias enquanto você testa o painel do Discord.

```dotenv
DISCORD_TOKEN=
CLIENT_ID=

PUBG_API_KEY=
STEAM_API_KEY=
FACEIT_API_KEY=
LEETIFY_API_KEY=
LEETIFY_BADGE_URL=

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

Para habilitar a opção **FACEIT** do `/cs profile`, acrescente `FACEIT_API_KEY=` ao `.env` e preencha com uma chave do [FACEIT Developer Portal](https://developers.faceit.com/). Essa variável é opcional e já consta no modelo.

> [!IMPORTANT]
> Mantenha as credenciais somente no `.env` local. O arquivo `.env-example` deve continuar sem tokens. Se uma credencial for publicada, revogue-a e gere outra.

## 4. Configurar música (opcional)

Se quiser testar apenas os comandos de jogos e administração, avance para a [inicialização](#5-iniciar-e-validar).

O player musical e o PUBG Clip utilizam **yt-dlp**, FFmpeg e FFprobe. O caminho do yt-dlp é configurado em `YT_DLP_PATH`; os dois serviços procuram FFmpeg em **bin/ffmpeg**. Os executáveis `ffmpeg` e `ffprobe` precisam estar disponíveis nessa pasta. Se já estiverem presentes e forem compatíveis com o seu sistema, basta verificar as versões.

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

**Na primeira instalação:**

```sh
npm run db:init
npm run deploy
npm start
```

`db:init` inicializa o SQLite em `database/bot.db`. O próprio bot também inicializa o banco ao carregar o módulo. Não é necessário instalar um servidor de banco de dados.

**Atenção ao registro global:** `npm run deploy` substitui a lista global de comandos da aplicação indicada por `CLIENT_ID`, inclusive em outros servidores que usam a mesma aplicação. Use uma aplicação de testes para validar alterações. Um deploy com erro retorna código de saída 1; não execute `npm start` como se o deploy tivesse funcionado.

Depois da primeira instalação, `npm start` (ou `node index.js`) inicia o bot **sem registrar comandos**. Só execute `npm run deploy` quando criar, remover, renomear ou alterar a definição de um slash command.

1. Depois do deploy, confira a mensagem **Comandos registrados com sucesso!**. Após iniciar, confira **Bot NTMC está online**.
2. No Discord, digite `/comandos`. O guia aparece apenas para você e mostra as opções conforme suas permissões.
3. Execute `/status` e teste as integrações configuradas. Chaves opcionais ausentes geram apenas um aviso; não impedem a inicialização.

Para encerrar, pressione **Ctrl+C** uma vez. O bot para de aceitar novos eventos, interrompe o monitor de notícias, solicita cancelamento das sessões de música e clipes, aguarda operações em curso e fecha Discord e SQLite. Há um prazo global de 20 segundos; se for excedido, o processo termina com erro e podem restar temporários. Aguarde o encerramento antes de reiniciar ou fazer backup do banco. O encerramento completo de subprocessos externos depende do sistema operacional.

## Comandos

| Categoria | Comandos |
| --- | --- |
| Guia privado e diagnóstico | `/comandos`, `/status` |
| Counter-Strike 2 | `/cs profile` com Steam por padrão, FACEIT ou Gamers Club |
| PUBG | `/pubg profile`, `/pubg matches`, `/pubg clip`, `/pubg status` |
| Ranking PUBG | `/rank top`, `/rank list` |
| Música | `/music` |
| Gestão do ranking | `/rank add`, `/rank remove`, `/rank reset` |
| Moderação | `/clear`, `/say`, `/mod ban`, `/mod kick`, `/mod block`, `/mod unblock` |
| Configuração | `/config welcome`, `/config logs`, `/config autorole`, `/config music`, `/config pubg-news`, `/config status` |
| Auto-kick | `/autokick set`, `/autokick list`, `/autokick clear` |

### Notificações de status do bot

- `/status` exibe as informações do bot, do servidor e dos serviços (antigo `/stats`). O comando continua disponível para membros comuns.
- `/config status channel:#status status:Enable` ativa os avisos automáticos em um canal de texto. Apenas administradores podem configurar. O bot envia uma mensagem de teste e salva a configuração se o envio for confirmado.
- `/config status channel:#status status:Disable` desativa os avisos de todo o servidor. Se o canal antigo tiver sido excluído, selecione outro canal de texto para executar o Disable.
- O canal precisa permitir **Ver Canal** e **Enviar Mensagens** ao bot. Recomenda-se um canal acessível à equipe administrativa, pois recebe avisos operacionais.

Os avisos incluem inicialização, encerramento solicitado (antes de desconectar), falhas críticas não tratadas, falhas nas tarefas de inicialização, erros do cliente Discord e interrupções prolongadas do gateway (15 segundos), com aviso de recuperação. Erros comuns de comandos não disparam avisos. Os alertas não contêm mensagens brutas de erros, stack traces ou credenciais.

As configurações e o marcador da última execução ficam no SQLite. Se o host desligar abruptamente, perder a internet, ou o processo for finalizado à força, o bot pode não conseguir avisar naquele instante. Na próxima inicialização, informa se a execução anterior não terminou normalmente. Uma falha anterior ao acesso ao banco não pode ser registrada. Avisos são entregues na medida em que o Discord/REST estiver disponível; não substituem monitoramento externo de uptime. Use uma única instância do bot por banco de dados.

**Após atualizar esta funcionalidade:** execute `npm run deploy` uma vez para registrar `/status` (substitui `/stats`) e o novo `/config status`. A inicialização criará duas novas tabelas no SQLite, sem alterar as tabelas e configurações existentes. Faça backup do banco antes de atualizar.

## Painel web (opcional)

O dashboard permite gerenciar o NTMC pela internet **quando hospedado com HTTPS**, ou localmente para desenvolvimento. É um processo separado do bot e utiliza o mesmo `database/bot.db`. Não cria outro cliente Gateway nem exige nova dependência.

### Configurar o login Discord

1. Abra a aplicação do NTMC no [Discord Developer Portal](https://discord.com/developers/applications). Em **OAuth2**, copie o **Client Secret** para `DISCORD_CLIENT_SECRET` no seu `.env` privado. Não é o token do bot.
2. Em **OAuth2 → Redirects**, adicione exatamente `http://localhost:3000/auth/discord/callback` e salve. Se escolher outra porta/origem, registre a URL correspondente.
3. Acrescente ao `.env` (não substitua os valores existentes):

```dotenv
DISCORD_CLIENT_SECRET=
DASHBOARD_PORT=3000
DASHBOARD_ORIGIN=http://localhost:3000
```

O painel usa também `CLIENT_ID` e `DISCORD_TOKEN` da mesma aplicação. Nunca publique esses valores nem o banco. O login usa OAuth2 Authorization Code com PKCE e os escopos `identify guilds`.

### Iniciar

Mantenha `npm start` em um terminal. Em outro, na mesma pasta:

```sh
npm run dashboard
```

Abra [http://localhost:3000](http://localhost:3000), clique em **Entrar com Discord** e autorize. O painel mostra servidores em que o NTMC está instalado e você é dono, tem **Administrador** (`ADMINISTRATOR`) ou **Gerenciar Servidor** (`MANAGE_GUILD`). A permissão real é verificada pela API do Discord em cada acesso e novamente antes de gravar; o nome de um cargo não concede acesso. Para quem não é dono, a ativação de auto-role respeita também a hierarquia do usuário. Quem tem apenas Gerenciar Servidor precisa ainda de Gerenciar Cargos para configurar auto-role (sem conceder permissões que não possui) e de Ver Registro de Auditoria para configurar auditoria. As sessões expiram em até uma hora e ficam apenas na memória do processo. O botão Sair encerra a sessão local; a autorização concedida à aplicação pode ser revogada no Discord em Aplicativos autorizados. O encerramento do painel não encerra o bot.

### Recursos

| Seção | Configuração |
| --- | --- |
| Boas-vindas | Canal de texto ou desativação |
| Auditoria | Canal, ativação e prazo de exclusão (0 = nunca, até 7 dias) |
| Auto-role | Cargos de membros e bots, com validação de hierarquia; o painel rejeita cargos com Administrator |
| Música | Canal de texto permitido, ou sem restrição |
| PUBG News | Canal e ativação |
| Status | Canal de avisos ou desativação |
| Canais bloqueados | Adição e remoção |
| Ranking PUBG (`/rank add`, `remove`, `reset`, `list`) | Consulta, adição por nick PUBG PC, remoção individual e limpeza com confirmação |
| Enviar mensagem (`/say`) | Seleção de canal de texto e envio de mensagem como NTMC, até 2.000 caracteres |
| Auto-kick (`/autokick set` e `list`) | Buscar membros, ativar e desativar pares e consultar regras ativas |

Cada cartão tem seu próprio botão Salvar; salve uma seção antes de editar a próxima. Não é preciso reiniciar o bot. O monitor de notícias usa a nova configuração no próximo ciclo e, se ativado pela web, estabelece a publicação mais recente como baseline, sem enviá-la imediatamente. Para enviar a notícia atual na ativação use `/config pubg-news`. O canal de status configurado pela web vale a partir do próximo evento, sem enviar mensagem de teste; `/config status` mantém a confirmação por mensagem. Uma operação já em andamento pode terminar no canal anterior.

### Enviar mensagem pelo painel

Selecione um servidor e, no cartão **Enviar mensagem**, escolha o canal de destino, escreva a mensagem e clique em **Enviar mensagem**. Assim como `/say` no Discord, esse recurso é exclusivo de donos e membros com permissão Administrador; Gerenciar Servidor sozinho não é suficiente. O backend verifica a autorização novamente, o canal do servidor, as permissões do NTMC e os canais bloqueados. O limite é de 2.000 caracteres e um envio a cada cinco segundos por servidor. Menções a usuários, cargos, `@everyone` e `@here` não disparam notificações. O painel não repete automaticamente uma tentativa de envio que falhou: se a confirmação não chegar, confira o canal antes de tentar novamente.

### Auto-kick pelo painel

Somente donos e administradores têm acesso ao cartão **Auto-kick de voz**, tal como os comandos `/autokick`. Busque o **membro kickado** e o **membro protegido** pelo início do nome de usuário ou apelido, ou pelo ID exato; selecione os resultados e clique em **Ativar regra**. A lista mostra somente as regras ativas, com paginação e botão **Desativar** para cada par. Se um membro sair do servidor ou seu nome estiver indisponível, o ID continua visível e a regra pode ser desativada. A busca limita a resposta a 20 membros. As alterações usam o mesmo SQLite dos comandos Discord, sem duplicar pares, sem reiniciar o bot e sem alterar a lógica do auto-kick. O recurso desconecta de um canal de voz, não expulsa do servidor; não há desconexão imediata ao cadastrar uma regra. As operações já em andamento podem utilizar a configuração anterior. O bot continua precisando de Ver Registro de Auditoria e Mover Membros nas chamadas aplicáveis. Para apagar todas as regras, use `/autokick clear` no Discord.

### Ranking PUBG pelo painel

O cartão **Jogadores cadastrados** lista os jogadores PUBG PC do servidor. Donos e administradores podem informar o nick exato, clicar em **Adicionar jogador**, ou usar **Remover** ao lado de cada nome. O cadastro consulta a API do PUBG (requer `PUBG_API_KEY`), utiliza o ID real da conta e mantém o limite de 10 jogadores e a prevenção de duplicatas do `/rank add`. Membros com apenas Gerenciar Servidor continuam com acesso somente à consulta. Para apagar todos os jogadores, clique em **Limpar ranking** e depois em **Confirmar limpeza** (ou **Cancelar**). A confirmação é válida por 60 segundos, vinculada à sessão e ao servidor; se a lista mudar antes da confirmação, atualize e confirme novamente. A operação remove somente o cadastro no ranking desse servidor, sem expulsar membros do Discord. O mesmo SQLite é utilizado por `/rank top`, `/rank list`, `/rank add`, `/rank remove` e `/rank reset`, sem reiniciar o bot. O painel e o bot possuem caches de API em processos separados; as estatísticas continuam sendo consultadas e os cartões gerados pelo bot.

O cabeçalho e o favicon utilizam `assets/ntmc/ntmc.jpg`, a arte local do NTMC. A logo do cabeçalho é exibida em formato circular, mantendo o fundo branco da imagem. Se ela estiver ausente ou inválida, o painel continua disponível sem o ícone. Reinicie o dashboard após substituir a imagem.

### Publicação segura

Por padrão, o processo escuta somente `127.0.0.1`. Outros dispositivos não podem acessá-lo diretamente. Para uso remoto, utilize um proxy reverso HTTPS configurado por você para `127.0.0.1:3000`, preservando o cabeçalho `Host` original, e configure `DASHBOARD_ORIGIN=https://SEU-DOMINIO` e o redirect correspondente no Discord (`https://SEU-DOMINIO/auth/discord/callback`). Não exponha a porta interna nem aceite HTTP público. Evite registrar a query string do callback OAuth e configure limites de requisições no proxy. O painel possui sessões HTTP-only, proteção CSRF, validação de origem, controle de concorrência e revalidação de permissões; não substitui uma revisão de segurança antes de expor o serviço publicamente. Não há hospedagem externa incluída.

O painel não requer registro de novos slash commands. Execute `npm run check` e `npm test` após instalar.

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

### Verificações de manutenção

```sh
npm run check
npm test
```

`check` valida a sintaxe dos arquivos JavaScript do projeto. `test` executa a suíte completa do Node.js (também disponível por `node --test`). Alguns testes precisam das dependências nativas e dos assets reais do repositório. Não é necessário conectar o bot ao Discord para rodar a suíte automatizada. Para testes funcionais, prefira uma aplicação separada de produção.

As configurações de ESLint e Prettier são opcionais e não acrescentam dependências ao bot. Para verificar os arquivos novos de manutenção sem modificar o código, use:

```sh
npm exec --package=eslint@9 -- eslint index.js deploy-commands.js utils/runtimeConfig.js utils/moduleLoader.js utils/lifecycle.js scripts/check.js
npm exec --package=prettier@3 -- prettier --check index.js deploy-commands.js utils/runtimeConfig.js utils/moduleLoader.js utils/lifecycle.js scripts/check.js
```

Esses comandos podem baixar as ferramentas do npm. O formatador pode reportar diferenças; use `--write` somente nos arquivos que deseja alterar, após revisar o Git diff. Não é necessário reformatar o projeto inteiro. A formatação do auto-kick não faz parte da atualização.

Não inclua `.env`, arquivos SQLite (inclusive `-wal` e `-shm`), backups ou tokens no Git. Com o bot parado, copie a pasta `database/` para um local privado. O script legado `db:migrate` só deve ser utilizado se o arquivo de migração correspondente estiver presente e após backup; não é necessário para iniciar uma instalação atual.

## Licença

ISC, conforme declarado no `package.json`.

Todos os direitos reservados

Snoow - 2027 - NTMC Clan
