BEGIN;
SET LOCAL search_path = app, pg_catalog, public;

-- CreateEnum
CREATE TYPE "app"."perfil" AS ENUM ('CLIENTE', 'ANALISTA');

-- CreateEnum
CREATE TYPE "app"."situacao_conta" AS ENUM ('PENDENTE', 'ATIVA', 'INATIVA');

-- CreateEnum
CREATE TYPE "app"."status_pedido" AS ENUM ('SOLICITADA', 'EM_ANALISE', 'PENDENTE_DOCUMENTACAO', 'APROVADA', 'REPROVADA', 'CONTRATADA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "app"."risco" AS ENUM ('BAIXO', 'MEDIO', 'ALTO');

-- CreateEnum
CREATE TYPE "app"."categoria_documento" AS ENUM ('IDENTIDADE', 'RENDA', 'COMPLEMENTAR');

-- CreateEnum
CREATE TYPE "app"."tipo_evento" AS ENUM ('CRIACAO', 'TRANSICAO', 'RETIFICACAO');

-- CreateEnum
CREATE TYPE "app"."tipo_autor" AS ENUM ('USUARIO', 'SISTEMA');

-- CreateEnum
CREATE TYPE "app"."desfecho_pendencia" AS ENUM ('CONCLUIDA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "app"."acao_restrita" AS ENUM ('REVELACAO', 'LEITURA_ARQUIVO', 'AUDITORIA_EXCEPCIONAL');

-- CreateTable
CREATE TABLE "app"."usuario" (
    "id" BIGSERIAL NOT NULL,
    "auth_id" UUID,
    "nome" TEXT NOT NULL,
    "cpf" VARCHAR(11) NOT NULL,
    "email_normalizado" TEXT NOT NULL,
    "perfil" "app"."perfil" NOT NULL,
    "situacao" "app"."situacao_conta" NOT NULL DEFAULT 'PENDENTE',
    "cadastro_ref" UUID NOT NULL,
    "pergunta_codigo" TEXT,
    "resposta_hash" TEXT,
    "criado_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."sessao" (
    "id" BIGSERIAL NOT NULL,
    "usuario_id" BIGINT NOT NULL,
    "identificador_hash" TEXT NOT NULL,
    "tokens_cifrados" BYTEA NOT NULL,
    "criada_em" TIMESTAMPTZ(3) NOT NULL,
    "expira_em" TIMESTAMPTZ(3) NOT NULL,
    "revogada_em" TIMESTAMPTZ(3),

    CONSTRAINT "sessao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."autorizacao_recuperacao" (
    "id" BIGSERIAL NOT NULL,
    "usuario_id" BIGINT NOT NULL,
    "tentativa_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "emitida_em" TIMESTAMPTZ(3) NOT NULL,
    "expira_em" TIMESTAMPTZ(3) NOT NULL,
    "consumida_em" TIMESTAMPTZ(3),
    "invalidada_em" TIMESTAMPTZ(3),

    CONSTRAINT "autorizacao_recuperacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."modalidade_versao" (
    "id" BIGSERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "versao" INTEGER NOT NULL,
    "taxa_mensal_bps" INTEGER NOT NULL,
    "vigente_desde" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "modalidade_versao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."solicitacao" (
    "id" BIGSERIAL NOT NULL,
    "cliente_id" BIGINT NOT NULL,
    "responsavel_id" BIGINT,
    "modalidade_versao_id" BIGINT NOT NULL,
    "valor_centavos" INTEGER NOT NULL,
    "prazo_meses" INTEGER NOT NULL,
    "finalidade" VARCHAR(200) NOT NULL,
    "renda_declarada_centavos" INTEGER NOT NULL,
    "maior_parcela_centavos" INTEGER NOT NULL,
    "alerta_inicial" BOOLEAN NOT NULL,
    "chave_envio_inicial" UUID NOT NULL,
    "resumo_envio_inicial" TEXT NOT NULL,
    "enviada_em" TIMESTAMPTZ(3) NOT NULL,
    "status" "app"."status_pedido" NOT NULL DEFAULT 'SOLICITADA',
    "risco" "app"."risco",
    "versao" INTEGER NOT NULL DEFAULT 1,
    "minuta_valor_centavos" INTEGER,
    "minuta_taxa_bps" INTEGER,
    "minuta_meses" INTEGER,

    CONSTRAINT "solicitacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."atribuicao" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "autor_id" BIGINT,
    "origem_id" BIGINT,
    "destino_id" BIGINT NOT NULL,
    "operador_ref" TEXT,
    "motivo" VARCHAR(1000),
    "atribuida_em" TIMESTAMPTZ(3) NOT NULL,
    "versao" INTEGER NOT NULL,

    CONSTRAINT "atribuicao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."intervalo_analise" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "analista_id" BIGINT NOT NULL,
    "iniciado_em" TIMESTAMPTZ(3) NOT NULL,
    "encerrado_em" TIMESTAMPTZ(3),
    "motivo_fim" TEXT,

    CONSTRAINT "intervalo_analise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."comentario" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "autor_id" BIGINT NOT NULL,
    "perfil_autor" "app"."perfil" NOT NULL,
    "mensagem" VARCHAR(1000) NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "comentario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."documento" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "categoria" "app"."categoria_documento" NOT NULL,
    "descricao" TEXT NOT NULL,

    CONSTRAINT "documento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."pendencia" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "analista_id" BIGINT NOT NULL,
    "aberta_em" TIMESTAMPTZ(3) NOT NULL,
    "encerrada_em" TIMESTAMPTZ(3),
    "desfecho" "app"."desfecho_pendencia",

    CONSTRAINT "pendencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."item_pendencia" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "pendencia_id" BIGINT NOT NULL,
    "documento_id" BIGINT NOT NULL,
    "instrucao" VARCHAR(1000) NOT NULL,

    CONSTRAINT "item_pendencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."versao_documento" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "documento_id" BIGINT NOT NULL,
    "item_pendencia_id" BIGINT,
    "titular_id" BIGINT NOT NULL,
    "numero" INTEGER NOT NULL,
    "tipo_documento" TEXT NOT NULL,
    "confirmada_em" TIMESTAMPTZ(3) NOT NULL,
    "chave_idempotencia" UUID NOT NULL,
    "resumo_conteudo" TEXT NOT NULL,
    "resultado_confirmacao" JSONB NOT NULL,
    "motivo_substituicao" VARCHAR(1000),

    CONSTRAINT "versao_documento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."arquivo" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "versao_id" BIGINT NOT NULL,
    "posicao" INTEGER NOT NULL,
    "objeto_storage" TEXT NOT NULL,
    "nome_original" TEXT NOT NULL,
    "tipo_mime" TEXT NOT NULL,
    "tamanho_bytes" INTEGER NOT NULL,
    "enviado_em" TIMESTAMPTZ(3) NOT NULL,
    "descartado_em" TIMESTAMPTZ(3),

    CONSTRAINT "arquivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."conferencia_renda" (
    "id" BIGSERIAL NOT NULL,
    "versao_documento_id" BIGINT NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "analista_id" BIGINT NOT NULL,
    "renda_centavos" INTEGER NOT NULL,
    "justificativa" VARCHAR(1000),
    "conferida_em" TIMESTAMPTZ(3) NOT NULL,
    "invalidada_em" TIMESTAMPTZ(3),
    "motivo_invalidacao" VARCHAR(1000),

    CONSTRAINT "conferencia_renda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."evento_auditoria" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "autor_id" BIGINT,
    "original_id" BIGINT,
    "sequencia" INTEGER NOT NULL,
    "tipo" "app"."tipo_evento" NOT NULL,
    "status_anterior" "app"."status_pedido",
    "novo_status" "app"."status_pedido",
    "ocorrido_em" TIMESTAMPTZ(3) NOT NULL,
    "tipo_autor" "app"."tipo_autor" NOT NULL,
    "perfil_autor" "app"."perfil",
    "observacao_auditoria" VARCHAR(1000),
    "mensagem_ao_cliente" VARCHAR(1000),
    "versao_pedido" INTEGER NOT NULL,

    CONSTRAINT "evento_auditoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."acesso_restrito" (
    "id" BIGSERIAL NOT NULL,
    "solicitacao_id" BIGINT NOT NULL,
    "usuario_id" BIGINT,
    "arquivo_id" BIGINT,
    "operador_ref" TEXT,
    "acao" "app"."acao_restrita" NOT NULL,
    "campo" TEXT,
    "motivo" VARCHAR(1000),
    "ocorrido_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "acesso_restrito_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."decisao" (
    "solicitacao_id" BIGINT NOT NULL,
    "evento_id" BIGINT NOT NULL,
    "conferencia_id" BIGINT,
    "risco_decidido" "app"."risco",
    "excecao_documental" BOOLEAN NOT NULL,

    CONSTRAINT "decisao_pkey" PRIMARY KEY ("solicitacao_id")
);

-- CreateTable
CREATE TABLE "app"."evidencia_decisao" (
    "solicitacao_id" BIGINT NOT NULL,
    "versao_documento_id" BIGINT NOT NULL,

    CONSTRAINT "evidencia_decisao_pkey" PRIMARY KEY ("solicitacao_id","versao_documento_id")
);

-- CreateTable
CREATE TABLE "app"."proposta" (
    "solicitacao_id" BIGINT NOT NULL,
    "valor_centavos" INTEGER NOT NULL,
    "taxa_mensal_bps" INTEGER NOT NULL,
    "prazo_meses" INTEGER NOT NULL,
    "parcela_regular_centavos" INTEGER NOT NULL,
    "ultima_parcela_centavos" INTEGER NOT NULL,
    "total_centavos" INTEGER NOT NULL,
    "vence_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "proposta_pkey" PRIMARY KEY ("solicitacao_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "usuario_auth_id_key" ON "app"."usuario"("auth_id");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_cpf_key" ON "app"."usuario"("cpf");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_email_normalizado_key" ON "app"."usuario"("email_normalizado");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_cadastro_ref_key" ON "app"."usuario"("cadastro_ref");

-- CreateIndex
CREATE INDEX "usuario_perfil_situacao_idx" ON "app"."usuario"("perfil", "situacao");

-- CreateIndex
CREATE UNIQUE INDEX "sessao_identificador_hash_key" ON "app"."sessao"("identificador_hash");

-- CreateIndex
CREATE INDEX "sessao_usuario_id_expira_em_idx" ON "app"."sessao"("usuario_id", "expira_em");

-- CreateIndex
CREATE UNIQUE INDEX "autorizacao_recuperacao_tentativa_id_key" ON "app"."autorizacao_recuperacao"("tentativa_id");

-- CreateIndex
CREATE UNIQUE INDEX "autorizacao_recuperacao_token_hash_key" ON "app"."autorizacao_recuperacao"("token_hash");

-- CreateIndex
CREATE INDEX "autorizacao_recuperacao_usuario_id_expira_em_idx" ON "app"."autorizacao_recuperacao"("usuario_id", "expira_em");

-- CreateIndex
CREATE UNIQUE INDEX "modalidade_versao_codigo_versao_key" ON "app"."modalidade_versao"("codigo", "versao");

-- CreateIndex
CREATE UNIQUE INDEX "modalidade_versao_codigo_vigente_desde_key" ON "app"."modalidade_versao"("codigo", "vigente_desde");

-- CreateIndex
CREATE INDEX "solicitacao_cliente_id_enviada_em_idx" ON "app"."solicitacao"("cliente_id", "enviada_em");

-- CreateIndex
CREATE INDEX "solicitacao_status_enviada_em_idx" ON "app"."solicitacao"("status", "enviada_em");

-- CreateIndex
CREATE INDEX "solicitacao_responsavel_id_idx" ON "app"."solicitacao"("responsavel_id");

-- CreateIndex
CREATE INDEX "solicitacao_modalidade_versao_id_idx" ON "app"."solicitacao"("modalidade_versao_id");

-- CreateIndex
CREATE UNIQUE INDEX "solicitacao_cliente_id_chave_envio_inicial_key" ON "app"."solicitacao"("cliente_id", "chave_envio_inicial");

-- CreateIndex
CREATE INDEX "atribuicao_destino_id_idx" ON "app"."atribuicao"("destino_id");

-- CreateIndex
CREATE UNIQUE INDEX "atribuicao_solicitacao_id_versao_key" ON "app"."atribuicao"("solicitacao_id", "versao");

-- CreateIndex
CREATE INDEX "intervalo_analise_solicitacao_id_iniciado_em_idx" ON "app"."intervalo_analise"("solicitacao_id", "iniciado_em");

-- CreateIndex
CREATE INDEX "intervalo_analise_analista_id_iniciado_em_idx" ON "app"."intervalo_analise"("analista_id", "iniciado_em");

-- CreateIndex
CREATE INDEX "comentario_solicitacao_id_criado_em_idx" ON "app"."comentario"("solicitacao_id", "criado_em");

-- CreateIndex
CREATE INDEX "documento_solicitacao_id_categoria_idx" ON "app"."documento"("solicitacao_id", "categoria");

-- CreateIndex
CREATE UNIQUE INDEX "documento_solicitacao_id_id_key" ON "app"."documento"("solicitacao_id", "id");

-- CreateIndex
CREATE INDEX "pendencia_solicitacao_id_aberta_em_idx" ON "app"."pendencia"("solicitacao_id", "aberta_em");

-- CreateIndex
CREATE UNIQUE INDEX "pendencia_solicitacao_id_id_key" ON "app"."pendencia"("solicitacao_id", "id");

-- CreateIndex
CREATE INDEX "item_pendencia_documento_id_idx" ON "app"."item_pendencia"("documento_id");

-- CreateIndex
CREATE UNIQUE INDEX "item_pendencia_solicitacao_id_documento_id_id_key" ON "app"."item_pendencia"("solicitacao_id", "documento_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "item_pendencia_pendencia_id_documento_id_key" ON "app"."item_pendencia"("pendencia_id", "documento_id");

-- CreateIndex
CREATE INDEX "versao_documento_titular_id_documento_id_chave_idempotencia_idx" ON "app"."versao_documento"("titular_id", "documento_id", "chave_idempotencia");

-- CreateIndex
CREATE UNIQUE INDEX "versao_documento_solicitacao_id_id_key" ON "app"."versao_documento"("solicitacao_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "versao_documento_solicitacao_id_documento_id_item_pendencia_key" ON "app"."versao_documento"("solicitacao_id", "documento_id", "item_pendencia_id");

-- CreateIndex
CREATE UNIQUE INDEX "versao_documento_documento_id_numero_key" ON "app"."versao_documento"("documento_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "arquivo_objeto_storage_key" ON "app"."arquivo"("objeto_storage");

-- CreateIndex
CREATE UNIQUE INDEX "arquivo_solicitacao_id_id_key" ON "app"."arquivo"("solicitacao_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "arquivo_versao_id_posicao_key" ON "app"."arquivo"("versao_id", "posicao");

-- CreateIndex
CREATE INDEX "conferencia_renda_solicitacao_id_conferida_em_idx" ON "app"."conferencia_renda"("solicitacao_id", "conferida_em");

-- CreateIndex
CREATE INDEX "conferencia_renda_versao_documento_id_idx" ON "app"."conferencia_renda"("versao_documento_id");

-- CreateIndex
CREATE UNIQUE INDEX "conferencia_renda_solicitacao_id_id_key" ON "app"."conferencia_renda"("solicitacao_id", "id");

-- CreateIndex
CREATE INDEX "evento_auditoria_novo_status_ocorrido_em_idx" ON "app"."evento_auditoria"("novo_status", "ocorrido_em");

-- CreateIndex
CREATE INDEX "evento_auditoria_solicitacao_id_original_id_idx" ON "app"."evento_auditoria"("solicitacao_id", "original_id");

-- CreateIndex
CREATE UNIQUE INDEX "evento_auditoria_solicitacao_id_id_key" ON "app"."evento_auditoria"("solicitacao_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "evento_auditoria_solicitacao_id_sequencia_key" ON "app"."evento_auditoria"("solicitacao_id", "sequencia");

-- CreateIndex
CREATE INDEX "acesso_restrito_solicitacao_id_ocorrido_em_idx" ON "app"."acesso_restrito"("solicitacao_id", "ocorrido_em");

-- CreateIndex
CREATE INDEX "acesso_restrito_arquivo_id_idx" ON "app"."acesso_restrito"("arquivo_id");

-- CreateIndex
CREATE UNIQUE INDEX "decisao_solicitacao_id_evento_id_key" ON "app"."decisao"("solicitacao_id", "evento_id");

-- CreateIndex
CREATE UNIQUE INDEX "decisao_solicitacao_id_conferencia_id_key" ON "app"."decisao"("solicitacao_id", "conferencia_id");

-- CreateIndex
CREATE INDEX "proposta_vence_em_idx" ON "app"."proposta"("vence_em");

-- AddForeignKey
ALTER TABLE "app"."sessao" ADD CONSTRAINT "fk_sessao_usuario" FOREIGN KEY ("usuario_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."autorizacao_recuperacao" ADD CONSTRAINT "fk_autorizacao_recuperacao_usuario" FOREIGN KEY ("usuario_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."solicitacao" ADD CONSTRAINT "fk_solicitacao_cliente" FOREIGN KEY ("cliente_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."solicitacao" ADD CONSTRAINT "fk_solicitacao_responsavel" FOREIGN KEY ("responsavel_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."solicitacao" ADD CONSTRAINT "fk_solicitacao_modalidade_versao" FOREIGN KEY ("modalidade_versao_id") REFERENCES "app"."modalidade_versao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."atribuicao" ADD CONSTRAINT "fk_atribuicao_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."solicitacao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."atribuicao" ADD CONSTRAINT "fk_atribuicao_autor" FOREIGN KEY ("autor_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."atribuicao" ADD CONSTRAINT "fk_atribuicao_origem" FOREIGN KEY ("origem_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."atribuicao" ADD CONSTRAINT "fk_atribuicao_destino" FOREIGN KEY ("destino_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."intervalo_analise" ADD CONSTRAINT "fk_intervalo_analise_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."solicitacao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."intervalo_analise" ADD CONSTRAINT "fk_intervalo_analise_analista" FOREIGN KEY ("analista_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."comentario" ADD CONSTRAINT "fk_comentario_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."solicitacao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."comentario" ADD CONSTRAINT "fk_comentario_autor" FOREIGN KEY ("autor_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."documento" ADD CONSTRAINT "fk_documento_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."solicitacao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."pendencia" ADD CONSTRAINT "fk_pendencia_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."solicitacao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."pendencia" ADD CONSTRAINT "fk_pendencia_analista" FOREIGN KEY ("analista_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."item_pendencia" ADD CONSTRAINT "fk_item_pendencia_pendencia" FOREIGN KEY ("solicitacao_id", "pendencia_id") REFERENCES "app"."pendencia"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."item_pendencia" ADD CONSTRAINT "fk_item_pendencia_documento" FOREIGN KEY ("solicitacao_id", "documento_id") REFERENCES "app"."documento"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."versao_documento" ADD CONSTRAINT "fk_versao_documento_documento" FOREIGN KEY ("solicitacao_id", "documento_id") REFERENCES "app"."documento"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."versao_documento" ADD CONSTRAINT "fk_versao_documento_item_pendencia" FOREIGN KEY ("solicitacao_id", "documento_id", "item_pendencia_id") REFERENCES "app"."item_pendencia"("solicitacao_id", "documento_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."versao_documento" ADD CONSTRAINT "fk_versao_documento_titular" FOREIGN KEY ("titular_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."arquivo" ADD CONSTRAINT "fk_arquivo_versao" FOREIGN KEY ("solicitacao_id", "versao_id") REFERENCES "app"."versao_documento"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."conferencia_renda" ADD CONSTRAINT "fk_conferencia_renda_versao_documento" FOREIGN KEY ("solicitacao_id", "versao_documento_id") REFERENCES "app"."versao_documento"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."conferencia_renda" ADD CONSTRAINT "fk_conferencia_renda_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."solicitacao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."conferencia_renda" ADD CONSTRAINT "fk_conferencia_renda_analista" FOREIGN KEY ("analista_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."evento_auditoria" ADD CONSTRAINT "fk_evento_auditoria_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."solicitacao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."evento_auditoria" ADD CONSTRAINT "fk_evento_auditoria_autor" FOREIGN KEY ("autor_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."evento_auditoria" ADD CONSTRAINT "fk_evento_auditoria_original" FOREIGN KEY ("solicitacao_id", "original_id") REFERENCES "app"."evento_auditoria"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."acesso_restrito" ADD CONSTRAINT "fk_acesso_restrito_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."solicitacao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."acesso_restrito" ADD CONSTRAINT "fk_acesso_restrito_usuario" FOREIGN KEY ("usuario_id") REFERENCES "app"."usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."acesso_restrito" ADD CONSTRAINT "fk_acesso_restrito_arquivo" FOREIGN KEY ("solicitacao_id", "arquivo_id") REFERENCES "app"."arquivo"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."decisao" ADD CONSTRAINT "fk_decisao_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."solicitacao"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."decisao" ADD CONSTRAINT "fk_decisao_evento" FOREIGN KEY ("solicitacao_id", "evento_id") REFERENCES "app"."evento_auditoria"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."decisao" ADD CONSTRAINT "fk_decisao_conferencia" FOREIGN KEY ("solicitacao_id", "conferencia_id") REFERENCES "app"."conferencia_renda"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."evidencia_decisao" ADD CONSTRAINT "fk_evidencia_decisao_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."decisao"("solicitacao_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."evidencia_decisao" ADD CONSTRAINT "fk_evidencia_decisao_versao_documento" FOREIGN KEY ("solicitacao_id", "versao_documento_id") REFERENCES "app"."versao_documento"("solicitacao_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "app"."proposta" ADD CONSTRAINT "fk_proposta_solicitacao" FOREIGN KEY ("solicitacao_id") REFERENCES "app"."decisao"("solicitacao_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Parte final do SQL inicial, dentro da mesma transação do DDL gerado.
-- Pré-requisitos externos: auth.users(id uuid PK), extensão btree_gist e papel
-- libera_api sem propriedade de objetos, herança privilegiada ou BYPASSRLS.
ALTER TABLE app.usuario
  ADD CONSTRAINT fk_usuario_auth FOREIGN KEY (auth_id)
    REFERENCES auth.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT conta_ativa CHECK (situacao <> 'ATIVA' OR auth_id IS NOT NULL),
  ADD CONSTRAINT cpf_formato CHECK (cpf ~ '^[0-9]{11}$'),
  ADD CONSTRAINT email_canonico CHECK (email_normalizado <> '' AND email_normalizado = lower(btrim(email_normalizado))),
  ADD CONSTRAINT pergunta_resposta CHECK ((pergunta_codigo IS NULL) = (resposta_hash IS NULL)
    AND (perfil <> 'CLIENTE' OR pergunta_codigo IS NOT NULL));

ALTER TABLE app.sessao ADD CONSTRAINT sessao_prazo CHECK (expira_em > criada_em AND (revogada_em IS NULL OR revogada_em >= criada_em));
ALTER TABLE app.autorizacao_recuperacao ADD CONSTRAINT recuperacao_prazo
  CHECK (expira_em = emitida_em + interval '5 minutes' AND
    (consumida_em IS NULL OR (consumida_em >= emitida_em AND consumida_em < expira_em AND invalidada_em IS NULL)));
ALTER TABLE app.modalidade_versao ADD CONSTRAINT catalogo_faixas CHECK (versao >= 1 AND taxa_mensal_bps >= 0);

ALTER TABLE app.solicitacao
  ADD CONSTRAINT pedido_faixas CHECK (valor_centavos BETWEEN 100000 AND 5000000
    AND prazo_meses BETWEEN 6 AND 48 AND renda_declarada_centavos BETWEEN 1 AND 100000000
    AND maior_parcela_centavos > 0 AND versao >= 1 AND finalidade ~ '[^[:space:]]'),
  ADD CONSTRAINT pedido_alerta CHECK (alerta_inicial =
    (maior_parcela_centavos::bigint * 100 > renda_declarada_centavos::bigint * 30)),
  ADD CONSTRAINT minuta_completa CHECK (
    num_nonnulls(minuta_valor_centavos,minuta_taxa_bps,minuta_meses) = 0 OR (
      num_nonnulls(minuta_valor_centavos,minuta_taxa_bps,minuta_meses) = 3
      AND status IN ('EM_ANALISE','PENDENTE_DOCUMENTACAO')
      AND minuta_valor_centavos BETWEEN 100000 AND valor_centavos
      AND minuta_taxa_bps BETWEEN 0 AND 1000 AND minuta_meses BETWEEN 6 AND 48));

ALTER TABLE app.atribuicao ADD CONSTRAINT atribuicao_autoria CHECK (
  versao >= 2 AND origem_id IS DISTINCT FROM destino_id AND num_nonnulls(autor_id,operador_ref)=1
  AND (operador_ref IS NULL OR (operador_ref ~ '[^[:space:]]' AND coalesce(motivo,'') ~ '[^[:space:]]')));
ALTER TABLE app.intervalo_analise
  ADD CONSTRAINT intervalo_limites CHECK ((encerrado_em IS NULL) = (motivo_fim IS NULL)
    AND (encerrado_em IS NULL OR encerrado_em >= iniciado_em)),
  ADD CONSTRAINT intervalos_sem_sobreposicao EXCLUDE USING gist
    (solicitacao_id WITH =, tstzrange(iniciado_em,encerrado_em,'[)') WITH &&);
CREATE UNIQUE INDEX um_intervalo_ativo ON app.intervalo_analise(solicitacao_id) WHERE encerrado_em IS NULL;
ALTER TABLE app.comentario ADD CONSTRAINT comentario_preenchido CHECK (mensagem ~ '[^[:space:]]');
CREATE UNIQUE INDEX um_documento_inicial ON app.documento(solicitacao_id,categoria)
  WHERE categoria IN ('RENDA','IDENTIDADE');
ALTER TABLE app.pendencia ADD CONSTRAINT pendencia_fechamento CHECK (
  (encerrada_em IS NULL) = (desfecho IS NULL) AND (encerrada_em IS NULL OR encerrada_em >= aberta_em));
CREATE UNIQUE INDEX uma_pendencia_aberta ON app.pendencia(solicitacao_id) WHERE encerrada_em IS NULL;
ALTER TABLE app.item_pendencia ADD CONSTRAINT instrucao_preenchida CHECK (instrucao ~ '[^[:space:]]');
ALTER TABLE app.versao_documento ADD CONSTRAINT versao_numero CHECK (
  numero >= 1 AND (numero = 1 OR item_pendencia_id IS NOT NULL));
ALTER TABLE app.arquivo ADD CONSTRAINT arquivo_limites CHECK (
  posicao BETWEEN 1 AND 3 AND tamanho_bytes BETWEEN 1 AND 5000000
  AND tipo_mime IN ('application/pdf','image/jpeg','image/png'));
ALTER TABLE app.conferencia_renda ADD CONSTRAINT renda_limites CHECK (
  renda_centavos BETWEEN 1 AND 100000000 AND (invalidada_em IS NULL OR invalidada_em >= conferida_em));
CREATE UNIQUE INDEX uma_renda_vigente ON app.conferencia_renda(solicitacao_id) WHERE invalidada_em IS NULL;

-- IS TRUE evita que uma condição desconhecida por causa de NULL passe no CHECK.
ALTER TABLE app.evento_auditoria
  ADD CONSTRAINT evento_forma CHECK ((sequencia >= 1 AND versao_pedido >= 1 AND (
    (tipo='CRIACAO' AND sequencia=1 AND versao_pedido=1 AND original_id IS NULL
      AND status_anterior IS NULL AND novo_status='SOLICITADA')
    OR (tipo='TRANSICAO' AND sequencia>1 AND original_id IS NULL
      AND status_anterior IS NOT NULL AND novo_status IS NOT NULL AND (
        (status_anterior='SOLICITADA' AND novo_status IN ('EM_ANALISE','CANCELADA'))
        OR (status_anterior='EM_ANALISE' AND novo_status IN ('PENDENTE_DOCUMENTACAO','APROVADA','REPROVADA','CANCELADA'))
        OR (status_anterior='PENDENTE_DOCUMENTACAO' AND novo_status IN ('EM_ANALISE','CANCELADA'))
        OR (status_anterior='APROVADA' AND novo_status IN ('CONTRATADA','CANCELADA'))))
    OR (tipo='RETIFICACAO' AND sequencia>1 AND original_id IS NOT NULL AND original_id <> id
      AND status_anterior IS NULL AND novo_status IS NULL AND mensagem_ao_cliente IS NULL))) IS TRUE),
  ADD CONSTRAINT evento_autor CHECK ((
    (tipo_autor='USUARIO' AND autor_id IS NOT NULL AND perfil_autor IS NOT NULL)
    OR (tipo_autor='SISTEMA' AND autor_id IS NULL AND perfil_autor IS NULL
        AND tipo='TRANSICAO' AND status_anterior='APROVADA' AND novo_status='CANCELADA')) IS TRUE),
  ADD CONSTRAINT evento_motivo CHECK (
    CASE WHEN tipo='RETIFICACAO' OR novo_status IN ('REPROVADA','CANCELADA')
      THEN coalesce(observacao_auditoria,'') ~ '[^[:space:]]' ELSE true END),
  ADD CONSTRAINT evento_mensagem CHECK (
    CASE WHEN novo_status='REPROVADA' OR tipo_autor='SISTEMA'
      THEN coalesce(mensagem_ao_cliente,'') ~ '[^[:space:]]' ELSE true END);
ALTER TABLE app.acesso_restrito ADD CONSTRAINT acesso_finalidade CHECK (
  (acao='AUDITORIA_EXCEPCIONAL' AND usuario_id IS NULL AND arquivo_id IS NULL AND campo IS NULL
    AND coalesce(operador_ref,'') ~ '[^[:space:]]' AND coalesce(motivo,'') ~ '[^[:space:]]')
  OR (usuario_id IS NOT NULL AND operador_ref IS NULL AND (
    (acao='LEITURA_ARQUIVO' AND arquivo_id IS NOT NULL AND campo IS NULL)
    OR (acao='REVELACAO' AND arquivo_id IS NULL AND coalesce(campo,'') ~ '[^[:space:]]'))));
ALTER TABLE app.decisao ADD CONSTRAINT decisao_risco CHECK (risco_decidido IS NOT NULL OR excecao_documental);
ALTER TABLE app.proposta
  ADD CONSTRAINT proposta_faixas CHECK (valor_centavos BETWEEN 100000 AND 5000000
    AND taxa_mensal_bps BETWEEN 0 AND 1000 AND prazo_meses BETWEEN 6 AND 48
    AND parcela_regular_centavos > 0 AND ultima_parcela_centavos > 0),
  ADD CONSTRAINT proposta_total CHECK (
    total_centavos = (prazo_meses::bigint - 1) * parcela_regular_centavos + ultima_parcela_centavos);

-- O papel da API não recebe acesso ao histórico de migrações nem ao Auth.
REVOKE ALL ON SCHEMA app FROM PUBLIC, libera_api;
REVOKE ALL ON ALL TABLES IN SCHEMA app FROM PUBLIC, libera_api;
GRANT USAGE ON SCHEMA app TO libera_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA app TO libera_api;
GRANT SELECT ON app.modalidade_versao TO libera_api;
GRANT SELECT, INSERT ON app.usuario, app.sessao, app.autorizacao_recuperacao, app.solicitacao,
  app.atribuicao, app.intervalo_analise, app.comentario, app.documento, app.pendencia,
  app.item_pendencia, app.versao_documento, app.arquivo, app.conferencia_renda,
  app.evento_auditoria, app.acesso_restrito, app.decisao, app.evidencia_decisao, app.proposta TO libera_api;
GRANT UPDATE (auth_id,situacao,pergunta_codigo,resposta_hash), DELETE ON app.usuario TO libera_api;
-- O cancelamento da reserva só pode remover contas ainda pendentes e sem vínculo.
ALTER TABLE app.usuario ENABLE ROW LEVEL SECURITY;
CREATE POLICY usuario_ler ON app.usuario FOR SELECT TO libera_api USING (true);
CREATE POLICY usuario_criar ON app.usuario FOR INSERT TO libera_api WITH CHECK (perfil='CLIENTE' AND situacao='PENDENTE' AND auth_id IS NULL);
CREATE POLICY usuario_ativar ON app.usuario FOR UPDATE TO libera_api USING (situacao='PENDENTE' AND auth_id IS NULL)
  WITH CHECK (situacao='ATIVA' AND auth_id IS NOT NULL);
CREATE POLICY usuario_remover_reserva ON app.usuario FOR DELETE TO libera_api USING (situacao='PENDENTE' AND auth_id IS NULL);
GRANT UPDATE (tokens_cifrados,expira_em,revogada_em) ON app.sessao TO libera_api;
GRANT UPDATE (consumida_em,invalidada_em) ON app.autorizacao_recuperacao TO libera_api;
GRANT UPDATE (responsavel_id,status,risco,versao,minuta_valor_centavos,minuta_taxa_bps,minuta_meses)
  ON app.solicitacao TO libera_api;
GRANT UPDATE (encerrado_em,motivo_fim) ON app.intervalo_analise TO libera_api;
GRANT UPDATE (encerrada_em,desfecho) ON app.pendencia TO libera_api;
GRANT UPDATE (descartado_em) ON app.arquivo TO libera_api;
GRANT UPDATE (invalidada_em,motivo_invalidacao) ON app.conferencia_renda TO libera_api;

-- O analista configura sua pergunta uma vez, depois do primeiro login.
CREATE POLICY usuario_pergunta ON app.usuario FOR UPDATE TO libera_api
  USING (perfil='ANALISTA' AND situacao='ATIVA' AND pergunta_codigo IS NULL)
  WITH CHECK (perfil='ANALISTA' AND situacao='ATIVA' AND pergunta_codigo IS NOT NULL);
CREATE FUNCTION app.preservar_vinculo() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.perfil = 'CLIENTE' AND (NEW.pergunta_codigo,NEW.resposta_hash)
      IS DISTINCT FROM (OLD.pergunta_codigo,OLD.resposta_hash) THEN
    RAISE EXCEPTION 'Não substituir a pergunta durante a ativação' USING ERRCODE = '23514';
  END IF;
  IF OLD.auth_id IS NOT NULL AND NEW.auth_id IS DISTINCT FROM OLD.auth_id THEN
    RAISE EXCEPTION 'A conta já possui vínculo' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER usuario_vinculo BEFORE UPDATE OF auth_id, pergunta_codigo, resposta_hash ON app.usuario
  FOR EACH ROW EXECUTE FUNCTION app.preservar_vinculo();

-- A carga pode inserir exemplos e verificar seus vínculos existentes.
GRANT USAGE ON SCHEMA app TO libera_seed;
GRANT SELECT, INSERT ON app.modalidade_versao, app.usuario TO libera_seed;
GRANT USAGE ON SEQUENCE app.modalidade_versao_id_seq, app.usuario_id_seq TO libera_seed;
CREATE POLICY usuario_carga_ler ON app.usuario FOR SELECT TO libera_seed USING (true);
CREATE POLICY usuario_carga_inserir ON app.usuario FOR INSERT TO libera_seed
  WITH CHECK (situacao = 'ATIVA' AND auth_id IS NOT NULL);
COMMIT;
