# Libera Aí · Diagrama entidade-relacionamento

Plano v0.40. Modelo de 19 tabelas e convenções técnicas aprovados. O [modelo físico aprovado em P01 a P04](prisma/README.md) foi exercitado em uma base isolada com uma tabela mínima para simular o Auth. A referência externa `auth.users` pertence ao Supabase. Indicadores lê dados confirmados sem manter tabelas de totais. Uma única consulta ao PostgreSQL separa envios e decisões. Agrupar os intervalos por pedido antes de associá-los às decisões. As cinco funções puras recebem os fatos sem duplicar valores por intervalo ou evidência.

Cada seta indica quantos registros de destino podem estar ligados a um registro de origem. Por exemplo, uma solicitação pode ter zero ou uma decisão. A visão geral mostra apenas os vínculos principais. O catálogo de relacionamentos abaixo especifica a direção inversa e todos os papéis.

PK indica a chave primária e FK a chave estrangeira. O sinal ? indica um campo condicional ou opcional. Cada caixa destaca uma das chaves.

## Diagrama completo

![As 19 tabelas, as 38 relações e a referência externa ao Supabase Auth](der-completo.svg)

[Ampliar as chaves e relações](der-completo.svg) · [Exibir todos os campos](der-completo-campos.svg) · [PDF A3 com as chaves](der-completo.pdf) · [PDF A3 com todos os campos](der-completo-campos.pdf)

As setas terminam no campo que referencia a origem. As linhas roxas saem de `usuario` e as azuis saem de `solicitacao`. As demais são verdes. Um ponto indica ramificação. Um cruzamento sem ponto mantém os caminhos independentes. Cada chave estrangeira marcada com `?` aceita zero ou uma referência. As demais exigem uma. O número à direita indica a quantidade de registros de destino por origem. Em `evento_auditoria`, a chave `original_id` liga a retificação ao registro original da mesma tabela.

Em 11 vínculos, a coluna indicada pela seta faz parte de uma FK composta. FK¹ inclui também `solicitacao_id`. FK² inclui `solicitacao_id` e `documento_id`. As demais colunas da chave permanecem obrigatórias mesmo quando o último campo é opcional.

## Decisões de modelagem

### M01 · Estado e histórico

**RN09 · D10 · D16 · D17 · T04**

A trilha de status é imutável. Transferência não muda status. Retificação acrescenta uma nota interna e não altera a decisão.

Usar `solicitacao` para consultar o estado atual e manter os históricos específicos como prova de cada mudança. Gravar ambos na mesma transação. Se um registro obrigatório falhar, desfazer a operação inteira.

O último evento de criação ou transição deve coincidir com o status atual. O último destino de atribuição deve coincidir com o responsável atual. A decisão conserva o risco usado naquele momento. Não criar uma tabela para cada edição intermediária do risco.

Começar o pedido e a auditoria em 1. Incrementar `versao` uma vez por ação relevante de T04. A primeira atribuição também conta. Incrementar `sequencia` só ao acrescentar um evento. Garantir unicidade de pedido e sequência. Em divergência preexistente, interromper a alteração e investigar. Nunca reescrever o evento.

**Cenários de aceite**

- **Transferir de Ana para Bruno.** Pedido em análise · versão 7 · sequência 3 · relógio ativo. Alterar o responsável, acrescentar a atribuição e encerrar o intervalo de Ana. Versão 8 e sequência 3. O status continua Em análise. Bruno retoma o relógio manualmente.
- **Retificar uma observação.** Pedido encerrado · versão 7 · sequência 3. A responsável atual acrescenta uma justificativa ligada ao evento original. Versão 7 e sequência 4. Status, risco e mensagem ao cliente permanecem iguais.
- **Falha na gravação do evento.** Ana aprova a versão 7. A inserção do evento falha. Reverter a decisão, a proposta, as evidências e as mudanças do pedido e do intervalo. Permanece Em análise, versão 7 e sequência 3. Nenhuma aprovação entra no painel.

### M02 · Envio e documentos

**D04 · D06 a D08 · RN11 · T04 · T05 · T24**

A entrega parcial fica disponível imediatamente. Só o último item encerra a pendência. Uma correção exige outra versão. O mesmo cliente pode registrar vários pedidos.

Separar a identificação do envio inicial da confirmação de um item posterior. Antes de existir um pedido, o cliente gera uma chave por intenção de envio e a reutiliza se a resposta se perder. Depois, cada item da pendência já tem um identificador próprio.

**Envio inicial.** Tornar único o par titular e chave. O servidor calcula um resumo dos dados normalizados, da versão de catálogo confirmada e do conteúdo dos arquivos, sem depender dos nomes temporários do Storage. Mesma chave e mesmo resumo devolvem o protocolo original, mesmo se a taxa já mudou. Conteúdo diferente com a mesma chave gera 409. Um novo pedido intencional recebe outra chave. Uma tentativa que não chegou a ser gravada ainda precisa conferir a taxa vigente.

**Complementos.** Preservar documento, versão, arquivos, rodada, item e conferência de renda. Uma versão por item confirmado. Repetir a confirmação já gravada retorna o resultado original ao titular autorizado. A mesma chave com outro conteúdo ou uma segunda chave para item já atendido não cria versão extra. A conferência de renda perde validade ao pedir substituição do comprovante.

**Concorrência.** A entrega parcial não avança a versão do pedido enquanto a rodada permanecer aberta. Conferir o item e a rodada sob o mesmo controle de escrita do pedido. O último item fecha a rodada, incrementa a versão do pedido uma vez e registra uma transição. Arquivos temporários ficam privados e associados ao titular e à entrega. Após falha, limpar só objetos sem referência.

**Cenários de aceite**

