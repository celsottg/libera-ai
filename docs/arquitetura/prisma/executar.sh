#!/bin/sh
# Executar pelo validar.sh. Tudo é descartado com os dois contêineres.
set -eu
export PGHOST=127.0.0.1 PGUSER=postgres PGDATABASE=ensaio_prisma
export MIGRATION_DATABASE_URL='postgresql://migrador@127.0.0.1/ensaio_prisma?schema=app'
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
SHOW server_version;
CREATE ROLE migrador LOGIN;
CREATE ROLE libera_api LOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE EXTENSION btree_gist;
CREATE SCHEMA app AUTHORIZATION migrador;
GRANT USAGE ON SCHEMA auth TO migrador;
GRANT REFERENCES(id) ON auth.users TO migrador;
SQL
prisma validate
prisma generate
# Exercitar uma diferença real entre dois arquivos, sem introspecção do Auth.
sed '/@@index(\[venceEm\])/d' schema.prisma > anterior.prisma
prisma migrate diff --from-schema anterior.prisma --to-schema schema.prisma --script > incremento.sql
grep -q '^CREATE INDEX "proposta_vence_em_idx"' incremento.sql
test "$(grep -Ec '^(CREATE|DROP|ALTER)' incremento.sql)" = 1
prisma migrate diff --from-empty --to-schema schema.prisma --script > base.sql
test "$(grep -c '^CREATE TABLE ' base.sql)" = 19
test "$(grep -c 'FOREIGN KEY' base.sql)" = 37
mkdir -p migrations/202612180001_base
echo 'provider = "postgresql"' > migrations/migration_lock.toml
# O migrador já é dono de app. Não precisa de CREATE no banco inteiro.
{
  echo 'BEGIN; SET LOCAL search_path=app,pg_catalog;'
  sed '/^CREATE SCHEMA IF NOT EXISTS "app";$/d' base.sql
  cat complemento.sql
  echo 'COMMIT;'
} > migrations/202612180001_base/migration.sql
prisma migrate deploy
prisma migrate deploy
prisma migrate status
psql -Xq -v ON_ERROR_STOP=1 -f ensaio.sql >/dev/null
echo "Casos negativos verificados: $(grep -c '^SELECT pg_temp.recusar' ensaio.sql)"
node disputa.mts
