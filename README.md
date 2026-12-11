# API de agendamento

Consulte o [contrato das rotas de clientes, gestor, equipe e financeiro](API.md).

Node.js 24, Express, JWT próprio e PostgreSQL do Supabase. O cliente agenda após entrar na conta e o profissional entra com e-mail e senha. A API resolve o domínio da loja, define o contexto de RLS para aquela transação e consulta o banco no schema `app`.

## Conectar o projeto do Supabase

1. No SQL Editor do projeto, aplique em ordem os arquivos locais de `../supabase/migrations`, na pasta ao lado do repositório do backend. Se a primeira migração já criou o schema `app`, aplique as migrações posteriores que ainda faltarem, em ordem, incluindo `20261210000100_seguranca_sessoes.sql` e `20261210000200_identidade_clientes.sql`. Os SQLs antigos em `db/001_agendamentos.sql` e `db/demo.sql` pertencem ao exemplo anterior.
2. Para criar o login restrito da API pela primeira vez, execute `db/criar_login_api.sql` no SQL Editor. O resultado traz a senha gerada para `barbearia_api`. Se o login já existir, use a senha existente.
3. No topo do painel, vá a **Connect → Transaction pooler** e copie a URI do **Shared pooler** com porta **6543**. Na URI troque o prefixo do usuário de `postgres.` para `barbearia_api.`, conserve a referência do projeto, o host e a porta, e substitua o marcador de senha pela senha do login de banco. Use TLS. [Conexões do Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)
4. Em `backend/.env`, preencha `DATABASE_URL`. Para uma instalação nova, copie `.env.example` para `.env` e gere um segredo JWT com `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Guarde as duas credenciais apenas no backend.

```dotenv
DATABASE_URL=postgresql://barbearia_api.REFERENCIA:SENHA@HOST_DO_POOLER:6543/postgres?sslmode=verify-full&sslrootcert=db/prod-ca-2021.crt
JWT_SECRET=SEGREDO_ALEATORIO_COM_PELO_MENOS_32_BYTES
```

Em `backend`, rode `npm ci` e `npm run db:verificar`. A verificação abre uma transação de leitura, assume o papel de aplicação e confere as funções de login e agendamento.

## Cadastrar a primeira loja

Se o banco já tiver loja, domínio, horários, dois serviços e um barbeiro com login compatível, use os cadastros existentes. Para uma loja nova:

1. Copie `.env.setup.example` para `.env.setup`. Em `SETUP_DATABASE_URL`, use a conexão administrativa PostgreSQL do projeto com TLS, reservada para esse cadastro. Preencha os campos da loja, o nome do barbeiro e o e-mail e senha que ele usará na tela da agenda.
2. Rode `npm run db:preparar-loja`. O script cria em uma transação uma loja nova, seu domínio, um barbeiro com senha protegida por scrypt, Corte (30 min, R$ 45) e Platinado (120 min, R$ 150). O expediente inicial é 08h–20h, de segunda a sábado, em São Paulo. Ajuste esses valores de exemplo antes de oferecer horários reais. Repetir um domínio, slug ou e-mail já cadastrado cancela a transação.
3. Mantenha `.env.setup` fora do deploy. A aplicação usa somente a conexão restrita de `.env`.

## Rodar e conferir no navegador

1. Em `backend`, rode `npm run build` e `npm start`.
2. Em `sistemaBarbearia`, copie `.env.example` para `.env.development.local` se o arquivo ainda não existir. Use `VITE_API_URL=/api` e `VITE_BARBEARIA_DOMINIO=estacao11.test` (ou o domínio usado no cadastro). Rode `npm ci` e `npm run dev`. O Vite encaminha `/api` ao Express na porta 3000.
3. No endereço local mostrado pelo Vite, abra `/profissional` e entre com o login do barbeiro. Abra `/agendar` em outra aba, marque Corte e Platinado, escolha o dia e horário, entre como cliente antes de escolher os serviços e confirme. A reserva inteira deve caber no expediente.
4. Escolha a mesma data na agenda do profissional. O painel busca os dados ao voltar à aba e a cada 30 segundos enquanto estiver visível. Aparece uma entrada para os dois serviços, com cliente, início, fim e valor. Com os valores iniciais, uma reserva às 09h termina às 11h30 e custa R$ 195.
5. Para rodar o teste de integração isolado, use `npm test` em `backend`. Ele aplica as migrações em PostgreSQL local (PGlite), chama as rotas HTTP e confere isolamento, sobreposição e duração. Nenhuma credencial externa é necessária.

## Rotas e Lambda

Todas as rotas têm o prefixo `/api/lojas/:dominio`.

| Método e rota | Finalidade |
| --- | --- |
| GET /catalogo | Serviços ativos, profissionais e associações da loja |
| GET /horarios | Horários para `profissionalId`, `dia` e `servicoIds` separados por vírgula |
| POST /agendamentos | Exige sessão de cliente. Recebe `profissionalId`, `servicoIds` (lista ordenada) e `inicio` (UTC em ISO). Retorna 201 com a reserva, ou 409 para sobreposição |
| POST /login | Valida `email` e `senha` da equipe e emite JWT de uma hora |
| GET /agenda | Recebe `dia=AAAA-MM-DD` e o cookie da sessão da equipe. Um profissional vê seus atendimentos. Um gestor vê a loja |

A entrada local é `dist/server.js`. A publicação usa o handler `dist/lambda.handler` e o template do AWS SAM. Consulte o [guia do build e do deploy](SAM.md) para configurar o Parameter Store, publicar a HTTP API e obter o valor de `VITE_API_URL` do React.
