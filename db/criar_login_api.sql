-- Executar uma vez no SQL Editor do projeto, depois da primeira migração.
-- O último SELECT devolve a senha gerada. Guarde-a no .env privado.
-- Se o login já existir, este script para antes de alterar a conta existente.
CREATE OR REPLACE FUNCTION pg_temp.criar_login_api() RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  senha text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  EXECUTE format('CREATE ROLE barbearia_api LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', senha);
  GRANT barbearia_backend TO barbearia_api;
  RETURN senha;
END;
$$;
SELECT pg_temp.criar_login_api() AS senha_do_usuario_barbearia_api;
