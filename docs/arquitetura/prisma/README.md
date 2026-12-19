# Libera Aí · Modelo físico aprovado · v0.33

**P01 a P04 aprovadas em 18 de dezembro de 2026.** O modelo preserva o [DER de 19 tabelas](../der.md) e reúne [19 modelos Prisma](schema.prisma), [configuração](prisma.config.ts), [SQL complementar](complemento.sql) e testes isolados. Os arquivos servem de referência para incorporar o modelo ao futuro monorepo. A migração foi aplicada apenas em ambiente descartável.

## P01 · Nomes e tipos

Usei Prisma e Client 7.10.1 com o adaptador PostgreSQL, Node 24 e PostgreSQL 17.12 no ensaio em contêiner. A versão de PostgreSQL é compatível com a [geração adotada no Compose do Supabase](https://supabase.com/changelog/46080-self-hosted-supabase-upgrading-from-pg-15-to-17-breaking-change). O banco da VPS ainda precisa ser conferido.

| Informação | Prisma e PostgreSQL | Aplicação |
|---|---|---|
| Nome físico | `Solicitacao` → `app.solicitacao` com `@@map` e `@@schema` | `valorCentavos` → `valor_centavos` com `@map` |
| ID local | `BigInt` com `autoincrement()` para 16 IDs próprios | O SQL gerado usa `BIGSERIAL`. JSON e URL usam texto decimal. O adaptador converte antes da serialização. |
| Chaves derivadas | `Decisao` e `Proposta` compartilham o ID do pedido. `EvidenciaDecisao` tem chave dupla. | No máximo uma decisão e uma proposta por pedido. |
| Auth e correlação | `String @db.Uuid` | UUID externo em `auth_id`. UUIDs distintos para cadastro, recuperação e envio. |
| Valores e taxas | `Int` em centavos e pontos-base | R$ 24.000 = 2400000. A taxa mensal de 1% é 100 no banco e `"0.01"` no contrato. Usar aritmética ampliada nos produtos e somas. |
| Instantes | `DateTime @db.Timestamptz(3)` | Precisão de milissegundos, UTC no transporte e calendário de Brasília. |
| Tipos fechados | Nove enums no esquema `app` | Mapear nomes internos, como `PENDENTE_DOCUMENTACAO`, para os rótulos públicos. Exigir migração ao alterar um enum. |
| CPF e textos | `varchar(11)`, `varchar(200)`, `varchar(1000)` ou `text` | Preservar zeros, validar dígitos, normalizar texto e aplicar limites no caso de uso. |
| Sessão e comprovantes | `bytea` para tokens cifrados. `jsonb` só no resultado da confirmação. | Salvar resposta mínima de idempotência, sem links temporários, segredos ou conteúdo do arquivo. |

Os modelos gerados ficam na infraestrutura. As portas continuam usando tipos próprios da aplicação. O domínio recebe valores já convertidos e permanece independente do Prisma.

## P02 · Regras divididas entre Prisma, SQL e casos de uso

| Garantia | Prisma e SQL | Responsabilidade da aplicação |
|---|---|---|
| M01 | Sequência única por pedido, 10 pares válidos, forma do evento, textos obrigatórios e privilégio de inserção e consulta no histórico. | Validar autor e versão, preservar a sequência sem lacunas, comparar o estado à última transição e gravar tudo na mesma transação. |
| M02 | Chave de envio única por titular. Onze FKs compostas conferem o pedido, uma delas inclui também o documento. Um item aceita uma única versão. | Conferir o titular e o resumo normalizado antes de repetir o protocolo. Serializar o fechamento dos itens, garantir quantidade mínima e versão vigente. Definir o conteúdo do comprovante e limpar objetos órfãos. |
| M03 | Minuta vazia ou completa, no estado permitido, com faixas válidas. PK compartilhada e soma exata do cronograma na proposta. | Autorizar edições só em análise, limpar ao decidir ou cancelar e revalidar Price, valor original, maior parcela, renda e prazo de aceite. |
| M04 | CPF, e-mail, referência e UUID únicos. Conta ativa exige ID válido do Auth. Políticas na tabela de usuários restringem o ciclo de cadastro. | Conferir dígitos, reservar, criar a identidade no serviço privado e reconciliar com prova confiável. Nunca desfazer reserva incerta. |
| Relógio | Quatro índices únicos parciais cobrem intervalo ativo, pendência aberta, renda vigente e documento por categoria inicial. Exclusão GiST com `btree_gist` impede intervalos sobrepostos por pedido. | Abrir, pausar, retomar e encerrar nos momentos corretos. Intervalos contíguos são válidos. Somar os tempos uma vez por pedido. |

Usar [SQL complementar nas migrações](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features) para FKs externas, verificações, índices parciais, [exclusão de intervalos](https://www.postgresql.org/docs/17/rangetypes.html#RANGETYPES-CONSTRAINT) e permissões. A composição evita depender de recursos experimentais. Revisar os índices com consultas representativas antes da publicação.

## P03 · Limite entre app e Auth

A API acessa o Auth pelo serviço privado. Só a [chave primária externa](https://supabase.com/docs/guides/auth/managing-user-data) participa da FK `usuario.auth_id → auth.users.id`, criada pelo SQL com `RESTRICT`. As 37 FKs internas vivem no Prisma. Só `app` está listado em `schemas`.

**Limitação observada.** O Prisma 7.10.1 recusou comparar diretamente o banco com o arquivo quando encontrou uma FK para o esquema externo ausente em `schemas`. A decisão aprovada adota o fluxo abaixo.

1. Provisionar `app` privado, extensão `btree_gist` e papéis fora da API. Dar ao migrador propriedade de `app`, uso de `auth` e permissão de referência somente a `auth.users(id)`. Configurar `?schema=app` na conexão de migração. Verificar que os papéis do Supabase não recebem acesso indevido por herança ou permissões padrão.
2. Para a primeira versão, gerar o SQL com `prisma migrate diff --from-empty --to-schema schema.prisma --script`. O ensaio remove a criação redundante de `app`, fixa o caminho de busca e junta o SQL complementar na mesma transação. A tabela técnica `_prisma_migrations` fica fora das 19 entidades.
3. Em alterações, comparar o arquivo anterior e o novo com `--from-schema` e `--to-schema`. Revisar o SQL adicional de cada mudança, incluindo renomeações e preservação de dados. Nunca reaplicar todo o complemento inicial. Versionar o arquivo de migração revisado no futuro monorepo.
4. Recriar uma base descartável e aplicar a sequência com `prisma migrate deploy`. Testar o catálogo físico, as permissões e uma atualização com dados existentes antes de publicar. Evitar `db push`, `db pull` e `migrate dev` diretamente sobre a instalação compartilhada.

**Custo.** Comparar arquivos não detecta alterações manuais no banco. O histórico de migrações e a inspeção do catálogo PostgreSQL devem cobrir essa diferença. A alternativa avaliada usaria [tabelas externas do Prisma](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/externally-managed-tables), recurso em prévia que exigiria revisar o tratamento dos demais objetos de `auth`.

## P04 · Permissões e transações

O papel `libera_api` não é dono das tabelas, não ignora RLS e não recebe acesso ao Auth ou à tabela de migrações. O ensaio limita a escrita por coluna e aplica [políticas de linha](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) em `usuario` para criar clientes pendentes, ativar contas, configurar a primeira pergunta do analista e remover só reservas sem vínculo. Um gatilho protege o vínculo existente. O procedimento administrativo cria os analistas separadamente. A API continua responsável pela autorização por usuário, titular e analista atual. A credencial de serviço compartilhada não identifica o usuário final.

Na escrita, primeiro bloquear brevemente a linha do pedido, renovar a verificação de autorização e então conferir a versão e os fatos usados no cálculo. O ensaio usa `ReadCommitted` e `SELECT … FOR UPDATE` parametrizado. A transação grava a mudança e sua trilha ou desfaz ambas. Cálculos Price e chamadas externas ficam fora do bloqueio.

## Como reproduzir

Na raiz, com Bash, tar e Docker, execute `bash docs/arquitetura/prisma/validar.sh`. Com Podman, use `CONTAINER_ENGINE=podman bash docs/arquitetura/prisma/validar.sh`. A primeira montagem baixa as dependências do ensaio. A imagem de teste fica em cache.

O [script](validar.sh) cria dois contêineres sem porta publicada e compartilha somente a rede isolada do PostgreSQL com o executor. A autenticação local sem senha existe apenas nesse ambiente descartável. O teste cria uma tabela mínima `auth.users(id uuid)`, aplica a migração temporária duas vezes e descarta o banco. Nenhum segredo da VPS é necessário.

| Verificação | Resultado observado com Podman |
|---|---|
| Validação e geração do cliente | 19 modelos, 156 colunas e 38 FKs na base, incluindo a externa |
| Diferença entre arquivos | Uma alteração de índice gerou apenas a criação esperada |
| Aplicação repetida | Uma migração aplicada e nenhuma pendente na segunda execução |
| [Integridade e permissões](ensaio.sql) | 32 rejeições esperadas, incluindo um caso inválido para cada FK composta |
| [Matriz de status](matriz.sql) | 10 pares aceitos e 39 recusados pelo banco |
| [Concorrência pelo Prisma Client](disputa.mts) | Duas leituras da versão 7, uma gravação de risco confirmada e um conflito. Versão final 8. |

Os testes isolam restrições físicas com dados fictícios mínimos. Ainda faltam integração real com Supabase Auth e Storage, políticas efetivas da instalação, atualização de uma base anterior com dados e jornadas da API. O acesso ao daemon Docker local foi negado. O comando equivalente foi executado com Podman.
