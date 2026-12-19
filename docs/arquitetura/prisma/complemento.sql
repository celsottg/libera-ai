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
