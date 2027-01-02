# Libera Aí

Plataforma acadêmica de simulação, solicitação e análise de crédito desenvolvida como projeto de pós-graduação da FIAP.

**Plano aprovado · v0.56.** Este documento descreve o comportamento aprovado para o MVP. O repositório inclui o monorepo, o cliente HTTP tipado, as APIs de Identidade, Crédito e Solicitações, as telas de acesso, simulação, envio e acompanhamento, a fila da equipe com atribuição e transferência, a análise com tempo ativo, risco e conferência de renda, as verificações de qualidade e o ambiente Docker local. Use apenas contas, respostas e documentos fictícios.

## Desenvolvimento local

Use Node.js 24 e pnpm 10.34.10. Consulte [a versão de Node](.node-version) e [a versão do pnpm](package.json) no repositório. Instale as dependências na raiz.

```sh
npm install -g pnpm@10.34.10
pnpm install --frozen-lockfile
```

### Ambiente completo com Docker

Com Docker e o plugin Compose em execução, rode na raiz:

```sh
pnpm dev:up
```

O comando gera os segredos locais em `infra/docker/.env` com permissão `0600`, prepara as redes locais, inicia o PostgreSQL, Auth e Storage, aplica as migrações, cria os exemplos fictícios e sobe a API e a web e confirma que o contexto da API responde pelo proxy. Acesse [127.0.0.1:8080](http://127.0.0.1:8080). O NestJS expõe o contexto anônimo e autenticado em `GET /api/v1/contexto`, cadastro, login, saída, pergunta inicial, recuperação e consulta de analistas ativos. Consulte a [documentação Swagger local](http://127.0.0.1:8080/api/docs). A sonda `GET /api/saude` verifica o PostgreSQL pela rede interna da pilha e é bloqueada no proxy público. Só a web publica uma porta, limitada à interface de loopback. A web e a API compartilham a rede de entrada. O Supabase fica em uma rede interna separada, à qual só a API e as tarefas de banco se conectam.

O catálogo começa com Crédito pessoal, Consignado e Financiamento de veículos. A carga cria `cliente@example.test`, `analista1@example.test` e `analista2@example.test` no Supabase Auth. A senha inicial local é `DEMO_PASSWORD` no arquivo gerado. A resposta fictícia do cliente à pergunta sobre o primeiro animal é `DEMO_RECOVERY_ANSWER`, gerada por instalação no mesmo arquivo. O banco guarda somente seu hash Argon2id com sal individual. Os analistas começam com a pergunta pendente. O bucket `comprovantes` é privado. Repetir `pnpm dev:up` mantém os dados, as identidades e os segredos existentes. Se o nome, a taxa ou a vigência de uma versão inicial estiverem divergentes no banco, a carga interrompe e preserva a linha para conferência.

- `pnpm dev:down` encerra os três projetos locais e mantém os volumes.
- `pnpm dev:down --volumes` também remove, de forma definitiva, os volumes de banco e Storage dessa instalação.
- Para uma instância paralela, informe um `LIBERA_PROJECT` exclusivo, uma `LIBERA_WEB_PORT` livre e um `LIBERA_ENV_FILE` em diretório já existente. Dentro do checkout, use um nome `.env` ou `.env.*` para o arquivo de segredos. Use os mesmos valores ao encerrar. Consulte [as opções locais](.env.example).
- Com Podman rootless, aponte `DOCKER_HOST` para o socket compatível em execução e use `LIBERA_BUILD_ENGINE=podman` para construir as imagens.

Conserve o arquivo de ambiente junto da instalação. Ao subir uma instalação completa da T02, T03 ou T04, o comando acrescenta as chaves ainda ausentes entre `PRE_SESSAO_SECRET`, `IDENTIDADE_SECRET` e `OPERATOR_DATABASE_URL`. A atualização atômica preserva os bytes anteriores e a permissão `0600`. Se o arquivo estiver ausente ou incompleto, restaure o original pelo mesmo caminho antes de subir novamente. Os volumes existentes dependem das credenciais e chaves originais. Mantenha a permissão `0600` em POSIX. Se a permissão estiver aberta, corrija-a com `chmod 600` no arquivo. Use `dev:down --volumes` somente quando quiser descartar a instalação e seus dados.

Em caso de falha, `dev:up` informa a etapa, o resultado do comando e, quando disponíveis, o estado e a saúde dos serviços. Mantenha privados os logs internos do PostgreSQL, inclusive os da inicialização da imagem Supabase.

### Migrações e carga

O esquema de aplicação e as migrações estão em [apps/api/prisma](apps/api/prisma). A tarefa temporária `migrate` executa `prisma migrate deploy` com `libera_migrador` e `MIGRATION_DATABASE_URL`. Para reaplicar as migrações e a carga no ambiente local, rode `pnpm dev:up`. A API gera o Prisma Client ao executar os testes, verificar tipos ou compilar, sem precisar de banco nem da URL de migração.

Na instalação ou atualização manual de um banco, execute primeiro o script de provisionamento como administrador. Depois use a credencial `libera_migrador` e `?schema=app` em `MIGRATION_DATABASE_URL` para rodar `pnpm db:migrate`. [Script de provisionamento](infra/docker/supabase/provision.sql)

Se `202612190002_operador` falhar por ausência do papel, execute o provisionamento e marque a migração como revertida com a credencial do migrador. A migração valida o papel antes de aplicar permissões.

```sh
pnpm --filter @libera-ai/api exec prisma migrate resolve --rolled-back 202612190002_operador
pnpm db:migrate
```

A tarefa `seed` recebe `SEED_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DEMO_PASSWORD` e `DEMO_RECOVERY_ANSWER`. Seu papel PostgreSQL, `libera_seed`, pode inserir dados de demonstração nas tabelas de usuários e modalidades. A API executa com `libera_api` e recebe apenas `API_DATABASE_URL` para o banco.

Para alterar o modelo, gere a diferença entre o esquema anterior e o novo com `prisma migrate diff`, revise as alterações e o SQL complementar e versione a migração. Valide a sequência numa base descartável. Consulte [o ensaio do modelo físico](docs/arquitetura/prisma/README.md) para o fluxo adotado e [as evidências da T02](docs/desenvolvimento/t02.md) para os cenários testados.

### Operações de Identidade

Os comandos locais usam o perfil `tools` do Compose e a credencial `OPERATOR_DATABASE_URL`, do papel `libera_operador`. Execute-os depois de `pnpm dev:up`.

- `pnpm identidade:provisionar-analista` lê um objeto JSON com `nome`, `cpf`, `email` e `senha` pelo stdin. A conta entra como analista e configura a pergunta no primeiro acesso autenticado.
- `pnpm identidade:reconciliar-cadastro < /dev/null` examina todas as reservas pendentes. Para processar uma reserva específica, envie um objeto JSON com `cadastroRef` pelo stdin. O vínculo usa a marca gravada pela aplicação nos metadados do Auth. Sem marca e sem evidência divergente após ler todas as páginas, uma reserva com mais de 15 minutos pode ser liberada.

Redirecione a entrada a partir de um arquivo de acesso restrito ou de outro canal seguro. Os comandos exibem somente o resultado operacional ou as contagens.

### Executar web e API sem contêineres

No terminal da API, configure a origem do Vite e gere dois segredos locais antes da primeira execução. Reutilize os segredos para preservar pré-sessões e sessões entre reinícios.

```sh
export PRE_SESSAO_SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')"
export IDENTIDADE_SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')"
export API_ORIGINS=http://localhost:5173
export API_DOCS_LOCAL=true
pnpm dev:api
```

Em outro terminal, execute `pnpm dev:web` e abra [localhost:5173](http://localhost:5173). O Vite encaminha `/api` para a API em `localhost:3000`. O processo da API aceita `PORT` para ajustar a porta. Nesse caso, ajuste também o proxy de desenvolvimento.

- `PRE_SESSAO_SECRET` tem pelo menos 32 caracteres. A pré-sessão anônima vale 12 horas a partir da emissão.
- `API_ORIGINS` é uma lista de origens HTTP ou HTTPS exatas, separadas por vírgula. O Docker local configura `127.0.0.1` e `localhost` na porta publicada. Para origens HTTPS, o cookie usa `Secure`.
- `API_DOCS_LOCAL=true` abre a documentação e habilita consultas e escritas via Swagger. No modo padrão, `/api/docs`, o JSON, o YAML e os recursos da interface exigem sessão de analista e só permitem executar GET pelo Swagger.
- `IDENTIDADE_SECRET` tem pelo menos 32 caracteres. Protege as sessões, as referências de recuperação e as referências temporárias de arquivo. A sessão usa cookie HttpOnly sem expiração de navegador explícita e validade técnica de 30 dias, estendida nas renovações.
- `API_DATABASE_URL` aponta para o PostgreSQL com a credencial `libera_api`. A pré-sessão e o Swagger local funcionam com a API avulsa. As operações que consultam Identidade, Crédito ou Solicitações e a sonda precisam do banco.
- `SUPABASE_URL` aponta para o gateway privado. `SUPABASE_SERVICE_ROLE_KEY` autoriza a API e as tarefas restritas a usar Auth e Storage. Mantenha ambas na configuração do servidor.
- `API_REFERENCIA_ARQUIVO_VALIDADE_MS` é opcional e vale 1800000 por padrão, ou 30 minutos. Informe um inteiro positivo de até 2147483647 no terminal da API ou antes de `pnpm dev:up`.
- `API_TRUST_PROXY_HOPS` vale 0 por padrão. O Docker local configura um salto, e o nginx sobrescreve o endereço encaminhado com o endereço do cliente.

Consulte as [evidências da T05](docs/desenvolvimento/t05.md) e as [evidências da T03](docs/desenvolvimento/t03.md).

### Interface web e acesso

A web tem 15 rotas com guardas de visitante, cliente e analista. Ao abrir, consulta `GET /api/v1/contexto` antes de liberar a navegação. A T06 integra Entrar, Criar conta, Esqueci minha senha, Primeiro acesso e Sair à API de Identidade. A T07 integra Simular crédito. A T08 acrescenta o envio de solicitações e o acompanhamento do titular em Minhas solicitações, Resumo e Documentos. A T09 integra a Fila da equipe e as abas Análise e Documentos do responsável. A T10 permite iniciar, pausar e retomar a análise, classificar o risco e conferir a renda. O contexto e as referências da recuperação ficam em memória.

Para percorrer os fluxos, suba a pilha com `pnpm dev:up` e abra [127.0.0.1:8080](http://127.0.0.1:8080). Crie uma conta de cliente com dados fictícios ou use o cliente da carga. Em Esqueci minha senha, informe o e-mail, responda à pergunta escolhida e defina a nova senha. Para experimentar o Primeiro acesso, entre com um dos analistas da carga que ainda tenha a pergunta pendente ou provisione outro com `pnpm identidade:provisionar-analista`. No celular, use Menu para localizar Sair nas áreas autenticadas. Durante o Primeiro acesso, Sair aparece diretamente no cabeçalho.

Para experimentar a simulação, entre como cliente e abra **Simular crédito** pelo menu. Escolha **Crédito pessoal**, informe **R$ 30.000,00**, prazo de **24 meses** e uma finalidade fictícia, como “Reforma da cozinha”. Ao simular, veja 23 parcelas de R$ 1.412,20, a última de R$ 1.412,31 e o total de R$ 33.892,91. **Solicitar este crédito** leva o resumo à Nova solicitação. Recarregar essa página devolve à Simulação. Consulte as [evidências da T07](docs/desenvolvimento/t07.md).

Para registrar um pedido, abra **Solicitar este crédito**, informe uma renda líquida fictícia e continue. Escolha o tipo de documento em cada cartão e selecione dois arquivos fictícios, um de identidade e um de renda. Para criar arquivos de exemplo, exporte duas páginas com os textos “Identidade fictícia” e “Renda fictícia”, cada uma em seu próprio PDF. Confira as parcelas, a última parcela e o total na Revisão e clique em **Enviar solicitação**. O Resumo mostra o protocolo. Em **Seus dados**, use **Mostrar** e **Ocultar**. Em **Documentos**, use **Abrir**. O pedido também aparece em **Minhas solicitações**. [Implementação e evidências da T08](docs/desenvolvimento/t08.md)

Para experimentar a fila com as duas contas da carga, registre um pedido como cliente e anote o número. Entre com `analista1@example.test` em uma janela e `analista2@example.test` em outro perfil de navegador, usando a senha `DEMO_PASSWORD` da instalação. Configure a pergunta de recuperação de cada conta no Primeiro acesso, se solicitado.

1. Na primeira conta, abra **Fila** e filtre pela modalidade ou pelo status. Use **Assumir** em um pedido livre. Use **Atualizar** na segunda conta para ver o nome do responsável.
2. Na primeira conta, use **Abrir**. A aba **Análise** mostra os dados mascarados e o tempo ativo recebido da API. Use **Mostrar** em um campo e **Documentos** para abrir um comprovante pela API.
3. Volte a **Análise**, selecione **Transferir** e confirme a segunda conta. A primeira volta à fila. Ao reabrir o endereço do pedido com essa conta, a página mostra **Sem acesso a este pedido**. Na segunda conta, use **Atualizar** e **Abrir**.

Em outro pedido livre em Solicitada, use **Atribuir** na tabela ou **Atribuir a um colega** no celular para encaminhá-lo a um analista ativo. [Implementação e evidências da T09](docs/desenvolvimento/t09.md)

Para experimentar a T10, use um pedido atribuído ainda em **Solicitada**. No exemplo de R$ 30.000,00 em 24 meses, use uma renda declarada fictícia de R$ 4.000,00.

1. Na aba **Análise**, use **Iniciar análise**, aguarde alguns segundos, use **Pausar** e depois **Retomar análise**. O relógio exclui a pausa e segue contando ao sair da aba enquanto o intervalo estiver aberto.
2. Escolha um nível em **Nível de risco** e clique em **Salvar risco**. O novo risco aparece também na Fila.
3. Em **Documentos**, abra o comprovante de renda. Volte à **Análise**, confira a versão selecionada e informe R$ 3.900,00. Registre a conferência e, quando a API pedir a justificativa, informe a divergência fictícia e registre novamente. O aviso acima do limite oferece o link **Ir para a Decisão**. A conferência fica registrada com a versão do documento.
4. Com a contagem em andamento, transfira o pedido à segunda conta. O novo responsável vê o tempo preservado e pode retomá-lo.

[Implementação e evidências da T10](docs/desenvolvimento/t10.md)

O código fica em `apps/web/src/app` para rotas e layouts, `apps/web/src/features` para os módulos de negócio e `apps/web/src/shared` para o cliente HTTP, a sessão e os componentes. O Vite carrega sob demanda os pacotes de visitante, cliente e analista. Consulte as [evidências da T04](docs/desenvolvimento/t04.md) e as [evidências da T06](docs/desenvolvimento/t06.md).

Para executar o Playwright localmente, instale o Chromium com `pnpm --filter @libera-ai/web exec playwright install chromium` e rode `pnpm test:e2e`. Para usar um Chromium já instalado, informe seu executável em `CHROMIUM_PATH`. Os testes de tela e de navegador simulam respostas a partir dos exemplos OpenAPI. `pnpm test:acceptance` também usa o Chromium para percorrer acesso, simulação, envio, acompanhamento, transferência e análise contra a pilha real que o próprio aceite inicia.

| Comando                    | O que executa                                                                    |
| -------------------------- | -------------------------------------------------------------------------------- |
| `pnpm lint`                | ESLint, incluindo as regras de arquitetura da API e da web                       |
| `pnpm typecheck`           | TypeScript estrito nas aplicações e no cliente                                   |
| `pnpm format:check`        | Conferência do Prettier. Use `pnpm format` para aplicar o estilo                 |
| `pnpm test`                | Testes de fronteira no Node.js, cliente, Jest/Supertest e Vitest/Testing Library |
| `pnpm test:boundaries`     | Casos permitidos e proibidos executados pelo ESLint                              |
| `pnpm test:integration`    | PostgreSQL isolado com Testcontainers e migrações versionadas                    |
| `pnpm test:e2e`            | Playwright e axe sobre o build da web em 390 e 1280 px                           |
| `pnpm test:acceptance`     | Build Docker e duas subidas com PostgreSQL, Auth e Storage reais                 |
| `pnpm test:coverage`       | Testes das aplicações e relatórios em `apps/*/coverage/lcov.info`                |
| `pnpm build`               | Builds NestJS e Vite em `apps/*/dist/`                                           |
| `pnpm api-client:generate` | Atualiza os tipos do cliente após editar o contrato JSON                         |
| `pnpm api-client:check`    | Confere os tipos e a impressão digital do JSON sem gravar arquivos               |

A integração e o aceite precisam de Docker. Com Podman rootless, use também `TESTCONTAINERS_RYUK_DISABLED=true` na integração e `LIBERA_BUILD_ENGINE=podman` no aceite. Os testes removem os recursos que criam.

Fora de `shared/api`, a regra de arquitetura detecta usos de `fetch` global, incluindo acesso por propriedade, desestruturação e aliases declarados com `const` diretamente a partir de objetos globais. A regra também detecta `localStorage` e `sessionStorage` no código da web. Na revisão de código, confira também `XMLHttpRequest`, `navigator.sendBeacon` e aliases indiretos.

O cliente interno `@libera-ai/api-client` expõe os tipos do contrato e a fábrica `createApiClient` sobre `openapi-fetch` com base `/api/v1`. Na web, a instância do cliente pertence a `shared/api`. No cliente, arquivos são `Blob`. Para enviar em S12, passe `bodySerializer: paraFormData`. Para ler em S27, use `parseAs: 'blob'`. Mudanças no contrato devem atualizar JSON, YAML e o arquivo gerado `packages/api-client/src/schema.d.ts` no mesmo PR. O check acusa modificações no JSON que afetam apenas descrições, inclusive em operações técnicas excluídas do cliente.

Com Docker disponível, execute os validadores do contrato na raiz. Para usar Podman, acrescente `CONTAINER_ENGINE=podman` antes de cada comando.

```sh
bash docs/api/validar.sh
bash docs/api/validar-cliente.sh
```

### Contribuição por fork e proteção da main

1. Crie um fork e abra uma branch a partir da `main`. Faça as mudanças, execute as verificações e envie a branch ao fork.
2. Abra um PR para a `main` do repositório original. Inclua a evidência de TDD no modelo do PR.
3. PRs de terceiros exigem aprovação de Celso na revisão atual e o check **Verificações obrigatórias** aprovado. Celso faz o merge manual. Nos próprios PRs, Celso usa a exceção de revisão após o CI verde.

Em PRs de forks, Celso revisa o diff do workflow em `.github/workflows/`, das regras de lint, dos scripts executados no CI e dos testes para confirmar que as verificações previstas continuam sendo executadas. Conforme a política de Actions, a execução pode aguardar aprovação manual de alguém com acesso de escrita. Quando isso ocorrer, Celso revisa o diff antes de liberar o workflow. [Aprovar execuções de forks](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks)

No GitHub, mantenha apenas Celso com acesso de escrita e desative **Allow auto-merge**. Em **Settings → Rulesets**, use dois rulesets ativos para `main`.

- **PR e CI.** Exija PR e o check **Verificações obrigatórias** do GitHub Actions, sem lista de bypass. Use zero aprovações nesta regra. Selecione o check depois da primeira execução do workflow.
- **Revisão.** Exija uma aprovação e invalide aprovações após novos commits. Autorize apenas Celso, pelo papel exclusivo dele no repositório, com bypass **For pull requests only** para o merge manual dos próprios PRs.

As duas regras são cumulativas. A primeira preserva a obrigatoriedade do PR e do CI mesmo quando o autor usa a exceção de revisão. [Configurar rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository) · [Combinar regras](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets#about-rule-layering)

Consulte as [evidências de implementação da T01](docs/desenvolvimento/t01.md).

## Por que a recuperação de senha usa uma pergunta?

Queremos que os alunos e a banca consigam testar o fluxo completo em Docker ou na VPS sem configurar um servidor SMTP, contratar um serviço de envio ou acessar a caixa de entrada de uma conta de demonstração. Por isso, o cadastro e a recuperação de senha não enviam e-mails. O endereço identifica a conta e é usado no login. O sistema não verifica se o usuário controla essa caixa de entrada.

Para esta demonstração, escolhemos uma pergunta com resposta cadastrada previamente. Assim, a banca poderá testar tanto o bloqueio de uma resposta incorreta quanto a redefinição autorizada, sem depender da entrega de mensagens.

### Como funciona

Se já houver uma sessão ativa no navegador, saia da conta antes de iniciar outro login, cadastro ou recuperação. A API preserva a conta conectada se uma segunda aba tentar iniciar esses fluxos.

1. O cliente escolhe uma pergunta e registra uma resposta no cadastro. O analista configura a sua no primeiro acesso autenticado. Use uma resposta fictícia diferente da senha.
2. Em **Esqueci minha senha**, o usuário informa o e-mail. A referência cifrada e autenticada da pergunta vale cinco minutos e não contém a resposta.
3. Após o acerto, a API emite uma autorização de uso único para a mesma conta e tentativa. Começa um novo prazo de cinco minutos para informar e confirmar a senha. Por exemplo, uma resposta correta às 10h04 permite a troca até imediatamente antes das 10h09.
4. A API valida o tamanho e a igualdade exata das senhas. Um erro local permite corrigir os campos dentro do prazo restante. Com os dados válidos, a API consome a autorização, invalida as outras autorizações da conta e encerra as sessões locais na mesma transação. Só então solicita a troca ao Supabase Auth. O usuário precisa entrar novamente e mantém o perfil e o histórico.

Se a chamada ao Auth falhar, as sessões anteriores continuam encerradas. É preciso iniciar uma nova tentativa de recuperação. Se a resposta do provedor se perder, a aplicação não confirma qual senha está vigente nem repete a troca automaticamente.

### Limitações de segurança

**A recuperação por pergunta é uma simplificação exclusiva do projeto acadêmico.** Respostas pessoais podem ser descobertas ou adivinhadas. Quem souber a resposta poderá tentar assumir a conta. Quem a esquecer não conseguirá concluir a recuperação automática.

O projeto prevê limitar tentativas e armazenar somente o hash da resposta com Argon2id e um sal individual. Essas medidas não eliminam o risco de uma resposta previsível. A [OWASP desaconselha usar perguntas como único mecanismo de recuperação](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html#security-questions). Antes de usar dados reais, substitua esse fluxo por um mecanismo que comprove o controle de um canal previamente verificado.

## Por que o MVP não terá backups?

O Libera Aí será usado apenas para estudo e avaliação da FIAP, com dados fictícios. Para evitar custos de armazenamento e trabalho de manutenção desnecessários nesse contexto, o MVP não terá backups.

O PostgreSQL e os arquivos privados do Supabase Storage usarão volumes persistentes na VPS. Assim, os dados serão mantidos nas atualizações normais da aplicação enquanto os volumes permanecerem íntegros.

**Risco aceito no MVP.** Se os volumes da VPS forem perdidos ou corrompidos, contas, solicitações, histórico de auditoria e comprovantes poderão ser perdidos definitivamente. Reinstalar a aplicação e executar a carga inicial recria os exemplos fictícios, sem recuperar as operações realizadas pelos usuários. A imutabilidade do histórico protege os registros contra alterações pela aplicação enquanto a base existe.

Antes de usar dados reais, será preciso rever essa decisão, definir uma política de backup e testar a restauração do banco e dos arquivos.

## Escopo da análise de crédito

O cliente pode manter mais de uma solicitação. O limite de 30% considera a maior prestação de cada pedido separadamente. Outros pedidos, contratos e dívidas externas ficam fora do cálculo. Uma solicitação acima do limite gera um alerta para o analista. A aprovação exige que a maior prestação da oferta caiba em 30% da renda mensal comprovada.

## Arquitetura planejada

O monorepo usa pnpm Workspaces e três projetos Docker Compose independentes. O desenvolvimento segue TDD e Clean Architecture.

- `apps/web` contém a interface em React, TypeScript e Vite.
- `apps/api` terá a API modular em NestJS, o acesso ao PostgreSQL com Prisma e a integração privada com Supabase Auth e Storage.
- `packages/api-client` conterá o cliente TypeScript gerado a partir do contrato OpenAPI.
- `infra/docker` reunirá os projetos de frontend, backend e Supabase autohospedado.

### Diagrama da solução

O navegador recebe os arquivos React pela rota raiz e chama a API pelo caminho `/api` do mesmo domínio. O proxy encaminha cada requisição ao projeto correspondente. A API acessa o PostgreSQL via Prisma e o Auth e o Storage pelo gateway privado do Supabase.

- [Visão geral da solução](docs/arquitetura/solucao.svg) apresenta as conexões entre o navegador e os três projetos Compose na VPS.
- [Camadas da API](docs/arquitetura/camadas.svg) mostra as dependências de código em Solicitações.

### Módulos e casos de uso

A visão dos quatro módulos relaciona os requisitos de cliente e analista ao modelo físico. Os quatro módulos e a organização em 11 grupos estão aprovados.

Identidade e Crédito reúnem 15 operações aprovadas, incluindo procedimentos restritos e funções internas.

Solicitações e Indicadores reúnem 32 operações do ciclo do pedido e uma consulta do painel, todas aprovadas. A consulta usa cinco funções internas de cálculo. Os dez cenários do pedido fictício #1042 mostram o impacto de cada desfecho na equipe.

| Módulo       | Responsabilidade                                                       | Tabelas próprias |
| ------------ | ---------------------------------------------------------------------- | ---------------: |
| Identidade   | Conta, sessão, perfil e recuperação de acesso.                         |                3 |
| Crédito      | Catálogo versionado, simulação Price e cálculo do limite de renda.     |                1 |
| Solicitações | Pedido, análise, documentação, decisão, contratação e auditoria.       |               15 |
| Indicadores  | Consultar fatos confirmados e calcular os cinco indicadores da equipe. |                0 |

Identidade fornece o ator autenticado. Solicitações verifica o vínculo desse ator com o pedido e usa o cálculo de Crédito para sinalizar o envio ou bloquear a aprovação. Indicadores lê o resultado confirmado sem participar da transação de escrita.

Os quatro módulos somam **48 operações aprovadas** em 11 grupos. A contagem inclui funções internas e procedimentos restritos. As cinco fórmulas do painel integram a consulta IN01.

- **Identidade** reúne cadastro e ativação, autenticação e sessão, recuperação sem e-mail.
- **Crédito** reúne catálogo e simulação, além do cálculo compartilhado com Solicitações.
- **Solicitações** reúne registro e acompanhamento, distribuição e análise, documentos e conversa, decisão e encerramento, acessos e auditoria.
- **Indicadores** reúne a consulta do painel da equipe.

#### Decisões de Identidade e Crédito

- **I1 · ID09 a ID11.** A pergunta e a autorização de troca têm prazos independentes. Só o acerto gera um registro em `autorizacao_recuperacao`.
- **I2 · ID04 e ID06 a ID08.** Uma única instância da API coordena as chamadas por conta. Requisições simultâneas da mesma sessão compartilham a renovação. A escrita condicional impede que uma resposta tardia reative uma sessão revogada. Rever a coordenação antes de adicionar réplicas.
- **I3 · ID10 e ID11.** Coordenar a redefinição com o login e com a emissão de novas autorizações. Concluir a revogação local antes de chamar o Auth, sem manter transação aberta durante a chamada externa.
- **CR-A · CR02 a CR04.** `CalcularPrice` usa frações com `BigInt` internamente e devolve centavos inteiros. A simulação dispensa renda. `AvaliarCondicoesCredito` reutiliza o cálculo e compara a maior parcela com 30% da renda.
- **CR-B · CR01 a CR03.** O servidor escolhe a versão vigente no instante da conferência do novo envio. Uma mudança de versão exige reconfirmação mesmo com taxa igual. Uma versão que começa depois da conferência vale para o próximo envio. A repetição idêntica de um pedido confirmado devolve o protocolo original. Sem modalidade vigente, a simulação fica indisponível.

#### Decisões de Solicitações e Indicadores

- **S-A · S01, S12 e S14.** O servidor assina uma referência temporária com titular, destino, identificador privado, resumo do conteúdo e prazo. Ela não autoriza download. A confirmação valida o vínculo e os objetos. Uma repetição idêntica já confirmada recupera o resultado mesmo após o prazo da referência. Limpar apenas objetos vencidos sem vínculo e sem confirmação em curso.
- **S-B · S15, S16 e S25.** A conversa passa a somente leitura no instante do vencimento, mesmo se a rotina de expiração estiver atrasada. Tentar comentar não muda o status nem grava o cancelamento.
- **S-C · S20 e S21.** Pré-selecionar as versões atuais e pedir ao responsável que confirme as evidências usadas. Na aprovação, exigir identidade e comprovante da conferência de renda vigente. Na reprovação por impossibilidade documental, exigir a versão que justifica a exceção. Revalidar os vínculos ao gravar.
- **IN-A · IN01.** Uma única consulta ao PostgreSQL separa envios e decisões. Agrupar os intervalos por pedido antes de associá-los às decisões. As cinco funções puras recebem os fatos sem duplicar valores por intervalo ou evidência.
- **IN-B · F03 e F04.** Exibir taxa com até duas casas percentuais e média arredondada ao segundo mais próximo, incluindo horas quando necessário. Informar a quantidade de medições incompletas junto à média. Manter as contagens e o tempo total em milissegundos até a apresentação.

### Convenções e rotas da API

O catálogo aprovado de 44 rotas relaciona métodos, caminhos, permissões e testes previstos. Das 48 operações dos módulos, 38 têm rota própria. São 7 de Identidade, 2 de Crédito, 28 de Solicitações e 1 de Indicadores. Outras 5 são internas e 5 usam procedimentos restritos. Duas consultas de apoio completam as 40 rotas do cliente web. As 4 restantes atendem à prontidão interna da API e à documentação.

- **API-01 · Caminhos.** Usar `/api/v1` para negócio e apoio. Separar o histórico do titular em `GET /api/v1/minhas-solicitacoes` da fila da equipe em `GET /api/v1/solicitacoes`. Cada transição tem uma ação própria, como `POST /api/v1/solicitacoes/{id}/aprovacao`.
- **API-02 · Contexto e atribuição.** Obter as perguntas, o contexto do usuário e o token CSRF em `GET /api/v1/contexto`. Conferir origem e `X-CSRF-Token` em POST, PUT e DELETE. Expor apenas id e nome em `GET /api/v1/analistas/ativos`, exclusivo de analistas.
- **API-03 · Representação.** Usar JSON em camelCase, enumerações em maiúsculas, objetos de sucesso diretos e erros com `codigo`, `mensagem` e, quando aplicável, `erros` por campo. Listas paginadas começam em 1, com 20 itens por padrão e máximo de 100.
- **API-04 · Concorrência.** Receber `versao` no corpo das ações sujeitas a controle de versão. Pausa e retomada identificam o intervalo. Usar UUID em `chaveEnvio` de S01 e `chaveEntrega` de S14. Retornar 201 na criação, 200 na repetição idêntica confirmada e 409 em conflito. Uma decisão com versão desatualizada exige releitura e nova confirmação.
- **API-05 · Documentos.** Separar o upload em `POST /api/v1/arquivos-temporarios` da confirmação em S01 ou S14. A referência assinada de cada arquivo tem validade inicial configurável de 30 minutos a partir do upload. A API informa o vencimento em `expiraEm`. Só reenviar temporários vencidos em uma confirmação nova. A expiração não invalida o recibo anterior.

#### Contratos aprovados da API

A referência dos 44 contratos cobre 41 caminhos. A especificação OpenAPI 3.1 `1.0.5` está disponível em [JSON](docs/api/openapi.json) e [YAML](docs/api/openapi.yaml). Os 44 contratos foram aprovados no plano v0.39 e revisados na v0.40, na v0.45, na v0.48, na v0.49 e na v0.50, com 40 operações para o frontend e 4 operações técnicas. O cliente TypeScript já é gerado a partir do contrato. A implementação dos endpoints segue a ordem do backlog.

O servidor padrão é `/api/v1`. As quatro operações técnicas substituem essa base por `/api` e têm `x-cliente-web: false`. Excluí-las ao gerar o cliente TypeScript da aplicação. O Swagger apresentará os 44 contratos.

**Decisões aprovadas · CT-01 a CT-09**

- **CT-01 · Cadastro e recuperação.** Limitar nome a 150 caracteres, e-mail a 254 e resposta a 200. Exigir pelo menos 15 pontos de código em senhas novas e limitar toda senha a 72 bytes em UTF-8. Usar códigos fixos para as três perguntas. Vincular a tentativa à autorização de troca, com prazos independentes. Revalidar os limites na versão do Supabase Auth escolhida para a VPS.
- **CT-02 · Simulação.** Identificar as modalidades por `PESSOAL`, `CONSIGNADO` e `VEICULOS`. Informar prazo, prestação regular, última, maior, juros e total. Se o catálogo mudar antes de um novo envio, devolver 409 com `novaSimulacao` e pedir reconfirmação. A chave de intenção pode ser mantida antes do protocolo.
- **CT-03 · Documentos.** Identificar o destino de upload como `INICIAL` ou `PENDENCIA`. Preservar a ordem das referências de cada item. Para abrir pendência, separar `CORRIGIR` documento existente de `SOLICITAR` complemento. Repetir a confirmação recupera o recibo original. Consultar S03 para ler o estado atual.
- **CT-04 · Respostas por perfil.** O servidor determina `visao` em S03. A cronologia do titular omite risco, minuta e observação interna. O responsável também recebe os dados da análise e o último intervalo, usado na pausa e na retomada. Na prévia sem renda conferida, `excedeLimite` é `null`.
- **CT-05 · Decisão e auditoria.** Confirmar `versoesDocumentoIds` em S20 e S21. A exceção documental exige ao menos uma evidência. O aceite recebe apenas a versão do pedido. Paginar eventos e atribuições separadamente. Em S29, registrar correção e justificativa juntas em uma observação interna de até 1.000 caracteres.
- **CT-06 · Indicadores.** `GET /api/v1/indicadores?inicio=2026-12-01&fim=2026-12-31` usa datas inclusivas em Brasília. A taxa traz aprovações e decisões. A média traz o total ativo em milissegundos e a quantidade de medições válidas. Sem denominador, o indicador é `null`. A quantidade de medições incompletas fica separada. As três modalidades aparecem mesmo com contagem zero.
- **CT-07 · Consultas de apoio.** `GET /api/v1/contexto` fornece as perguntas, o token CSRF e o usuário da sessão ou `null`. Uma consulta indisponível retorna 503. `GET /api/v1/analistas/ativos` devolve apenas id e nome, incluindo o próprio analista. A API revalida o destino na atribuição ou transferência.
- **CT-08 · Operação e documentação.** `GET /api/saude` verifica a API e o PostgreSQL pela rede interna, com 200 ou 503. A interface `/api/docs` usa o contrato de `/api/docs/openapi.json`. A representação em `/api/docs/openapi.yaml` contém os mesmos dados. Na VPS, proteger os três caminhos e os recursos da interface com sessão de analista. Habilitar somente GET para execução pelo Swagger UI.
- **CT-09 · Mensagem na aprovação.** S20 aceita `mensagemAoCliente` opcional, com 1 a 1.000 caracteres após a normalização de A5. A API grava o texto no evento da passagem para Aprovada. O titular lê a mensagem na cronologia de S03 e o responsável a vê em S28. A mensagem não altera a proposta nem o prazo de sete dias. Continua obrigatória apenas na reprovação. A tabela `evento_auditoria` já tem a coluna, sem migração nova.

#### Revisão dos contratos · A1 a A6 aprovados

A revisão 1.0.1 mantém as 44 operações e os mesmos caminhos. Regenerar o cliente antes do uso. As cinco escritas exclusivas de visitante exigem contexto anônimo. O cliente deve reconhecer o novo conflito de sessão ativa e validar o limite em bytes.

- **A1 · Recuperação.** ID09 devolve `tentativa` e ID10 devolve `autorizacao`. Ambos são obrigatórios nas respostas, sem `writeOnly` na saída. O React guarda as referências apenas em memória e envia as duas em ID11. Nunca incluí-las em logs ou URLs.
- **A2 · Renda.** Em S03, mascarar os valores e usar `null` para renda comprovada sem conferência vigente. O titular e o responsável podem revelar por S26 um campo de cada vez entre CPF, renda declarada e renda comprovada vigente. Reservar o objeto `conferencia`, justificativas internas, risco e minuta ao responsável. Conferir o vínculo antes de informar se o dado existe. Suspender a renda durante uma correção até novo S11.
- **A3 · Erros.** Em rota protegida, resolver a sessão antes do CSRF e o vínculo antes da versão. Validar os campos normalizados e reconhecer repetições confirmadas antes das condições mutáveis. Conferir estado e versão antes das regras de negócio e novamente na escrita. Em S05, pedido ainda em Solicitada já atribuído gera `409 RESPONSAVEL_DEFINIDO`. Reler S04. Em S20, a versão antiga precede o limite de renda. Em S23 e S24, devolver `409 PROPOSTA_VENCIDA` após confirmar a expiração ou reconhecê-la no histórico. Outro desfecho gera `409 ESTADO_INVALIDO`. Reler S03 sem repetir decisões.
- **A4 · Saída explícita.** ID01, ID04 e ID09 a ID11 exigem pré-sessão de AP1, origem e CSRF válidos. Uma sessão ativa prevalece sobre a pré-sessão. Com CSRF válido, responder `409 SESSAO_ATIVA` sem trocar cookie, alterar contas ou consumir autorização. Com CSRF antigo, responder `403 CSRF_INVALIDO` e consultar AP1. Para trocar de conta, sair por ID08 e obter novo contexto por AP1. Manter AP1 e a saída idempotente disponíveis nos dois contextos.
- **A5 · Normalização.** O React antecipa e a API repete o tratamento de `x-normalizacao` antes de validar os limites e comparar reenvios. Usar LF, NFC e espaços externos removidos nos textos de negócio. Aparar e converter e-mails para minúsculas antes de conferir formato e unicidade. Nas respostas de recuperação, normalizar em NFC, ignorar caixa e espaços extras e preservar acentos e pontuação. Não modificar senhas ou referências opacas.
- **A6 · Tamanho das senhas.** Em ID01 e ID11, mínimo de 15 pontos de código. No login, mínimo de um. Conferir separadamente `x-maxBytesUtf8` de 72 bytes em todos os campos de senha, inclusive a confirmação. Recusar excedentes sem truncar com `422 CAMPO_INVALIDO` e `erros[].codigo = SENHA_EXCEDE_BYTES` antes de reservar CPF e e-mail, autenticar ou consumir a autorização. O ensaio isolado do Auth v2.199.0 com mínimo configurado em 15 aceitou 36 letras “é” e recusou as mesmas letras seguidas por “a” na criação e na atualização.

#### Revisão dos contratos · A7 a A12 aprovados

A revisão 1.0.3 mantém as 44 operações e os mesmos caminhos. Foi aprovada na v0.48, pelo ticket P1.

- **A7 · Tempo de análise.** `tempoAtivoMs` é o total até o instante da resposta, calculado no servidor, e já inclui o intervalo aberto. A tela conta a partir desse valor. Com 12 minutos encerrados e uma retomada às 09h42, a leitura das 09h50 devolve 20 minutos.
- **A8 · Motivo do cancelamento.** O motivo informado em S22 ou S24 fica em `observacaoAuditoria` do evento de cancelamento, com o cliente como autor. O responsável o lê em S28. S03 não o devolve ao titular.
- **A9 · IDs.** Aceitar de 1 a 18 dígitos, sem zero à esquerda. Todo ID aceito cabe em `bigint`.
- **A10 · Parâmetros inválidos.** ID inválido no caminho recebe `404 NAO_ENCONTRADO`, inclusive nas escritas. Filtro ou página inválidos recebem `422 CAMPO_INVALIDO`. IN01 mantém `PERIODO_INVALIDO`. O 400 fica restrito a corpo malformado.
- **A11 · Limite do proxy.** Acima de 6.000.000 bytes no corpo, o proxy responde 413 antes da API e a resposta pode vir sem JSON. O cliente decide pelo status.
- **A12 · Cenários do pedido #1042.** Os exemplos de S14 no catálogo de rotas trazem o campo `tipo`, e cada recorte de resposta aponta para o contrato completo.
- **S28 · Aprovação.** O exemplo do evento de aprovação usa `observacaoAuditoria: null`, porque S20 não recebe observação interna.

#### Revisão dos contratos · melhorias opcionais do P2

A revisão 1.0.4 mantém as 44 operações e os mesmos caminhos. Foi aprovada na v0.49, pelo ticket P2. Das nove sugestões opcionais da revisão, seis entraram e três foram descartadas.

- **O2 · Pergunta do cliente.** Em ID04, `configurarPergunta` é sempre `false` para `CLIENTE`, como em AP1.
- **O3 · Limites do catálogo.** CR01 só devolve limites dentro da faixa aceita em CR02 e S01, de R$ 1.000 a R$ 50.000 e de 6 a 48 parcelas.
- **O4 · Evolução da v1.** Respostas podem ganhar campos opcionais e códigos de erro. O consumidor ignora campos que não conhece e mostra a mensagem recebida para um código desconhecido. Remover, renomear ou tornar algo obrigatório exige duas publicações, com as duas formas aceitas entre elas. Os esquemas continuam estritos, e o acréscimo entra no contrato e no cliente antes de a API enviá-lo.
- **O5 · Resposta perdida.** S16 e S29 não têm chave de repetição. Reler S15 ou S28 antes de permitir novo envio. Em ID01, orientar a tentativa de login antes de repetir o cadastro.
- **O6 · Arquivos.** S27 responde com `Content-Disposition: inline`, nome gerado pela API no formato `pedido-1042-arquivo-66.pdf` e `X-Content-Type-Options: nosniff`. A web lê a resposta como `Blob` e a mostra em nova aba. S12 é enviado como `FormData`.
- **O8 · Erros de campo.** `erros[].campo` usa o nome da propriedade, ponto para propriedade interna e índice a partir de zero entre colchetes, como `identidade.referencias[0]`. `erros[].codigo` é `CAMPO_INVALIDO`, `FORA_DA_FAIXA`, `SENHA_EXCEDE_BYTES` ou `REFERENCIA_EXPIRADA`.
- **S03 · Nome do arquivo.** Cada arquivo confirmado traz `nomeOriginal`, de 1 a 255 caracteres e sem caminho. É o nome informado no envio de S12 e serve só para exibição.

Descartadas. **O1**, porque as variantes já são distinguidas por um campo fixo e o cliente gerado compila sem `discriminator`. **O7**, porque a ordem das partes do formulário não altera o resultado. **O9**, porque o projeto é acadêmico e o contrato não estipula a duração da sessão. `expiraEm` continua em ID04 como informação do servidor.

#### Revisão dos contratos · nome do usuário do P3

A revisão 1.0.5 mantém as 44 operações e os mesmos caminhos. Foi aprovada na v0.50, pelo ticket P3.

- **AP1 e ID04 · Nome.** As duas respostas devolvem `nome`, obrigatório, de 1 a 150 caracteres. É o nome do cadastro local e serve só para exibição. O visitante continua recebendo `usuario: null`.
- **Cabeçalho.** Mostra o nome completo de quem entrou, cortado por largura com reticências, no lugar de “Cliente” ou “Analista”. O nome inteiro continua disponível para leitores de tela.
- **Fila.** A marca “Você” continua comparando o `id` do responsável.

Descartada a opção de devolver o nome só em AP1, porque exigiria uma segunda chamada a cada login.

Para conferir os esquemas e exemplos na pasta de planejamento, execute `bash docs/api/validar.sh` com Docker. O ensaio usa um contêiner temporário com acesso à internet para instalar as ferramentas de validação. A execução local foi conferida com `CONTAINER_ENGINE=podman bash docs/api/validar.sh`. O ensaio compara os documentos JSON e YAML, confere os caminhos e verifica exemplos, limites, rejeições e sete cenários do painel. Também confere as regras declaradas de A1 a A11 e o exemplo de S28. Execute `bash docs/api/validar-cliente.sh` para gerar tipos temporários e compilar ID09 → ID10 → ID11 em modo estrito com e sem marcadores de leitura e escrita. Ambos os scripts aceitam `CONTAINER_ENGINE=podman` e precisam de internet para instalar dependências. O segundo usa openapi-typescript e openapi-fetch apenas no ensaio. Os testes de autorização, persistência e concorrência da aplicação continuam previstos no plano de TDD.

### Comunicação entre módulos

Identidade, Crédito, Solicitações e Indicadores fazem chamadas TypeScript no mesmo processo. Identidade fornece o ator autenticado. O controller chama a porta de entrada `AprovarSolicitacao` com esse ator, o pedido, a versão esperada, os termos da oferta e as versões documentais confirmadas pelo responsável.

Solicitações define três portas de saída em `solicitacoes/application/`. O NestJS injeta as implementações como funções tipadas.

| Porta de saída            | Responsabilidade                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BuscarParaDecisao`       | Lê os dados necessários para Solicitações conferir responsável, versão, estado, risco, pendências e renda comprovada vinculada ao documento atual.                                                      |
| `AvaliarCondicoesCredito` | Usa a mesma função pura de Crédito da simulação para calcular as parcelas Price e verificar o limite de 30%. Se a maior parcela exceder o limite, Solicitações interrompe a aprovação antes da escrita. |
| `RegistrarDecisao`        | Confere novamente o responsável antes da versão e do estado. Grava decisão, status, nova versão e histórico e encerra o intervalo ainda ativo em uma única transação.                                   |

O mesmo gateway pode implementar a leitura e a escrita com Prisma. A montagem usa a função pública de Crédito diretamente quando os tipos são compatíveis. O cálculo ocorre antes da transação de escrita. Se a auditoria falhar, o banco desfaz a operação inteira. Indicadores consulta apenas fatos confirmados por uma porta de leitura própria.

Os testes isolam o caso de uso com funções em memória, verificam o contrato com a função real de Crédito e exercitam concorrência e reversão da transação no PostgreSQL isolado.

### Modelo de dados

O [diagrama entidade-relacionamento e o dicionário de dados](docs/arquitetura/der.md) descrevem as **19 tabelas da aplicação** no PostgreSQL. A tabela externa `auth.users` pertence ao Supabase e fica fora da contagem.

[DER completo com chaves e relações](docs/arquitetura/der-completo.svg) · [Todos os campos](docs/arquitetura/der-completo-campos.svg) · [Imprimir em PDF A3](docs/arquitetura/der-completo.pdf)

- **Catálogo versionado.** Cada linha de `modalidade_versao` reúne código, nome, versão, taxa mensal em pontos-base e início de vigência. A solicitação referencia a versão usada no envio por `modalidade_versao_id`. O painel agrupa os pedidos pelo código estável da modalidade.
- **Cronograma Price.** A tabela `proposta` guarda `prazo_meses`, `parcela_regular_centavos`, `ultima_parcela_centavos` e `total_centavos`, além do principal, da taxa negociada e do vencimento. A API reconstrói as primeiras prestações com o valor regular e usa o valor ajustado na última. O limite de renda considera o maior dos dois valores.
- **Decisão e oferta.** Uma reprovação registra uma decisão sem oferta. A aprovação cria uma proposta e continua nos indicadores mesmo que o cliente a recuse ou o prazo expire.

#### [Decisões de modelagem aprovadas](docs/arquitetura/der.md#decisões-de-modelagem)

- **M01 · Estado e histórico.** Gravar a alteração do pedido e os registros correspondentes na mesma transação. A versão do pedido e a sequência da auditoria começam em 1. Uma transferência avança só a versão. Uma retificação avança só a sequência. Se o estado divergir da trilha, interromper a escrita e investigar.
- **M02 · Envio e documentos.** Usar uma chave por intenção de envio e comparar o resumo calculado no servidor. Uma repetição idêntica devolve o protocolo original. Dados diferentes com a mesma chave geram HTTP 409. Cada item confirmado fica visível ao responsável. Só o último fecha a rodada e avança a versão do pedido.
- **M03 · Minuta opcional.** Apenas o responsável pode salvar ou descartar a minuta durante Em análise. Ela acompanha o pedido nas transferências e pendências, fica oculta do cliente e não conta nos indicadores. Revalidar os termos ao aprovar. Limpar a minuta na decisão ou no cancelamento. A aprovação direta continua permitida.
- **M04 · Cadastro e Auth.** Reservar CPF e e-mail com restrições independentes. A API gera uma referência única por tentativa. Só ativar a conta após confirmar o vínculo com a identidade do Auth. Em caso de incerteza, bloquear o acesso e reconciliar pela referência confiável. Nunca vincular ou excluir uma identidade apenas por CPF ou e-mail.

O esquema privado `app` usa nomes em português em `snake_case` e tabelas no singular. IDs locais são `bigint` gerados pelo banco, salvo chaves compartilhadas ou compostas. A referência ao Auth é UUID. No JSON e nas URLs, o ID local é texto decimal, como `"1042"`. Centavos e versão são números inteiros. O CPF mantém os 11 dígitos em texto. Instantes usam `timestamptz` e as regras de calendário usam `America/Sao_Paulo`.

#### [Modelo físico aprovado com Prisma](docs/arquitetura/prisma/README.md)

- **P01 · Nomes e tipos.** Modelos em PascalCase e campos em camelCase no Prisma. O mapeamento preserva os nomes em `snake_case` no PostgreSQL.
- **P02 · Integridade.** O Prisma declara 37 chaves estrangeiras internas, 11 delas compostas. O SQL complementar define a referência externa ao Auth, verificações, índices parciais e a exclusão de intervalos sobrepostos.
- **P03 · Auth e migrações.** O Prisma gerencia apenas `app`. Gerar diferenças entre versões do esquema, revisar o SQL e aplicar as migrações versionadas com `prisma migrate deploy`. Conferir o catálogo do banco para detectar mudanças manuais.
- **P04 · Permissões e concorrência.** Separar o migrador do papel da API. Restringir escritas por coluna e permitir apenas inserção e consulta no histórico. Bloquear a linha do pedido por pouco tempo para revalidar autorização, versão e estado.

A integração da T02 valida 19 tabelas, 156 colunas e 38 chaves estrangeiras ao aplicar as migrações do monorepo em PostgreSQL descartável. O teste de aceite usa Supabase Auth e Storage reais.

Para reproduzir o ensaio isolado na pasta de planejamento, execute `bash docs/arquitetura/prisma/validar.sh` com Docker disponível. A validação local usou Podman com `CONTAINER_ENGINE=podman`.

### Frontend · mapa de telas e navegação

O mapa de telas aprovado relaciona 15 telas com endereço em quatro áreas. São quatro telas de acesso, três do cliente, três do analista e cinco abas do pedido. As 40 operações do cliente web aparecem em pelo menos uma tela. As decisões FE-01 a FE-06 foram aprovadas na v0.41 e não alteram os contratos.

- **FE-01 · Telas e endereços.** Usar endereços em português alinhados à API. `/minhas-solicitacoes` atende ao titular e `/fila` atende à equipe. O pedido usa `/solicitacoes/:id` para as duas visões, definidas por S03.
- **FE-02 · Página inicial.** `/` mostra ao visitante uma página estática de apresentação, com o aviso de dados fictícios e os botões Criar conta e Entrar. Não há simulador público. Quem já está conectado segue para `/minhas-solicitacoes` ou `/fila`. Sair leva a `/entrar`.
- **FE-03 · Pedido em abas.** Resumo ou Análise, Documentos, Conversa, Decisão e Auditoria têm endereço próprio. As duas últimas são exclusivas do responsável. As ações que mudam o pedido abrem um painel na tela atual, sem endereço.
- **FE-04 · Estado no endereço.** Manter no endereço apenas filtros, página e período. Dados pessoais, chaves e as referências da recuperação ficam em memória. Recarregar um fluxo em passos reinicia o fluxo.
- **FE-05 · Primeiro acesso.** Enquanto `configurarPergunta` for verdadeiro, levar o analista a `/primeiro-acesso` antes de liberar as outras telas.
- **FE-06 · Fila.** Mostrar o link de detalhe apenas ao responsável do pedido. Um pedido livre em Solicitada oferece Assumir e Atribuir. O acesso direto sem vínculo mostra “Sem acesso a este pedido”.

### Frontend · arquitetura em React e TypeScript

A arquitetura aprovada do frontend organiza `apps/web` em `app`, `features` e `shared`. As pastas de negócio repetem os quatro módulos da API. As decisões AF-01 a AF-07 foram aprovadas na v0.42 e não alteram os contratos nem o mapa de telas. Entram React Router, TanStack Query, React Hook Form, Zod e MSW. Repetir `validar-cliente.sh` com a versão do TypeScript adotada no monorepo.

- **AF-01 · Organização.** Cada módulo tem `pages`, `components`, `api` e `model`. O ESLint impede importações entre módulos e mantém `model` sem React.
- **AF-02 · Rotas.** React Router com layouts aninhados e carregamento separado por área.
- **AF-03 · Dados e estado.** TanStack Query para os dados da API, em memória. Estado local do React nas telas. Sem store global e sem armazenamento no navegador. Nenhuma escrita é repetida automaticamente.
- **AF-04 · Cliente HTTP.** Gerar `packages/api-client` com openapi-typescript e openapi-fetch. Uma única instância acrescenta o `X-CSRF-Token` e converte as falhas em um erro tipado.
- **AF-05 · Formulários.** React Hook Form e esquemas Zod escritos à mão. A normalização de A5 e o limite de 72 bytes de A6 ficam em funções puras.
- **AF-06 · Testes.** Funções puras com Vitest, telas com Testing Library e MSW usando os exemplos do OpenAPI, compilação contra o cliente regenerado e jornadas no Playwright.
- **AF-07 · Entrega.** Uma imagem estática com a base relativa `/api/v1`, sem configuração por ambiente. O contêiner web devolve o `index.html` nos endereços da aplicação.

### Frontend · design system e componentes

O design system aprovado define a aparência comum e os 22 componentes de `shared/ui`. As decisões DS-01 a DS-07 foram aprovadas na v0.43 e resolvem a escolha de bibliotecas de interface deixada por T19. Entram Tailwind CSS, Radix Dialog, Lucide e axe.

- **DS-01 · Estilos.** Tailwind CSS, com cores e medidas declaradas uma única vez como variáveis CSS.
- **DS-02 · Componentes.** Componentes próprios sobre HTML nativo, sem kit visual pronto. O Painel de ação usa o Dialog do Radix, porque o jsdom 31.3.0 não implementa `showModal` do `<dialog>` nativo. Ícones do Lucide.
- **DS-03 · Identidade.** Verde-petróleo dos protótipos, tema claro único e fonte do sistema com algarismos de largura fixa.
- **DS-04 · Status, risco e avisos.** Sempre com texto. A cor reforça e nunca informa sozinha.
- **DS-05 · Inventário.** Criar cada componente com a primeira tela que o usar, com o teste antes. Sem Storybook.
- **DS-06 · Responsividade.** Estilo base para 390 px e mudança de layout em 768 px. Listas de pedidos viram cartões no celular.
- **DS-07 · Acessibilidade.** WCAG 2.2 nível AA. Rodar o axe nos testes de componente e nas jornadas do Playwright. Conferir a navegação por teclado manualmente antes da entrega.

### Frontend · protótipos das jornadas

Os dois protótipos percorrem o pedido fictício #1042 com os componentes do design system e seguem o contrato 1.0.5.

- Jornada do cliente, aprovada na v0.44. Da página inicial à contratação, com 15 telas em 390 px e 3 em 1280 px.
- Jornada do analista, aprovada na v0.45. Do primeiro acesso à decisão, à auditoria e aos indicadores, com 12 telas em 1280 px e 3 em 390 px.

A analista pode enviar uma mensagem junto da proposta. O cliente a lê na proposta e na cronologia.

### Frontend · integração das telas com os contratos

A integração aprovada liga as 15 telas às 40 operações do cliente web e define a reação aos 47 códigos de erro do contrato 1.0.5. As decisões IT-01 a IT-06 foram aprovadas na v0.46 e não alteram os contratos. Com elas, a modelagem do frontend está concluída.

- **IT-01 · Cache.** Nove chaves de consulta. Toda escrita no pedido relê S03, que devolve a `versao` da ação seguinte.
- **IT-02 · Atualização.** Sem consulta em intervalos. Reler ao voltar à aba do navegador e depois de cada escrita. Conversa e Fila têm o botão Atualizar.
- **IT-03 · Erros.** Decidir por status e `codigo`, nunca pelo texto. Catorze códigos são tratados em um só lugar e 33 pela tela onde ocorrem.
- **IT-04 · Espera.** Esqueleto na primeira consulta, conteúdo mantido nas releituras e botão bloqueado durante o envio. Sem atualização otimista.
- **IT-05 · Chaves.** Um UUID por intenção de envio ou de entrega, só em memória, mantido nas correções feitas antes do registro.
- **IT-06 · Arquivos.** Conferir tipo, tamanho e quantidade na web antes de S12. Abrir por S27 a cada clique, sem cache.

O contrato 1.0.3 resolveu dois pontos levantados na integração, o tempo de análise e o exemplo de S28. O contrato 1.0.4 fixou como S27 abre o arquivo. O contrato 1.0.5 acrescentou o nome do usuário a AP1 e ID04, e o cabeçalho passa a mostrá-lo.

## Backlog de desenvolvimento

**Aprovado na v0.47.** O backlog divide a implementação em 20 tickets. São 17 de implementação, na ordem das cinco etapas aprovadas em D24, e 3 de contrato para os pontos ainda pendentes da revisão. Cada ticket lista o escopo, as dependências, os artefatos de referência e os primeiros testes do ciclo de TDD. As decisões BL-01 a BL-03 foram aprovadas. Conforme a D21 revisada, `docs/api/openapi.json` é a fonte do contrato para a geração do cliente web, o Swagger e os testes de integração da API. Os tickets P1 a P3 serão tratados na etapa 01, antes da T03. O P1 foi aprovado na v0.48. Cada tarefa requer autorização própria para começar.

## Engenharia e testes

O núcleo de cada módulo terá regras de negócio em `domain/` e casos de uso e portas em `application/`. O ESLint bloqueia dependências externas nessas camadas, inclusive imports de tipos, reexportações e imports dinâmicos. Os adaptadores e a infraestrutura conectarão o núcleo aos serviços.

A estratégia aprovada combina os seguintes testes.

- **Unidade e integração.** Jest, Supertest e PostgreSQL isolado com Testcontainers cobrirão a simulação Price, as regras de crédito e as transições. Uma suíte curta em Docker usará Auth, Storage e PostgreSQL reais com dados fictícios, sem depender da VPS. O teste da auditoria usará o papel da API e verificará a recusa de `UPDATE`, `DELETE` e `TRUNCATE`.
- **Indicadores.** Funções puras em TypeScript calcularão os indicadores a partir dos dados consultados. Uma medição incompleta gerará um aviso e ficará fora apenas da média de tempo.
- **Interface e jornadas.** Vitest e React Testing Library cobrirão os componentes. Playwright verificará o uso em desktop e em 390 × 844 px, com uma jornada independente por perfil e outra compartilhada para a entrega parcial de documentos.

### Evidência de TDD e integração contínua

Em cada PR que alterar um comportamento, registre o critério de aceite, o nome do teste, a falha inicial pelo motivo esperado, a implementação mínima e o resultado após a refatoração, se houver. Evite incluir dados pessoais ou segredos nas evidências. O ciclo não exige três commits separados.

A T01 configura o check **Verificações obrigatórias** com tipos, ESLint, Prettier, limites entre camadas, testes, cobertura informativa sem percentual mínimo, validação do OpenAPI, atualidade do cliente e builds TypeScript e Vite. A T02 acrescenta a integração em PostgreSQL e o aceite dos builds Docker. Quando houver jornadas Playwright, apenas a seleção delas varia. Alterações exclusivamente textuais dispensam o navegador. Mudanças localizadas executam as jornadas afetadas. Alterações transversais, impacto incerto e validação final exigem a suíte completa.

## Operação da demonstração

A primeira publicação ocorrerá na etapa 05, na VPS da Hostinger, sem homologação. O Dokploy acompanhará os merges na `main` e publicará frontend e backend conforme os caminhos alterados. A atualização do Supabase será manual.

Em cada publicação do backend, a tarefa `migrate` do próprio Compose executará `prisma migrate deploy` antes da nova API. Somente essa tarefa receberá a credencial de migração. Se falhar, a liberação será interrompida para verificar o banco. As migrações deverão manter a compatibilidade com a versão anterior da API.

O backend verificará propostas vencidas ao iniciar e a cada minuto. Aceite e recusa ficam bloqueados no instante exato do vencimento, mesmo se a rotina atrasar. Uma nova tentativa e a rotina automática devem produzir um único cancelamento por expiração.

### Limites iniciais configuráveis

| Operação    | Limite aprovado                                                |
| ----------- | -------------------------------------------------------------- |
| Cadastro    | 10 tentativas por origem em 10 minutos                         |
| Login       | 5 falhas por conta e 30 por origem em 5 minutos                |
| Recuperação | 5 respostas incorretas por conta e 20 por origem em 15 minutos |
| Upload      | 12 envios por cliente autenticado por minuto                   |

Ao ultrapassar qualquer limite aplicável, a API responderá com HTTP 429 e informará a espera em `Retry-After`. O limite da recuperação será independente do login. O cadastro e o envio de documentos lembrarão que todos os dados devem ser fictícios.

### Envio de comprovantes

Cada requisição transporta um arquivo PDF, JPG/JPEG ou PNG de até **5.000.000 bytes**. O proxy aceita até 6.000.000 bytes por requisição na rota de upload. Cada item aceita até três arquivos por versão. A confirmação do conjunto não consome a cota de uploads. A referência temporária vale 30 minutos por padrão. A API verifica temporários ao iniciar e a cada 30 minutos e remove somente objetos sem vínculo e fora do prazo de retenção.

Se um arquivo falhar, o cliente pode reenviar apenas esse arquivo. Na entrega de pendências, prevista na T11, o responsável verá cada item confirmado imediatamente. Enquanto faltar outro item, a solicitação continuará em **Pendente Documentação**.

## Swagger e acesso da banca

- **GitHub.** O contrato OpenAPI público descreverá todas as operações com exemplos fictícios.
- **Docker local.** O Swagger permitirá consultas e alterações conforme o perfil autenticado na aplicação. As escritas usarão a mesma proteção CSRF da interface web.
- **VPS.** A banca entrará pela aplicação como analista e abrirá `/api/docs` no mesmo domínio. A interface e as especificações JSON e YAML exigirão sessão ativa de analista. O Swagger exibirá todas as operações e permitirá executar apenas consultas GET. A API verificará as permissões em cada chamada.

As credenciais de cliente e analista serão entregues por canal reservado. O analista da banca será responsável pelos pedidos de exemplo. Ao transferir um pedido, perderá acesso aos detalhes protegidos desse pedido.

### Índice de decisões de arquitetura

| ADR | Tema                                                                |
| --- | ------------------------------------------------------------------- |
| 01  | TypeScript, React, NestJS e organização do monorepo                 |
| 02  | PostgreSQL, Supabase autohospedado, Prisma e migrações              |
| 03  | Autenticação, sessão e recuperação sem e-mail                       |
| 04  | Histórico imutável, permissões e retificações                       |
| 05  | Centavos, taxas, arredondamento e última parcela Price              |
| 06  | VPS, Dokploy, três projetos Compose e riscos da ausência de backups |

Os links dos ADRs serão incluídos conforme os documentos forem criados. As URLs da demonstração serão publicadas após a implantação.