- **A resposta do primeiro envio se perdeu.** O pedido #1042 foi criado. O navegador não recebeu a confirmação. Repetir a operação com a mesma chave e o mesmo conteúdo. Retornar #1042. Um pedido e um único evento inicial. Uma nova intenção, com outra chave, pode criar outro pedido.
- **Dois documentos enviados ao mesmo tempo.** Holerite e residência faltam na mesma rodada. O responsável já pediu uma substituição de renda. Confirmar os dois itens serializando o fechamento da rodada. Cada item fica visível após sua própria confirmação. Duas versões documentais, uma única volta a Em análise, com autoria do titular. O relógio permanece pausado e a renda precisa de nova conferência.
- **Comprovante de outro pedido.** A conferência pertence ao #1041. O analista tenta usá-la para aprovar o #1042. Validar a chave composta que identifica o pedido e a conferência. Recusar o vínculo, mesmo que os dois pedidos pertençam à mesma pessoa. Nenhuma decisão parcial.

### M03 · Minuta opcional

**D13 a D15 · D22 · T04**

Só o responsável pode alterar os termos. A oferta aprovada é única e imutável. O cliente só a recebe após aprovação. Uma alteração persistida dos termos altera a versão do pedido.

Permitir salvar explicitamente uma única minuta durante Em análise. Usar os três campos previstos no pedido para valor, taxa e prazo. Não salvar a cada tecla e não exigir minuta para aprovar diretamente.

Preencher ou limpar os três campos juntos. Validar as faixas de D14. Uma edição meramente local não afeta a versão. Salvar uma alteração efetiva ou descartar a minuta incrementa a versão uma vez. A minuta não inicia a validade e não entra no painel.

Preservar a minuta em transferência e durante Pendente Documentação. Bloquear edição fora de Em análise. Exigir nova conferência da renda quando aplicável. Recalcular e validar os termos e o responsável no momento de aprovar. Se os termos mudarem no próprio comando de aprovação, atualizar a versão apenas uma vez.

Limpar a minuta ao aprovar, reprovar ou cancelar, na mesma transação. Aceite válido da proposta gera o evento Contratada. O MVP dispensa cadastro de contrato e controle de pagamentos.

**Cenários de aceite**

- **Transferência com minuta salva.** Ana salvou R$ 24.000 a 1% por 24 meses. O pedido foi transferido. Bruno recebe os termos em preparação. Ana perde a permissão. O cliente ainda não recebe uma proposta. Bruno pode revisar e confirmar os termos. O prazo de sete dias ainda não começou.
- **A renda caiu.** Uma minuta prevê prestação de R$ 1.200. A renda conferida cai de R$ 4.000 para R$ 3.900. Após atualizar a versão, comparar a prestação com o novo limite de R$ 1.170. Bloquear a aprovação. A minuta pode ser ajustada. Nenhuma oferta ou decisão foi criada.
- **Aprovação direta.** O pedido não tem minuta. O responsável informa termos válidos e confirma a aprovação. Validar os dados vigentes e gravar a oferta, a decisão e o evento na mesma transação. Uma proposta, um incremento de versão e vencimento contado a partir da aprovação.

### M04 · Cadastro e Auth

**D09 · T01 · T22**

CPF e e-mail únicos em todos os perfis. Cadastro público de cliente em uma etapa, sem e-mail de confirmação. A API controla a sessão e o perfil. A recuperação continua por pergunta.

Reservar os dois identificadores no banco antes da chamada ao Supabase. Manter a conta em cadastro pendente até confirmar o vínculo com a identidade criada para aquela tentativa. Só então liberar o login.

**Reserva.** Restrições únicas independentes para CPF e e-mail normalizado. Gerar uma referência por tentativa no servidor e usar uma marca controlada pelo servidor no provedor, sem CPF, senha ou resposta. Validar essa correlação na integração real. A referência `cadastro_ref` é única. A identidade vinculada usa a PK UUID do Auth, única e obrigatória na conta ativa.

**Falha.** Se houver certeza de que nenhuma identidade foi criada nesta tentativa, desfazer só a reserva pendente correspondente. Se o resultado for desconhecido, reconciliar antes de tentar criar outra identidade. Um procedimento operacional restrito pode revisar tentativas pendentes. Nunca vincular ou remover uma identidade com base apenas em e-mail ou CPF.

**Retomada.** Uma repetição pública não substitui nome, credenciais nem resposta já registrados e não concede sessão. Se a correspondência for comprovada, concluir o vínculo original e exigir autenticação normal. Em caso de conflito sem prova, manter bloqueado até revisão. Não expirar reservas automaticamente enquanto houver uma criação em andamento ou resultado incerto.

