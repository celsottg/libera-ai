\getenv password POSTGRES_PASSWORD
ALTER ROLE supabase_auth_admin WITH LOGIN PASSWORD :'password';
ALTER ROLE supabase_storage_admin WITH LOGIN PASSWORD :'password';
