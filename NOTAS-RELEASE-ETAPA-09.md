# NTMC — Stability, Performance & Maintenance Update

## Cache e desempenho (Etapa 06)

- Cache compartilhado de consultas, com TTL e limites de memória.
- Compartilhamento de consultas simultâneas, controle de concorrência e tratamento HTTP 429.
- Otimizações de perfis, histórico, ranking e status das APIs.

## Persistência (Etapa 07)

- Cache de configurações SQLite com invalidação e gravações seletivas.
- Transações de escrita, preservação da ordem das listas e proteção contra chaves indevidas.
- Compatibilidade com o banco existente; sem mudança no schema.

## Recursos gráficos (Etapa 08)

- Centralização de imagens, fontes, backend Canvas e funções de desenho.
- Ajuste automático de textos e suporte a PNG/WEBP quando disponível no backend.
- Alternativa para welcome sem avatar ou sem possibilidade de gerar/anexar a imagem.

## Organização e manutenção (Etapa 09)

- Separação entre `npm start` e `npm run deploy`.
- Configuração de `npm test` e `npm run check`.
- Validação das variáveis obrigatórias e diagnóstico de falhas sem expor mensagens externas.
- Carregamento de módulos com validação de comandos duplicados, inválidos ou lista vazia.
- Encerramento coordenado de notícias, música, clipes, Discord e SQLite, com prazo de 20 segundos.
- Configurações opcionais ESLint e Prettier, README e modelo de ambiente atualizados.

## Validação

- 49 novos testes de manutenção; 311 testes nas nove etapas, aprovados no ambiente de preparação.
- Suíte ampliada de 358 testes aprovada com adaptador gráfico local; a validação final com as dependências reais é necessária.
- Nenhuma nova dependência de produção, nenhuma migração do banco e nenhum novo slash command.
- Código do auto-kick preservado.
- Validação funcional da Etapa 09 no Discord pendente.
