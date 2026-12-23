# CHANGELOG — NTMC

Histórico das atualizações, com foco em estabilidade, segurança, desempenho e manutenção.

### ⚡ Cache e otimização das APIs

- Implementado cache compartilhado em memória para consultas de perfis, partidas, ranking e status das APIs.
- Adicionado compartilhamento de consultas simultâneas idênticas, evitando requisições duplicadas.
- Definida validade de dois minutos para dados de jogos e de um minuto para status dos serviços.
- Preservado o cache de temporada PUBG de até seis horas.
- Adicionados limites de concorrência por serviço, timeout de espera e tratamento de HTTP 429 com suspensão temporária de novas consultas.
- Limitado o cache a 256 entradas, 16 MiB de dados serializados e 2 MiB por entrada.
- Preservadas as alterações imediatas na composição do ranking e a persistência do melhor rating Premier observado.
- Mantida a geração dos cartões a cada consulta, reutilizando somente os dados externos.

### 🗄️ SQLite e persistência

- Otimizado o gerenciamento das configurações dos servidores.
- Implementado cache de configurações com invalidação após alterações, inclusive por outras conexões SQLite.
- Reduzidas consultas repetidas e gravações desnecessárias.
- Implementadas alterações seletivas nas listas de jogadores, canais bloqueados e regras existentes.
- Aprimoradas as transações de escrita com o modo IMMEDIATE e preservado o rollback em caso de falha.
- Adicionada proteção contra prototype pollution.
- Preservadas a ordem das listas, as restrições de unicidade e o isolamento entre servidores.
- Mantidos o schema, os dados existentes e a lógica do auto-kick, sem necessidade de migração.

### 🎨 Cartões e recursos gráficos

- Centralizado o carregamento dos recursos Canvas, das fontes e das imagens.
- Implementado compartilhamento da arte PUBG entre os cartões de perfil, partidas e ranking.
- Padronizado o backend gráfico preferencial, com alternativa em caso de indisponibilidade.
- Adicionado suporte a artes PNG e WEBP, conforme a compatibilidade do backend.
- Melhorado o tratamento de nomes longos e emojis, com ajuste de largura dos textos e truncamento por grafemas.
- Adicionada fonte alternativa quando a fonte principal estiver indisponível.
- Aprimorado o welcome com limite de tamanho e timeout para download do avatar.
- Adicionado avatar alternativo e envio de saudação em texto quando a renderização ou o envio da imagem falhar.
- Preservadas as dimensões, cores, artes, fórmulas e composição dos cartões.

### 🛠️ Organização e manutenção

- Separado o registro global de slash commands da inicialização do bot.
- Atualizado o script `npm start` para apenas iniciar o NTMC.
- Adicionado `npm run deploy` para registrar os comandos quando suas definições forem alteradas.
- Configurado `npm test` para executar a suíte completa de testes.
- Adicionado `npm run check` para verificar a sintaxe JavaScript.
- Implementada validação das variáveis obrigatórias antes da inicialização, sem expor credenciais nos erros.
- Aprimorada a validação de módulos e comandos duplicados, incluindo proteção contra deploy vazio e código de saída de erro em caso de falha.
- Implementado encerramento coordenado via SIGINT e SIGTERM, com prazo global de 20 segundos.
- Adicionado encerramento do monitor de notícias, cancelamento de operações de música e clipes e fechamento ordenado da conexão com o Discord e do SQLite.
- Adicionadas configurações opcionais de ESLint e Prettier, sem reformatação em massa.
- Atualizados o README e o `.env-example`, incluindo as variáveis opcionais de FACEIT e Leetify.

### 🧪 Testes automatizados

| Sistema | Aprovados |
| --- | ---: |
| Etapas 01 a 05 — Segurança e estabilidade | 151/151 |
| Etapa 06 — Cache das APIs | 37/37 |
| Etapa 07 — SQLite | 37/37 |
| Etapa 08 — Recursos gráficos | 37/37 |
| Etapa 09 — Organização e manutenção | 49/49 |
| **Subtotal das nove etapas** | **311/311** |
| Testes originais do projeto | 47/47 |
| **Total da suíte completa** | **358/358** |

