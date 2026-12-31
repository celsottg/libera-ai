DO $operador$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'libera_operador') THEN
    RAISE EXCEPTION 'Execute infra/docker/supabase/provision.sql como administrador antes de migrar.';
  END IF;

-- A credencial sem privilégios administrativos é criada por provision.sql.
GRANT USAGE ON SCHEMA app TO libera_operador;
GRANT USAGE ON SEQUENCE app.usuario_id_seq TO libera_operador;
GRANT SELECT (id, auth_id, nome, cpf, email_normalizado, perfil, situacao, cadastro_ref, criado_em),
  DELETE ON app.usuario TO libera_operador;
GRANT INSERT (nome, cpf, email_normalizado, perfil, situacao, cadastro_ref, criado_em) ON app.usuario TO libera_operador;
GRANT UPDATE (auth_id, situacao) ON app.usuario TO libera_operador;

CREATE POLICY operador_usuario_ler ON app.usuario FOR SELECT TO libera_operador USING (true);
CREATE POLICY operador_usuario_reservar ON app.usuario FOR INSERT TO libera_operador
  WITH CHECK (perfil = 'ANALISTA' AND situacao = 'PENDENTE' AND auth_id IS NULL
    AND pergunta_codigo IS NULL AND resposta_hash IS NULL);
CREATE POLICY operador_usuario_ativar ON app.usuario FOR UPDATE TO libera_operador
  USING (situacao = 'PENDENTE' AND auth_id IS NULL)
  WITH CHECK (situacao = 'ATIVA' AND auth_id IS NOT NULL);
CREATE POLICY operador_usuario_liberar ON app.usuario FOR DELETE TO libera_operador
  USING (situacao = 'PENDENTE' AND auth_id IS NULL);

ALTER POLICY usuario_ativar ON app.usuario
  USING (perfil = 'CLIENTE' AND situacao = 'PENDENTE' AND auth_id IS NULL)
  WITH CHECK (perfil = 'CLIENTE' AND situacao = 'ATIVA' AND auth_id IS NOT NULL);
ALTER POLICY usuario_remover_reserva ON app.usuario
  USING (perfil = 'CLIENTE' AND situacao = 'PENDENTE' AND auth_id IS NULL);
END
$operador$;
