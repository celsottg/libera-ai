-- Incluir no ensaio após criar o pedido 1042 e ativar o papel de execução.
-- Exercita a forma do evento em cada par, sem persistir transições independentes.
DO $$
DECLARE
  origem app.status_pedido;
  destino app.status_pedido;
  permitido boolean;
  nome text;
  aceitos int := 0;
  recusados int := 0;
BEGIN
  FOREACH origem IN ARRAY enum_range(NULL::app.status_pedido) LOOP
    FOREACH destino IN ARRAY enum_range(NULL::app.status_pedido) LOOP
      permitido := (origem::text, destino::text) IN (
        ('SOLICITADA','EM_ANALISE'), ('SOLICITADA','CANCELADA'),
        ('EM_ANALISE','PENDENTE_DOCUMENTACAO'), ('EM_ANALISE','REPROVADA'),
        ('EM_ANALISE','APROVADA'), ('EM_ANALISE','CANCELADA'),
        ('PENDENTE_DOCUMENTACAO','EM_ANALISE'), ('PENDENTE_DOCUMENTACAO','CANCELADA'),
        ('APROVADA','CONTRATADA'), ('APROVADA','CANCELADA'));
      BEGIN
        INSERT INTO app.evento_auditoria(solicitacao_id,autor_id,sequencia,tipo,status_anterior,novo_status,
          ocorrido_em,tipo_autor,perfil_autor,versao_pedido,observacao_auditoria,mensagem_ao_cliente)
        VALUES (1042,2,100,'TRANSICAO',origem,destino,now(),'USUARIO','ANALISTA',100,'Teste','Teste');
        IF NOT permitido THEN RAISE EXCEPTION 'Transição indevida de % para %',origem,destino; END IF;
        RAISE SQLSTATE 'Z0001'; -- reverter também as combinações permitidas
      EXCEPTION
        WHEN SQLSTATE 'Z0001' THEN aceitos := aceitos + 1;
        WHEN check_violation THEN
          GET STACKED DIAGNOSTICS nome = CONSTRAINT_NAME;
          IF permitido OR nome <> 'evento_forma' THEN RAISE; END IF;
          recusados := recusados + 1;
      END;
    END LOOP;
  END LOOP;
  IF aceitos <> 10 OR recusados <> 39 THEN RAISE EXCEPTION 'Matriz inesperada'; END IF;
  RAISE NOTICE '% pares permitidos e % rejeitados',aceitos,recusados;
END $$;
