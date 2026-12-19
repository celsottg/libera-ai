-- Apenas em uma base de teste nova com auth.users(id uuid) simulado e vazio.
-- Executar como responsável do ensaio capaz de SET ROLE. Sem dados reais.
BEGIN;
DO $$
BEGIN
  IF current_database() NOT LIKE 'ensaio\_%' OR EXISTS(SELECT 1 FROM auth.users) THEN
    RAISE EXCEPTION 'Execute apenas na base simulada vazia';
  END IF;
END $$;
SET LOCAL search_path = app, pg_catalog;
SET LOCAL TIME ZONE 'UTC';

CREATE FUNCTION pg_temp.recusar(comando text, esperado text, regra text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE nome text;
BEGIN
  BEGIN
    EXECUTE comando;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS nome = CONSTRAINT_NAME;
    IF SQLSTATE <> esperado OR (regra IS NOT NULL AND nome IS DISTINCT FROM regra) THEN
      RAISE;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Esperava erro % na regra %, mas a operação passou: %', esperado, regra, comando;
END $$;

DO $$
BEGIN
  IF (SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename <> '_prisma_migrations') <> 19
    OR (SELECT count(*) FROM pg_constraint WHERE connamespace='app'::regnamespace AND contype='f') <> 38
    OR (SELECT count(*) FROM pg_constraint WHERE connamespace='app'::regnamespace AND contype='f' AND cardinality(conkey)>1) <> 11
  THEN RAISE EXCEPTION 'Estrutura diferente do DER'; END IF;
END $$;

INSERT INTO auth.users(id) VALUES (gen_random_uuid()),(gen_random_uuid());
INSERT INTO usuario(id,auth_id,nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
 SELECT 1,id,'Cliente fictício','12345678909','cliente@example.invalid','CLIENTE','ATIVA',gen_random_uuid(),'FILME','hash-ficticio',now() FROM auth.users ORDER BY id LIMIT 1;
INSERT INTO usuario(id,auth_id,nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,criado_em)
 SELECT 2,id,'Analista fictício','52998224725','analista@example.invalid','ANALISTA','ATIVA',gen_random_uuid(),now() FROM auth.users ORDER BY id DESC LIMIT 1;
INSERT INTO modalidade_versao(id,codigo,nome,versao,taxa_mensal_bps,vigente_desde) VALUES (1,'PESSOAL','Pessoal',1,100,now());
SELECT setval('app.usuario_id_seq',2);
SET LOCAL ROLE libera_api;
SELECT pg_temp.recusar('SELECT * FROM auth.users','42501');
SELECT pg_temp.recusar($q$INSERT INTO usuario(nome,cpf,email_normalizado,perfil,cadastro_ref,criado_em,pergunta_codigo,resposta_hash)
  VALUES ('Teste','12345678909','novo@example.invalid','CLIENTE',gen_random_uuid(),now(),'FILME','hash')$q$,'23505','usuario_cpf_key');
SELECT pg_temp.recusar($q$INSERT INTO usuario(nome,cpf,email_normalizado,perfil,cadastro_ref,criado_em,pergunta_codigo,resposta_hash)
  VALUES ('Teste','11144477735','cliente@example.invalid','CLIENTE',gen_random_uuid(),now(),'FILME','hash')$q$,'23505','usuario_email_normalizado_key');
SELECT pg_temp.recusar($q$INSERT INTO usuario(nome,cpf,email_normalizado,perfil,cadastro_ref,criado_em)
  VALUES ('Teste','11144477735','novo@example.invalid','ANALISTA',gen_random_uuid(),now())$q$,'42501');
INSERT INTO usuario(nome,cpf,email_normalizado,perfil,cadastro_ref,criado_em,pergunta_codigo,resposta_hash)
 VALUES ('Teste','11144477735','novo@example.invalid','CLIENTE',gen_random_uuid(),now(),'FILME','hash');
SELECT pg_temp.recusar($q$UPDATE usuario SET auth_id=gen_random_uuid(),situacao='ATIVA' WHERE situacao='PENDENTE'$q$,'23503','fk_usuario_auth');
UPDATE usuario SET pergunta_codigo='FILME', resposta_hash='novo-hash' WHERE id=2;
DELETE FROM usuario;
DO $$
BEGIN
 IF (SELECT count(*) FROM usuario) <> 2 OR NOT EXISTS(SELECT FROM usuario WHERE id=2 AND resposta_hash='novo-hash')
 THEN RAISE EXCEPTION 'Falha de reserva ou pergunta do analista'; END IF;
END $$;
RESET ROLE;
SELECT pg_temp.recusar($q$INSERT INTO usuario(nome,cpf,email_normalizado,perfil,cadastro_ref,criado_em,situacao)
  VALUES ('Teste','11144477735','novo@example.invalid','ANALISTA',gen_random_uuid(),now(),'ATIVA')$q$,'23514','conta_ativa');
SELECT pg_temp.recusar($q$INSERT INTO usuario(nome,cpf,email_normalizado,perfil,cadastro_ref,criado_em,auth_id)
  VALUES ('Teste','11144477735','novo@example.invalid','ANALISTA',gen_random_uuid(),now(),gen_random_uuid())$q$,'23503','fk_usuario_auth');

SET LOCAL ROLE libera_api;
INSERT INTO solicitacao(id,cliente_id,modalidade_versao_id,valor_centavos,prazo_meses,finalidade,
  renda_declarada_centavos,maior_parcela_centavos,alerta_inicial,chave_envio_inicial,resumo_envio_inicial,enviada_em)
SELECT x,1,1,3000000,24,'Estudo',400000,141231,true,gen_random_uuid(),'resumo',now()
FROM generate_series(1041,1042) x;
SELECT pg_temp.recusar($q$INSERT INTO solicitacao(cliente_id,modalidade_versao_id,valor_centavos,prazo_meses,finalidade,
 renda_declarada_centavos,maior_parcela_centavos,alerta_inicial,chave_envio_inicial,resumo_envio_inicial,enviada_em)
 SELECT 1,1,3000000,24,'Estudo',400000,141231,true,chave_envio_inicial,'resumo',now() FROM solicitacao WHERE id=1042$q$,
 '23505','solicitacao_cliente_id_chave_envio_inicial_key');

INSERT INTO evento_auditoria(id,solicitacao_id,autor_id,sequencia,tipo,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido)
 SELECT x,x,1,1,'CRIACAO','SOLICITADA',now(),'USUARIO','CLIENTE',1 FROM generate_series(1041,1042) x;
SELECT pg_temp.recusar('UPDATE evento_auditoria SET sequencia=2','42501');
SELECT pg_temp.recusar('DELETE FROM evento_auditoria','42501');
SELECT pg_temp.recusar('TRUNCATE evento_auditoria CASCADE','42501');
SELECT pg_temp.recusar($q$INSERT INTO evento_auditoria(solicitacao_id,autor_id,sequencia,tipo,status_anterior,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido,observacao_auditoria)
 VALUES (1042,1,2,'TRANSICAO','SOLICITADA','CANCELADA',now(),'USUARIO','CLIENTE',2,'   ')$q$,'23514','evento_motivo');
SELECT pg_temp.recusar($q$INSERT INTO evento_auditoria(solicitacao_id,autor_id,sequencia,tipo,original_id,ocorrido_em,tipo_autor,perfil_autor,versao_pedido,observacao_auditoria)
 VALUES (1042,2,2,'RETIFICACAO',1041,now(),'USUARIO','ANALISTA',1,'Nota')$q$,'23503','fk_evento_auditoria_original');

\ir matriz.sql
-- Arranjos mínimos para testar constraints isoladas, sem simular a jornada da API.
UPDATE solicitacao SET status='EM_ANALISE',responsavel_id=2,versao=2 WHERE id=1042;
SELECT pg_temp.recusar('UPDATE solicitacao SET minuta_taxa_bps=100 WHERE id=1042','23514','minuta_completa');
UPDATE solicitacao SET minuta_taxa_bps=100,minuta_valor_centavos=2400000,minuta_meses=24 WHERE id=1042;
SELECT pg_temp.recusar($q$UPDATE solicitacao SET status='APROVADA' WHERE id=1042$q$,'23514','minuta_completa');
INSERT INTO intervalo_analise(solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim)
 VALUES (1042,2,'2026-01-01 10:00','2026-01-01 10:30','PAUSA');
SELECT pg_temp.recusar($q$INSERT INTO intervalo_analise(solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim)
 VALUES (1042,2,'2026-01-01 10:20','2026-01-01 10:40','PAUSA')$q$,'23P01','intervalos_sem_sobreposicao');
INSERT INTO intervalo_analise(solicitacao_id,analista_id,iniciado_em) VALUES (1042,2,'2026-01-01 10:30');
INSERT INTO documento(id,solicitacao_id,categoria,descricao) VALUES
 (21,1042,'RENDA','Holerite'), (22,1042,'IDENTIDADE','RG'), (11,1041,'RENDA','Extrato');
INSERT INTO pendencia(id,solicitacao_id,analista_id,aberta_em) VALUES (20,1042,2,now());
SELECT pg_temp.recusar('INSERT INTO pendencia(solicitacao_id,analista_id,aberta_em) VALUES (1042,2,now())','23505','uma_pendencia_aberta');
SELECT pg_temp.recusar($q$INSERT INTO item_pendencia(solicitacao_id,documento_id,pendencia_id,instrucao)
 VALUES (1042,11,20,'Corrigir')$q$,'23503','fk_item_pendencia_documento');
INSERT INTO item_pendencia(id,solicitacao_id,documento_id,pendencia_id,instrucao) VALUES (24,1042,21,20,'Corrigir renda');
SELECT pg_temp.recusar($q$INSERT INTO versao_documento(solicitacao_id,documento_id,item_pendencia_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao)
 VALUES (1042,22,24,1,2,'RG',now(),gen_random_uuid(),'teste','{}')$q$,'23503','fk_versao_documento_item_pendencia');
INSERT INTO versao_documento(id,solicitacao_id,documento_id,item_pendencia_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao)
 VALUES (25,1042,21,24,1,2,'HOLERITE',now(),gen_random_uuid(),'teste','{}');
SELECT pg_temp.recusar($q$INSERT INTO versao_documento(solicitacao_id,documento_id,item_pendencia_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao)
 VALUES (1042,21,24,1,3,'HOLERITE',now(),gen_random_uuid(),'teste','{}')$q$,'23505');
INSERT INTO arquivo(id,solicitacao_id,versao_id,posicao,objeto_storage,nome_original,tipo_mime,tamanho_bytes,enviado_em)
 VALUES (28,1042,25,1,'privado/a','a.pdf','application/pdf',5000000,now());
SELECT pg_temp.recusar($q$INSERT INTO arquivo(solicitacao_id,versao_id,posicao,objeto_storage,nome_original,tipo_mime,tamanho_bytes,enviado_em)
 VALUES (1042,25,2,'privado/b','b.pdf','application/pdf',5000001,now())$q$,'23514','arquivo_limites');
INSERT INTO conferencia_renda(id,solicitacao_id,versao_documento_id,analista_id,renda_centavos,conferida_em)
 VALUES (27,1042,25,2,400000,now());
SELECT pg_temp.recusar('INSERT INTO conferencia_renda(solicitacao_id,versao_documento_id,analista_id,renda_centavos,conferida_em)
 VALUES (1042,25,2,400000,now())','23505','uma_renda_vigente');
SELECT pg_temp.recusar($q$INSERT INTO decisao(solicitacao_id,evento_id,conferencia_id,risco_decidido,excecao_documental)
 VALUES (1041,1041,27,'MEDIO',false)$q$,'23503','fk_decisao_conferencia');
-- Demais chaves compostas. Os pedidos 1041 e 1042 são do mesmo titular.
SELECT pg_temp.recusar($q$INSERT INTO item_pendencia(solicitacao_id,documento_id,pendencia_id,instrucao)
 VALUES (1041,11,20,'Corrigir')$q$,'23503','fk_item_pendencia_pendencia');
SELECT pg_temp.recusar($q$INSERT INTO versao_documento(solicitacao_id,documento_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao)
 VALUES (1042,11,1,1,'EXTRATO',now(),gen_random_uuid(),'teste','{}')$q$,'23503','fk_versao_documento_documento');
SELECT pg_temp.recusar($q$INSERT INTO arquivo(solicitacao_id,versao_id,posicao,objeto_storage,nome_original,tipo_mime,tamanho_bytes,enviado_em)
 VALUES (1041,25,2,'privado/c','c.pdf','application/pdf',100,now())$q$,'23503','fk_arquivo_versao');
SELECT pg_temp.recusar('INSERT INTO conferencia_renda(solicitacao_id,versao_documento_id,analista_id,renda_centavos,conferida_em)
 VALUES (1041,25,2,400000,now())','23503','fk_conferencia_renda_versao_documento');
SELECT pg_temp.recusar($q$INSERT INTO acesso_restrito(solicitacao_id,usuario_id,arquivo_id,acao,ocorrido_em)
 VALUES (1041,1,28,'LEITURA_ARQUIVO',now())$q$,'23503','fk_acesso_restrito_arquivo');
SELECT pg_temp.recusar($q$INSERT INTO decisao(solicitacao_id,evento_id,risco_decidido,excecao_documental)
 VALUES (1042,1041,'MEDIO',false)$q$,'23503','fk_decisao_evento');
INSERT INTO versao_documento(id,solicitacao_id,documento_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao)
 VALUES (12,1041,11,1,1,'EXTRATO',now(),gen_random_uuid(),'outro','{}');
INSERT INTO evento_auditoria(id,solicitacao_id,autor_id,sequencia,tipo,status_anterior,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido)
 VALUES (1043,1042,2,2,'TRANSICAO','EM_ANALISE','APROVADA',now(),'USUARIO','ANALISTA',3);
INSERT INTO decisao(solicitacao_id,evento_id,conferencia_id,risco_decidido,excecao_documental)
 VALUES (1042,1043,27,'MEDIO',false);
SELECT pg_temp.recusar('INSERT INTO evidencia_decisao(solicitacao_id,versao_documento_id) VALUES (1042,12)','23503','fk_evidencia_decisao_versao_documento');
INSERT INTO evidencia_decisao(solicitacao_id,versao_documento_id) VALUES (1042,25);
SELECT pg_temp.recusar($q$INSERT INTO proposta VALUES (1042,2400000,100,24,112976,112985,2711434,now()+interval '7 days')$q$,'23514','proposta_total');
INSERT INTO proposta VALUES (1042,2400000,100,24,112976,112985,2711433,now()+interval '7 days');
SELECT pg_temp.recusar('UPDATE proposta SET total_centavos=1','42501');
ROLLBACK;
