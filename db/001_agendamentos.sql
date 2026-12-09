BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE barbearias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);

CREATE TABLE vinculos (
  usuario_id uuid NOT NULL,
  barbearia_id uuid NOT NULL REFERENCES barbearias (id),
  papel text NOT NULL,
  PRIMARY KEY (usuario_id, barbearia_id)
);

CREATE TABLE profissionais (
  barbearia_id uuid NOT NULL REFERENCES barbearias (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY (barbearia_id, id)
);

CREATE TABLE servicos (
  barbearia_id uuid NOT NULL REFERENCES barbearias (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  duracao_minutos integer NOT NULL CHECK (duracao_minutos > 0),
  PRIMARY KEY (barbearia_id, id)
);

CREATE TABLE agendamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  barbearia_id uuid NOT NULL,
  profissional_id uuid NOT NULL,
  servico_id uuid NOT NULL,
  cliente_nome text NOT NULL CHECK (char_length(trim(cliente_nome)) BETWEEN 1 AND 120),
  inicio timestamptz NOT NULL,
  fim timestamptz NOT NULL,
  CHECK (fim > inicio),
  FOREIGN KEY (barbearia_id, profissional_id) REFERENCES profissionais (barbearia_id, id),
  FOREIGN KEY (barbearia_id, servico_id) REFERENCES servicos (barbearia_id, id),
  CONSTRAINT agendamentos_sem_sobreposicao
    EXCLUDE USING gist (
      barbearia_id WITH =,
      profissional_id WITH =,
      tstzrange(inicio, fim, '[)') WITH &&
    )
);

-- A API do exemplo usa PostgreSQL por meio do backend, sem acesso direto pelo navegador.
ALTER TABLE barbearias ENABLE ROW LEVEL SECURITY;
ALTER TABLE vinculos ENABLE ROW LEVEL SECURITY;
ALTER TABLE profissionais ENABLE ROW LEVEL SECURITY;
ALTER TABLE servicos ENABLE ROW LEVEL SECURITY;
ALTER TABLE agendamentos ENABLE ROW LEVEL SECURITY;
COMMIT;