- Adicionados 160 testes de regressão nas etapas 06 a 09.
- Suíte completa aprovada no ambiente do mantenedor, sem falhas reportadas.
- Validação funcional das etapas 06 a 08 aprovada pelo mantenedor.
- Validação funcional final da etapa 09 no Discord pendente.

### 📦 Compatibilidade

- Nenhuma nova dependência obrigatória.
- Nenhuma alteração no schema ou migração obrigatória do banco de dados.
- Nenhum novo slash command obrigatório.
- Preservadas as artes, fontes e funcionalidades existentes.
- Mantida a lógica original do auto-kick.
- Alterado o fluxo de inicialização: utilizar `npm start` normalmente e `npm run deploy` somente quando houver mudanças nas definições dos comandos.

---

## Stability & Security Update — Etapas 01 a 05

Atualização dedicada ao aprimoramento da segurança, estabilidade, desempenho e confiabilidade do NTMC, preservando suas funcionalidades existentes.

### 🛡️ Segurança e permissões

- Implementada uma camada centralizada de autorização para comandos administrativos.
- Reforçada a validação de permissões durante a execução dos comandos.
- Adicionada revalidação de permissões nos formulários de moderação.
- Aplicado o bloqueio de canais aos modais e controles musicais.
- Implementada proteção global contra notificações de menções indesejadas.
- Preservadas as notificações individuais nas mensagens de boas-vindas.

### 🌐 Requisições HTTP

- Corrigido o timeout durante a leitura do conteúdo das respostas HTTP.
- Adicionado suporte a sinais externos de cancelamento.
- Preservado o timeout padrão de 8 segundos.
- Melhorado o controle de requisições interrompidas.

### 📰 PUBG News

- Adicionada proteção contra SSRF.
- Implementada validação de domínios, endereços IP e redirecionamentos.
- Adicionado controle de tamanho durante downloads.
- Implementado cache compartilhado de imagens por ciclo.
- Impedida a sobreposição das verificações automáticas.
- Melhorada a sincronização das configurações de notícias.
- Adicionada publicação alternativa sem imagem em caso de falha no anexo.
- Reduzidas requisições e downloads desnecessários.

### 🎵 Player musical

- Reestruturado o gerenciamento das sessões de reprodução.
- Corrigidas condições de corrida entre eventos do player.
- Melhorado o cancelamento de pesquisas e downloads.
- Impedida a interferência de operações antigas em novas sessões.
- Adicionado limite global de dois downloads simultâneos.
- Adicionado limite de 30 minutos por música.
- Implementado timeout de 15 segundos para pesquisas.
- Implementada desconexão automática após cinco minutos com a fila vazia.
- Melhorado o tratamento de perdas de conexão.
- Aprimorada a limpeza de arquivos temporários.
- Melhorado o gerenciamento dos painéis e controles musicais.

### 🎬 PUBG Clip

- Padronizada a configuração dos executáveis yt-dlp, FFmpeg e FFprobe.
- Otimizada a qualidade dos downloads de vídeo.
- Implementada conversão adaptativa ao limite de tamanho dos anexos.
- Reduzido o limite global para dois clipes simultâneos.
- Adicionado monitoramento do armazenamento temporário.
- Aprimorado o gerenciamento de subprocessos.
- Melhorada a validação dos dados recebidos do PUBG Report.
- Reforçada a liberação segura das vagas de processamento.
- Preservado o link original da Twitch como alternativa em caso de falha.

### 🧪 Testes automatizados

| Sistema | Aprovados |
| --- | ---: |
| Requisições HTTP | 8/8 |
| Segurança e permissões | 37/37 |
| PUBG News | 40/40 |
| Player musical | 34/34 |
| PUBG Clip | 32/32 |
| **Total** | **151/151** |

- Adicionados testes de regressão para os sistemas atualizados.
- Validadas as correções em ambiente automatizado.
- Validação funcional no Discord concluída com sucesso, sem erros no console, conforme os testes reais realizados pelo mantenedor.

### 📦 Compatibilidade

- Nenhuma nova dependência obrigatória.
- Nenhuma alteração na estrutura do banco de dados.
- Nenhum novo comando obrigatório.
- Nenhuma alteração no sistema de auto-kick.
- Preservada a compatibilidade com as funcionalidades existentes.

---

**NTMC Clan - 2027**
