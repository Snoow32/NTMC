# NTMC — Stability & Security Update

Atualização dedicada ao aprimoramento da segurança, estabilidade, desempenho e confiabilidade do NTMC, preservando suas funcionalidades existentes.

## 🛡️ Segurança e permissões

- Implementada uma camada centralizada de autorização para comandos administrativos.
- Reforçada a validação de permissões durante a execução dos comandos.
- Adicionada revalidação de permissões nos formulários de moderação.
- Aplicado o bloqueio de canais aos modais e controles musicais.
- Implementada proteção global contra notificações de menções indesejadas.
- Preservadas as notificações individuais nas mensagens de boas-vindas.

## 🌐 Requisições HTTP

- Corrigido o timeout durante a leitura do conteúdo das respostas HTTP.
- Adicionado suporte a sinais externos de cancelamento.
- Preservado o timeout padrão de 8 segundos.
- Melhorado o controle de requisições interrompidas.

## 📰 PUBG News

- Adicionada proteção contra SSRF.
- Implementada validação de domínios, endereços IP e redirecionamentos.
- Adicionado controle de tamanho durante downloads.
- Implementado cache compartilhado de imagens por ciclo.
- Impedida a sobreposição das verificações automáticas.
- Melhorada a sincronização das configurações de notícias.
- Adicionada publicação alternativa sem imagem em caso de falha no anexo.
- Reduzidas requisições e downloads desnecessários.

## 🎵 Player musical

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

## 🎬 PUBG Clip

- Padronizada a configuração dos executáveis yt-dlp, FFmpeg e FFprobe.
- Otimizada a qualidade dos downloads de vídeo.
- Implementada conversão adaptativa ao limite de tamanho dos anexos.
- Reduzido o limite global para dois clipes simultâneos.
- Adicionado monitoramento do armazenamento temporário.
- Aprimorado o gerenciamento de subprocessos.
- Melhorada a validação dos dados recebidos do PUBG Report.
- Reforçada a liberação segura das vagas de processamento.
- Preservado o link original da Twitch como alternativa em caso de falha.

## 🧪 Testes automatizados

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
- Validação funcional no Discord pendente.

## 📦 Compatibilidade

- Nenhuma nova dependência obrigatória.
- Nenhuma alteração na estrutura do banco de dados.
- Nenhum novo comando obrigatório.
- Nenhuma alteração no sistema de auto-kick.
- Preservada a compatibilidade com as funcionalidades existentes.

---

**NTMC Clan - 2027**