[Supabase · criação pelo servidor](https://supabase.com/docs/reference/javascript/auth-admin-createuser) · [Referência à chave do Auth](https://supabase.com/docs/guides/auth/managing-user-data)

**Cenários de aceite**

- **Falha após criação no Auth.** A identidade foi criada, mas a API perdeu a conexão antes de ativar o perfil. Recuperar a tentativa pela referência confiável, conferir a identidade e concluir o vínculo sem alterar credenciais. Uma identidade, um perfil ativo. Enquanto a correspondência não for comprovada, nenhum acesso é liberado.
- **Dois cadastros com o mesmo CPF.** Dois envios simultâneos usam e-mails diferentes e o mesmo CPF. Somente uma reserva vence a restrição de unicidade do CPF. O outro fluxo para antes de criar a identidade. Uma conta. Repetir o teste com e-mail normalizado igual e CPFs diferentes.
- **E-mail já existe no provedor.** O Auth indica e-mail existente, sem prova de que aquela identidade pertence à tentativa atual. Preservar a identidade preexistente e bloquear o vínculo automático. Tratar a divergência pelo procedimento restrito. A conta preexistente permanece intacta. Nenhuma sessão é concedida à nova tentativa.

## Convenções técnicas

Usar o esquema privado `app`, tabelas no singular e colunas em português com `snake_case`. IDs locais em `bigint` gerados pelo banco, exceto chaves compartilhadas e compostas. O identificador do Supabase continua UUID. Nas URLs e no JSON, representar identificadores locais como texto decimal, por exemplo `"1042"`. Valores em centavos e a versão do pedido continuam números inteiros no contrato.

Preservar os 11 dígitos do CPF em texto, com zeros iniciais. Guardar instantes em `timestamptz`. O domínio calcula prazos e filtros em `America/Sao_Paulo`. Tipar status, risco e perfil no código e restringir os valores no banco. Risco ausente é nulo.

Testar primeiro um bloqueio curto da linha do pedido nas escritas que disputam o seu estado, incluindo o relógio. Conferir permissão antes de informar conflito de versão. Fazer cálculo Price e chamadas ao Auth ou Storage fora do bloqueio. Dentro da transação, revalidar todos os fatos usados para decidir.

Garantir no máximo uma pendência aberta, uma conferência vigente e um intervalo ativo por pedido, com índices únicos parciais. Também impedir sobreposição de períodos já fechados. Um índice de intervalo aberto, sozinho, não detecta essa sobreposição.

Separar o papel de migração do papel da API. No histórico, impedir alterações, exclusões, limpeza integral e cascata de exclusão. Na próxima etapa, mapear as garantias para o esquema e para migrações complementares quando preciso. Testar com o papel real de execução.

Priorizar índices das consultas de histórico por titular e data, fila por status e data, sequência de eventos e vencimento das ofertas. Revisar os planos das consultas antes de criar índices para cada combinação de filtros.

[PostgreSQL · índices parciais](https://www.postgresql.org/docs/current/indexes-partial.html) · [Bloqueios de linha](https://www.postgresql.org/docs/current/explicit-locking.html)

## Simplificação aprovada

**Catálogo.** Uma linha de `modalidade_versao` registra a modalidade e a taxa em uma vigência. Cada pedido aponta para uma única linha pelo campo `solicitacao.modalidade_versao_id`. Novas versões preservam a linha e o vínculo anteriores. Os filtros e o painel usam o código estável da modalidade.

**Cronograma Price.** Uma proposta inclui principal, taxa, prazo, prestação regular, última prestação, total e vencimento. A API devolve a lista de parcelas repetindo a prestação regular até o penúltimo mês e usando o valor final no último. A leitura não depende do catálogo vigente. No aceite, revalidar com os dados congelados da decisão.

- `total_centavos = (prazo_meses - 1) × parcela_regular_centavos + ultima_parcela_centavos`
- `max(parcela_regular_centavos, ultima_parcela_centavos) × 100 ≤ conferencia_renda.renda_centavos × 30`

A renda comprovada vem da conferência vinculada à decisão. Calcular em inteiros com capacidade suficiente para os produtos. Somente a aprovação cria proposta. A decisão permanece registrada após recusa ou vencimento.

## Visão geral

![Visão geral · Usuário → 0..N Solicitação. Modalidade → 0..N Solicitação. Solicitação → 2..N Documento. Solicitação → 0..1 Decisão. Solicitação → 1..N Evento. Documento → 0..N Versão. Decisão → 0..1 Proposta](der-geral.svg)

Um cliente pode enviar vários pedidos. Cada pedido nasce com pelo menos dois documentos e um evento de criação. Só uma decisão de aprovação gera proposta.

## Contas

![Contas · Supabase Auth → 0..1 Usuário. Usuário → 0..N Sessão. Usuário → 0..N Solicitação. Usuário → 0..N Recuperação](der-contas.svg)

O vínculo com o Supabase identifica a conta. A aplicação define os dois perfis. Um analista pode ser responsável por muitos pedidos. Cada pedido tem no máximo um responsável atual.

## Análise

![Análise · Modalidade → 0..N Solicitação. Usuário → 0..N Solicitação. Solicitação → 0..N Atribuição. Solicitação → 0..N Intervalo. Solicitação → 0..N Comentário](der-analise.svg)

Cada pedido aponta para uma versão da modalidade. A taxa daquele envio permanece disponível mesmo após uma mudança no catálogo. O histórico de atribuições registra as trocas e cada intervalo identifica quem trabalhou. Uma transferência encerra o intervalo ativo sem mudar o status.

## Documentos

![Documentos · Solicitação → 2..N Documento. Solicitação → 0..N Pendência. Documento → 0..N Versão. Documento → 0..N Item pendente. Pendência → 1..N Item pendente. Item pendente → 0..1 Versão. Versão → 1..3 Arquivo. Versão → 0..N Conferência](der-documentos.svg)

Um documento é um item lógico. Cada versão reúne de um a três arquivos confirmados. Um complemento novo pode aguardar sua primeira versão. A renda comprovada sempre aponta para a versão conferida.

## Decisão

![Decisão · Solicitação → 1..N Evento. Solicitação → 0..1 Decisão. Evento → 0..1 Decisão. Conferência → 0..1 Decisão. Decisão → 1..N Evidência. Versão → 0..1 Evidência. Decisão → 0..1 Proposta](der-decisao.svg)

A decisão fixa o risco e se liga ao evento, às evidências e, quando aplicável, à conferência de renda. O pedido admite uma decisão e, se aprovado, uma oferta. A proposta preserva prazo, prestação regular, última prestação e total.

## Auditoria

![Auditoria · Solicitação → 1..N Evento. Usuário → 0..N Evento. Solicitação → 0..N Acesso restrito. Arquivo → 0..N Acesso restrito](der-auditoria.svg)

A trilha de status e o registro de acessos têm finalidades diferentes. Uma retificação referencia o evento original do próprio pedido. Nem uma retificação nem uma leitura alteram o status.

## Dicionário lógico

Nomes em português no esquema privado `app`, identificadores locais `bigint` por identidade, chaves compartilhadas e compostas onde indicado e referência UUID ao Auth. Cada FK usa o tipo da chave de destino. Dinheiro em centavos inteiros, taxa mensal em pontos-base e instantes em `timestamptz`. Prazos e períodos usam `America/Sao_Paulo`.

### Supabase

#### `auth.users` · Supabase Auth

Referência externa ao esquema da aplicação. O Auth mantém as credenciais. A conta local ativa exige vínculo com uma identidade. A aplicação controla o perfil e desativa contas preservando autoria.

- **PK** `id (uuid)`
- **Integridade** Referenciar somente a PK do Auth. Impedir remoção em cascata dos registros de negócio.
- **Decisões** D09 · T01

### Identidade

#### `usuario` · Usuário

Cliente e analista compartilham a mesma tabela. O servidor gera cadastro_ref, reserva CPF e e-mail com situação pendente e só ativa a conta após confirmar o vínculo da tentativa com o UUID do Auth. Se houver dúvida, bloquear e reconciliar pela referência confiável. O cadastro público cria somente cliente. O analista configura a pergunta no primeiro acesso.

- **PK** `id`
- **FK** `auth_id?` → `auth.users`
- **Demais campos** `nome`, `cpf`, `email_normalizado`, `perfil`, `situacao`, `cadastro_ref`, `pergunta_codigo?`, `resposta_hash?`, `criado_em`
- **Integridade** Unicidade separada para cpf, email_normalizado, cadastro_ref e auth_id. Exigir auth_id em conta ativa. Validar dígitos do CPF e preservar zeros iniciais. E-mail sem espaços externos e em minúsculas. Pergunta e hash Argon2id com sal individual formam um par. Sem senha local.
- **Decisões** D09 · T01 · M04

#### `sessao` · Sessão

O cookie identifica uma sessão do servidor. Renovação, encerramento e invalidação após troca de senha são controlados por conta. A chave de criptografia fica fora da tabela.

- **PK** `id`
- **FK** `usuario_id` → `usuario`
- **Demais campos** `identificador_hash`, `tokens_cifrados`, `criada_em`, `expira_em`, `revogada_em?`
- **Integridade** Identificador em hash único. A sessão só vale enquanto ativa, dentro do prazo e vinculada a uma conta habilitada.
- **Decisões** D09 · T01

#### `autorizacao_recuperacao` · Recuperação

A autorização surge após acertar a pergunta. Serve para trocar a senha da conta vinculada. Não abre uma sessão. Consumir a autorização, invalidar as demais e revogar as sessões locais anteriores na mesma transação antes da chamada ao Auth. Uma falha externa não desfaz a revogação.

- **PK** `id`
- **FK** `usuario_id` → `usuario`
- **Demais campos** `tentativa_id`, `token_hash`, `emitida_em`, `expira_em`, `consumida_em?`, `invalidada_em?`
- **Integridade** Token em hash único, tentativa identificada e validade de cinco minutos. Consumo condicional único. Tratar falhas na troca externa sem reutilizar o token.
- **Decisões** D09 · T01

### Crédito

#### `modalidade_versao` · Modalidade

Cada linha é uma versão imutável da modalidade com a sua taxa. Usar a versão mais recente já vigente para o código escolhido. Conferir a vigência no servidor no instante da validação do novo envio. Uma versão diferente exige reconfirmação mesmo com taxa igual. Manter a versão conferida até a gravação. O pedido referencia a versão exata utilizada. A oferta tem taxa própria.

- **PK** `id`
- **Demais campos** `codigo`, `nome`, `versao`, `taxa_mensal_bps`, `vigente_desde`
- **Integridade** Unicidade de (codigo, versao) e de (codigo, vigente_desde). O código é estável para filtros e indicadores. Carga inicial idempotente de pessoal, consignado e veículos a 100, 80 e 120 pontos-base mensais. Simulações abandonadas não criam registros.
- **Decisões** D01–D03 · T02

### Solicitações

#### `solicitacao` · Solicitação

O pedido entra na fila como Solicitada após o envio completo. Preserva os dados originais e o alerta inicial. Risco e responsável começam vazios. Versão e sequência começam em 1. A chave de envio é única por cliente. Repetir a chave com o mesmo resumo devolve o protocolo original. Conteúdo diferente gera conflito 409. Uma alteração relevante incrementa a versão apenas uma vez. Envio parcial, comentário, pausa, acesso e retificação ficam fora desse contador.

- **PK** `id`
- **FK** `cliente_id` → `usuario`, `responsavel_id?` → `usuario`, `modalidade_versao_id` → `modalidade_versao`
- **Demais campos** `valor_centavos`, `prazo_meses`, `finalidade`, `renda_declarada_centavos`, `maior_parcela_centavos`, `alerta_inicial`, `chave_envio_inicial`, `resumo_envio_inicial`, `enviada_em`, `status`, `risco?`, `versao`, `minuta_valor_centavos?`, `minuta_taxa_bps?`, `minuta_meses?`
- **Integridade** Titular cliente e responsável opcional analista. Sete estados e três riscos válidos. Valor de 100.000 a 5.000.000 centavos, 6 a 48 meses, renda de 1 a 100.000.000 centavos, finalidade de 1 a 200 caracteres. Minuta opcional com os três termos juntos, nas faixas de D14. Apenas o responsável pode salvar ou descartar em Em análise. Manter na transferência e durante a pendência. Limpar ao decidir ou cancelar.
- **Decisões** D01–D05 · D10 · D13–D14 · T04 · M01–M03

#### `atribuicao` · Atribuição

Guarda o autor, quem era responsável e quem assumiu. A primeira atribuição parte de um pedido livre. A troca mantém o status e fecha o intervalo ativo. O responsável atual em solicitacao muda na mesma transação.

- **PK** `id`
- **FK** `solicitacao_id` → `solicitacao`, `autor_id?` → `usuario`, `origem_id?` → `usuario`, `destino_id` → `usuario`
- **Demais campos** `operador_ref?`, `motivo?`, `atribuida_em`, `versao`
- **Integridade** Um registro por pedido e versão de atribuição. Autor analista ou operador identificado, exclusivamente. Exigir motivo do operador. Bloquear troca em pedido encerrado.
- **Decisões** D10 · D17 · T04 · M01

#### `intervalo_analise` · Intervalo

Cada início ou retomada abre um intervalo. Pausa, transferência, pendência, decisão ou desistência encerram o intervalo que estiver aberto. Atribuir o pedido não inicia o tempo.

- **PK** `id`
- **FK** `solicitacao_id` → `solicitacao`, `analista_id` → `usuario`
- **Demais campos** `iniciado_em`, `encerrado_em?`, `motivo_fim?`
- **Integridade** Fim igual ou posterior ao início. No máximo um intervalo aberto por pedido e nenhum período sobreposto. Intervalos contíguos são permitidos. Pausar e retomar não alteram a versão do pedido.
- **Decisões** D17 · D19 · T04

#### `comentario` · Comentário

Uma conversa por solicitação. O titular pode escrever antes da atribuição. O responsável atual herda a conversa. Após o encerramento ou o vencimento da proposta, só leitura, inclusive se a rotina de expiração atrasar. Comentários não resolvem itens documentais.

- **PK** `id`
- **FK** `solicitacao_id` → `solicitacao`, `autor_id` → `usuario`
- **Demais campos** `perfil_autor`, `mensagem`, `criado_em`
- **Integridade** Texto de 1 a 1.000 caracteres após normalização. Autor titular ou responsável atual. Não inserir observações internas na conversa.
- **Decisões** D12 · T16

#### `documento` · Documento

Identifica o item pedido, como identidade, renda ou residência. Uma substituição gera outra versão do mesmo documento. Um complemento novo pode aguardar a primeira entrega.

- **PK** `id`
- **FK** `solicitacao_id` → `solicitacao`
- **Demais campos** `categoria`, `descricao`
- **Integridade** Cada solicitação nasce com um documento de identidade e um de renda, ambos entregues. No máximo um de cada categoria inicial por pedido. Permitir vários complementos distintos. Combinação única (solicitacao_id, id).
- **Decisões** D06–D08

#### `pendencia` · Pendência

Uma rodada reúne todos os itens solicitados na passagem para Pendente Documentação. A conclusão do último item faz o pedido voltar a Em análise. Se o cliente desistir, encerrar a rodada por cancelamento e manter o registro das faltas.

- **PK** `id`
- **FK** `solicitacao_id` → `solicitacao`, `analista_id` → `usuario`
- **Demais campos** `aberta_em`, `encerrada_em?`, `desfecho?`
- **Integridade** Uma rodada aberta por pedido, com ao menos um item. Não dispensar itens. Pedir outra rodada apenas em Em análise. Abrir e concluir a rodada alteram a versão do pedido. Combinação única (solicitacao_id, id).
- **Decisões** D08 · RN10 · RN11 · T04

#### `item_pendencia` · Item pendente

Liga uma rodada ao documento exigido. A ausência de uma versão confirmada para o item indica falta enquanto a rodada estiver aberta. O responsável já vê cada item entregue.

- **PK** `id`
- **FK** `(solicitacao_id, pendencia_id)` → `pendencia(solicitacao_id, id)`, `(solicitacao_id, documento_id)` → `documento(solicitacao_id, id)`
- **Demais campos** `instrucao`
- **Integridade** Par único de pendência e documento, ambos do mesmo pedido. A entrega de outro item não substitui este. No máximo uma versão pode atender ao item. Combinação única (solicitacao_id, documento_id, id).
- **Decisões** D06–D08 · RN11 · T05 · M02

#### `versao_documento` · Versão

A primeira entrega de RG ou CNH e holerite ou extrato ocorre no envio inicial. Depois, toda entrega exige item pendente, inclusive a primeira versão de um complemento. Apenas o titular confirma a entrega.

- **PK** `id`
- **FK** `(solicitacao_id, documento_id)` → `documento(solicitacao_id, id)`, `(solicitacao_id, documento_id, item_pendencia_id?)` → `item_pendencia(solicitacao_id, documento_id, id)`, `titular_id` → `usuario`
- **Demais campos** `numero`, `tipo_documento`, `confirmada_em`, `chave_idempotencia`, `resumo_conteudo`, `resultado_confirmacao`, `motivo_substituicao?`
- **Integridade** Par documento e número único. Item de pendência único quando presente e ligado ao mesmo documento. Registrar a chave por titular, documento e entrega esperada. Comparar o resumo do conteúdo antes de repetir o resultado. Uma chave diferente não pode concluir o mesmo item. Combinação única (solicitacao_id, id).
- **Decisões** D06–D08 · T05 · T24 · M02

#### `arquivo` · Arquivo

O conteúdo fica no Storage privado. O titular da versão identifica o autor do envio. Conferir tipo e conteúdo antes da confirmação. A referência temporária assinada vincula titular, destino, objeto, resumo e prazo sem autorizar download. O descarte controlado após avaliação e recursos mantém a referência da versão e os metadados.

- **PK** `id`
- **FK** `(solicitacao_id, versao_id)` → `versao_documento(solicitacao_id, id)`
- **Demais campos** `posicao`, `objeto_storage`, `nome_original`, `tipo_mime`, `tamanho_bytes`, `enviado_em`, `descartado_em?`
- **Integridade** Objeto único. Posição de 1 a 3, única por versão. De 1 a 5.000.000 bytes por arquivo PDF, JPEG ou PNG. Exigir pelo menos um arquivo confirmado por versão. Combinação única (solicitacao_id, id).
- **Decisões** D07 · D08 · T24 · M02

#### `conferencia_renda` · Conferência

Conserva o valor e a versão do comprovante conferida. Pedir substituição da renda invalida a conferência no ato da abertura. Uma nova conferência mantém a anterior. Complementos alheios à renda não a invalidam.

- **PK** `id`
- **FK** `(solicitacao_id, versao_documento_id)` → `versao_documento(solicitacao_id, id)`, `solicitacao_id` → `solicitacao`, `analista_id` → `usuario`
- **Demais campos** `renda_centavos`, `justificativa?`, `conferida_em`, `invalidada_em?`, `motivo_invalidacao?`
- **Integridade** Uma conferência vigente por pedido. Documento da categoria renda e do mesmo pedido. Valor entre 1 e 100.000.000 centavos. Exigir justificativa na divergência com o valor declarado. Combinação única (solicitacao_id, id).
- **Decisões** D04 · D08 · T04 · M02

#### `evento_auditoria` · Evento

Criação, transição ou retificação. A criação parte de status vazio. A transição guarda origem e destino. A retificação se liga ao original do mesmo pedido, sem nova transição. Apenas o responsável atual pode acrescentá-la, com justificativa e sem mudar a versão do pedido. Preservar o perfil à época e a identificação do autor. O sistema assina o vencimento.

- **PK** `id`
- **FK** `solicitacao_id` → `solicitacao`, `autor_id?` → `usuario`, `(solicitacao_id, original_id?)` → `evento_auditoria(solicitacao_id, id)`
- **Demais campos** `sequencia`, `tipo`, `status_anterior?`, `novo_status?`, `ocorrido_em`, `tipo_autor`, `perfil_autor?`, `observacao_auditoria?`, `mensagem_ao_cliente?`, `versao_pedido`
- **Integridade** Sequência única por pedido. Avançar em 1 por evento, inclusive na retificação. A versão do pedido é independente. Autor humano obrigatório salvo Sistema. Observação obrigatória em reprovação, cancelamento ou retificação. Mensagem pública obrigatória na reprovação e no vencimento. Apenas inserção e consulta autorizada. Sem cascata de exclusão. Combinação única (solicitacao_id, id).
- **Decisões** RN09 · D12 · D16 · D22 · M01 · M02

#### `acesso_restrito` · Acesso restrito

Registra cada revelação de CPF ou renda, leitura de arquivo ou consulta excepcional de auditoria encerrada. Não copiar valores sensíveis para o log. A troca de responsável altera imediatamente a permissão de novas leituras.

- **PK** `id`
- **FK** `solicitacao_id` → `solicitacao`, `usuario_id?` → `usuario`, `(solicitacao_id, arquivo_id?)` → `arquivo(solicitacao_id, id)`
- **Demais campos** `operador_ref?`, `acao`, `campo?`, `motivo?`, `ocorrido_em`
- **Integridade** Exigir um usuário autorizado ou operador identificado com motivo, conforme a ação. Vincular o arquivo ao mesmo pedido quando aplicável. Leitura operacional excepcional não libera conversa ou anexos.
- **Decisões** D10 · D11 · D16 · M02

#### `decisao` · Decisão

A PK compartilhada permite uma decisão por pedido. O evento vinculado indica aprovação ou reprovação, autor, instante e textos. O risco usado permanece fixo. Uma recusa posterior do cliente não apaga essa decisão.

- **PK** `solicitacao_id`
- **FK** `solicitacao_id` → `solicitacao`, `(solicitacao_id, evento_id)` → `evento_auditoria(solicitacao_id, id)`, `(solicitacao_id, conferencia_id?)` → `conferencia_renda(solicitacao_id, id)`
- **Demais campos** `risco_decidido?`, `excecao_documental`
- **Integridade** Evento único do mesmo pedido e do tipo transição para Aprovada ou Reprovada. Risco obrigatório salvo reprovação documental justificada. Aprovar exige conferência vigente e evidências atuais.
- **Decisões** D13–D16 · D18 · M02 · M03

#### `evidencia_decisao` · Evidência

Vincula a decisão às versões efetivamente usadas e confirmadas pelo responsável após a pré-seleção das atuais. A exceção documental exige identificar a versão que a motivou. A conferência explica o valor de renda adotado. As demais versões documentam as outras evidências, inclusive as de uma reprovação documental.

- **PK** `solicitacao_id + versao_documento_id`
- **FK** `solicitacao_id` → `decisao`, `(solicitacao_id, versao_documento_id)` → `versao_documento(solicitacao_id, id)`
- **Integridade** Cada versão vinculada pertence ao mesmo pedido. Na aprovação, incluir identidade e a versão de renda usada na conferência. Não trocar evidências após a decisão.
- **Decisões** D04 · D08 · D13 · M02

#### `proposta` · Proposta

Apenas a aprovação cria uma proposta. A prestação regular se repete até o penúltimo mês. A última quita o saldo ajustado. A API reconstrói a lista com os valores fixados e revalida o cronograma no aceite com os dados da decisão. A validade termina sete dias depois da aprovação, no mesmo horário de Brasília.

- **PK** `solicitacao_id`
- **FK** `solicitacao_id` → `decisao`
- **Demais campos** `valor_centavos`, `taxa_mensal_bps`, `prazo_meses`, `parcela_regular_centavos`, `ultima_parcela_centavos`, `total_centavos`, `vence_em`
- **Integridade** PK compartilhada com a decisão. Principal entre 100.000 centavos e o valor solicitado, taxa de 0 a 1.000 pontos-base por mês e prazo de 6 a 48 meses. Prestações positivas. Total = (prazo − 1) × prestação regular + última. A maior das duas × 100 deve ser menor ou igual à renda comprovada × 30. Termos imutáveis.
- **Decisões** D03 · D05 · D14 · D15 · M03

## Catálogo de relacionamentos

A coluna “Destino por origem” indica, por exemplo, o número de solicitações por cliente. A coluna “Origem por destino” mostra quantos clientes cada pedido referencia. A cardinalidade mínima vale no estado confirmado, incluindo as regras que dependem de validação transacional.

| Origem | Destino | Colunas no destino | Destino por origem | Origem por destino |
| --- | --- | --- | --- | --- |
| `auth.users` | `usuario` | `auth_id` | 0..1 | 0..1 |
| `usuario` | `solicitacao` | `cliente_id` | 0..N | 1 |
| `usuario` | `solicitacao` | `responsavel_id` | 0..N | 0..1 |
| `usuario` | `sessao` | `usuario_id` | 0..N | 1 |
| `usuario` | `autorizacao_recuperacao` | `usuario_id` | 0..N | 1 |
| `modalidade_versao` | `solicitacao` | `modalidade_versao_id` | 0..N | 1 |
| `solicitacao` | `atribuicao` | `solicitacao_id` | 0..N | 1 |
| `usuario` | `atribuicao` | `autor_id` | 0..N | 0..1 |
| `usuario` | `atribuicao` | `origem_id` | 0..N | 0..1 |
| `usuario` | `atribuicao` | `destino_id` | 0..N | 1 |
| `solicitacao` | `intervalo_analise` | `solicitacao_id` | 0..N | 1 |
| `usuario` | `intervalo_analise` | `analista_id` | 0..N | 1 |
| `solicitacao` | `comentario` | `solicitacao_id` | 0..N | 1 |
| `usuario` | `comentario` | `autor_id` | 0..N | 1 |
| `solicitacao` | `documento` | `solicitacao_id` | 2..N | 1 |
| `solicitacao` | `pendencia` | `solicitacao_id` | 0..N | 1 |
| `usuario` | `pendencia` | `analista_id` | 0..N | 1 |
| `pendencia(solicitacao_id, id)` | `item_pendencia` | `solicitacao_id, pendencia_id` | 1..N | 1 |
| `documento(solicitacao_id, id)` | `item_pendencia` | `solicitacao_id, documento_id` | 0..N | 1 |
| `documento(solicitacao_id, id)` | `versao_documento` | `solicitacao_id, documento_id` | 0..N | 1 |
| `item_pendencia(solicitacao_id, documento_id, id)` | `versao_documento` | `solicitacao_id, documento_id, item_pendencia_id` | 0..1 | 0..1 |
| `usuario` | `versao_documento` | `titular_id` | 0..N | 1 |
| `versao_documento(solicitacao_id, id)` | `arquivo` | `solicitacao_id, versao_id` | 1..3 | 1 |
| `versao_documento(solicitacao_id, id)` | `conferencia_renda` | `solicitacao_id, versao_documento_id` | 0..N | 1 |
| `solicitacao` | `conferencia_renda` | `solicitacao_id` | 0..N | 1 |
| `usuario` | `conferencia_renda` | `analista_id` | 0..N | 1 |
| `solicitacao` | `evento_auditoria` | `solicitacao_id` | 1..N | 1 |
| `usuario` | `evento_auditoria` | `autor_id` | 0..N | 0..1 |
| `evento_auditoria(solicitacao_id, id)` | `evento_auditoria` | `solicitacao_id, original_id` | 0..N | 0..1 |
| `solicitacao` | `acesso_restrito` | `solicitacao_id` | 0..N | 1 |
| `usuario` | `acesso_restrito` | `usuario_id` | 0..N | 0..1 |
| `arquivo(solicitacao_id, id)` | `acesso_restrito` | `solicitacao_id, arquivo_id` | 0..N | 0..1 |
| `solicitacao` | `decisao` | `solicitacao_id` | 0..1 | 1 |
| `evento_auditoria(solicitacao_id, id)` | `decisao` | `solicitacao_id, evento_id` | 0..1 | 1 |
| `conferencia_renda(solicitacao_id, id)` | `decisao` | `solicitacao_id, conferencia_id` | 0..1 | 0..1 |
| `decisao` | `evidencia_decisao` | `solicitacao_id` | 1..N | 1 |
| `versao_documento(solicitacao_id, id)` | `evidencia_decisao` | `solicitacao_id, versao_documento_id` | 0..1 | 1 |
| `decisao` | `proposta` | `solicitacao_id` | 0..1 | 1 |

## Integridade entre registros

1. Reservar CPF e e-mail separadamente e habilitar o acesso apenas depois de vincular a identidade do Auth. Reconciliar falhas entre os dois sistemas sem criar contas duplicadas.
2. Vincular item, documento, conferência, evidência, evento e decisão ao mesmo pedido. Para referências compostas, incluir as colunas de contexto e garantir unicidade no destino. O catálogo acima explicita a composição das 11 FKs. A entrega exige o mesmo documento e pedido do item. Verificar a integridade tentando cruzar solicitações do mesmo titular e documentos diferentes do mesmo pedido no PostgreSQL isolado.
3. Validar as contagens na confirmação de cada conjunto. Conferir os objetos temporários no Storage privado antes da transação local. Evitar manter transações abertas durante chamadas externas. Após falha, limpar somente objetos sem referência.
4. Preservar uma pendência aberta, uma conferência vigente e um intervalo ativo no máximo por pedido. Usar índices únicos parciais. Verificar também que os intervalos não se sobrepõem.
5. A credencial de execução só insere e consulta eventos autorizados. Negar UPDATE, DELETE e TRUNCATE e impedir remoção em cascata. A última criação ou transição deve coincidir com o estado atual. A última atribuição precisa indicar o responsável atual. As retificações avançam apenas a sequência de auditoria.

## Aprovação e leitura dos indicadores

Antes da escrita, `BuscarParaDecisao` lê os dados necessários e `AvaliarCondicoesCredito` calcula as parcelas em memória. Na transação de `RegistrarDecisao`, conferir o responsável antes de validar versão e estado. Revalidar evidências, incluir a versão de renda conferida nas evidências de aprovação, limpar a minuta, atualizar o pedido uma vez, fechar o intervalo ativo e gravar evento, decisão, evidências e, quando aprovada, proposta com os valores fixos do cronograma. Uma falha desfaz o conjunto.

Somar valores solicitados e contar pedidos por código estável da modalidade pela data de envio, reunindo todas as versões. Usar a data do evento de decisão para o volume aprovado, a taxa de aprovação e o tempo médio. Somar os intervalos por pedido antes da média e excluir medições incompletas apenas dessa média, com aviso. Sem decisões, a taxa fica sem dados. Evitar multiplicar o valor da proposta pelo número de intervalos.

## Casos de validação do pedido fictício #1042

### Nova taxa · A taxa original continua em 1%

O pedido #1042 foi enviado na versão 1 de PESSOAL. Em uma data posterior, a taxa fictícia passa a 1,1% ao mês.

Inserir a versão 2 do mesmo código com 110 pontos-base e nova vigência. Preservar o vínculo do pedido com a versão 1, de 100 pontos-base.

Um novo envio usa a versão 2 após o início da vigência. Se o cliente ainda via a simulação anterior, pedir confirmação. O painel reúne ambas as versões sob PESSOAL.

### Envio parcial · Pendente Documentação

O responsável pediu um novo holerite e um comprovante de residência. O cliente confirmou apenas a residência.

Criar a versão e os metadados dos arquivos da residência, ligados ao item correto. O responsável já pode consultá-los. O pedido continua pendente e a renda anterior segue inválida.

Sem incremento da versão do pedido ou evento de mudança de status. Repetir a mesma confirmação devolve o resultado original sem criar versão adicional.

### Último item · De volta a Em análise

O cliente confirma a nova versão do holerite. Duas requisições disputam a entrega final.

Registrar uma versão, fechar a rodada e inserir um único evento com autoria do cliente. Incrementar a versão do pedido uma vez. O relógio continua pausado.

A renda anterior permanece no histórico. Sem nova conferência da versão atual, a aprovação continua bloqueada.

### Aprovação · R$ 24.000 aprovados

O pedido de R$ 30.000 a 1% ao mês por 24 meses tinha alerta. A renda conferida é R$ 4.000. A maior prestação permitida é R$ 1.200.

Preservar os termos originais do pedido e limpar a minuta. Registrar decisão, evidências e evento. Na proposta a 1% por 24 meses, guardar 112.976 centavos para as 23 prestações regulares, 112.985 para a última e 2.711.433 para o total. Encerrar o intervalo se estiver ativo.

Se o evento falhar, desfazer inclusive a atualização do pedido e o fechamento do relógio.

### Um centavo · A última prestação excede o limite

Para uma oferta de R$ 25.492,07 a 1% por 24 meses, a renda comprovada de R$ 4.000 admite até R$ 1.200 por mês.

O cálculo retorna 23 prestações de 120.000 centavos e a última de 120.001. Bloquear a aprovação antes da escrita.

Preservar o status Em análise, a versão, os intervalos e o histórico. Nenhuma proposta é gravada.

### Reprovação · Sem proposta

Os documentos foram entregues, mas o novo extrato não identifica o titular. A análise de risco ficou inviável.

Gravar o evento de reprovação e a decisão com exceção documental, risco ausente e evidências. Registrar a observação interna e a mensagem destinada ao cliente em campos distintos.

Nenhuma proposta é criada. A decisão entra no denominador da taxa de aprovação.

### Vencimento · Cancelada com aprovação preservada

Aprovação em 17/12/2026 às 10h de Brasília. Vencimento previsto em 24/12 às 10h. A rotina só executa às 10h03.

Às 10h, a consulta já sinaliza proposta vencida. Sem tentativa anterior, às 10h03 o sistema grava uma transição para Cancelada com motivo e mensagem, mantendo o prazo original. Se o titular tentar responder antes da rotina, mas já no vencimento ou depois dele, a tentativa efetiva esse cancelamento.

Uma única transição final. A aprovação e o valor de R$ 24.000 continuam no painel pela data da decisão.

### Retificação · Correção sem reabrir o pedido

A responsável atual corrige um erro de texto na observação interna.

Acrescentar outro evento com sequência própria, referência ao original, autor, instante e justificativa. Manter o registro anterior.

A versão de negócio, o status, a mensagem pública e os indicadores permanecem iguais.

## Referências técnicas

[Restrições no PostgreSQL](https://www.postgresql.org/docs/current/ddl-constraints.html) · [Índices parciais](https://www.postgresql.org/docs/current/indexes-partial.html) · [Vínculo com o Supabase Auth](https://supabase.com/docs/guides/auth/managing-user-data)
