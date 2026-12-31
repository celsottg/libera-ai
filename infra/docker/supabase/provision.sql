-- Executado pelo administrador depois de Auth inicializar auth.users.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'libera_migrador') THEN
    CREATE ROLE libera_migrador LOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'libera_api') THEN
    CREATE ROLE libera_api LOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'libera_seed') THEN
    CREATE ROLE libera_seed LOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'libera_operador') THEN
    CREATE ROLE libera_operador LOGIN NOINHERIT;
  END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION libera_migrador;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA auth TO libera_migrador;
GRANT REFERENCES (id) ON auth.users TO libera_migrador;
