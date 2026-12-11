# Publicar a API com AWS SAM

Execute os comandos na pasta `backend`. A stack usa uma Lambda Node.js 24, API Gateway **HTTP API** e o pooler PostgreSQL do Supabase. Todas as lojas compartilham a rota `ANY /api/{proxy+}`. O Express continua responsável pelo JWT e pela autorização por loja.

## Build local

No Windows desta máquina, a CLI foi instalada pelo uv. Se o terminal não reconhecer `sam`, execute no PowerShell:

```powershell
$env:Path = "$env:USERPROFILE\.local\bin;$env:Path"
```

```powershell
npm ci
npm test
npm run sam:build
sam validate --lint --region sa-east-1
```

O build prepara `.sam-src` e gera o pacote em `.aws-sam/build/ApiFunction`. Inclui o handler `dist/lambda.handler`, dependências de execução e `db/prod-ca-2021.crt`. Use `npm run sam:build` a cada mudança no TypeScript.

## Primeira publicação

1. Selecione o perfil da conta AWS de destino e a região. Os exemplos usam São Paulo. Use a mesma região para o parâmetro e a stack.

   ```powershell
   $env:AWS_REGION = "sa-east-1"
   # Se você usa um perfil nomeado:
   # $env:AWS_PROFILE = "nome-do-perfil"
   ```

2. Rode `npm run sam:configurar` uma vez. Esse comando grava no Parameter Store o SecureString Standard `/barbearia/producao/api` com `DATABASE_URL` e `JWT_SECRET` do `.env` privado. Se já existir, o comando preserva o conteúdo. A URI deve usar o login de aplicação e `sslmode=verify-full&sslrootcert=db/prod-ca-2021.crt`. O Node busca essa configuração na inicialização de cada instância da Lambda. Após rotacionar os valores, recicle as instâncias para carregar a atualização.

3. Rode `sam deploy --guided --region sa-east-1`. Escolha um nome, por exemplo `barbearia-api`. Em `FrontendOrigins`, informe as origens exatas do React separadas por vírgula, como `https://agenda.seudominio.com.br`. Para testar pelo Vite, inclua `http://localhost:5173`. Permita ao SAM criar o papel IAM da função. Quando a CLI perguntar sobre acesso à rota pública, o catálogo e a disponibilidade exigem acesso público. As rotas privadas validam o JWT no Express. A publicação cria recursos na conta AWS.

4. Copie a saída `ApiUrl` da stack, que já termina em `/api`. Configure esse valor como `VITE_API_URL` no ambiente de build do React e gere um novo build. Cadastre o hostname público da barbearia em `app.barbearia_dominios`. Para verificar o catálogo, faça um GET em `{ApiUrl}/lojas/{dominio-cadastrado}/catalogo`.

Ao atualizar para a sessão por cookie, aplique primeiro a migração `20261210000100_seguranca_sessoes.sql` no Supabase. Publique a API com a origem exata do site em `FrontendOrigins` (por exemplo, `https://lestticompany.com.br`) e em seguida publique o React no Pages. As sessões anteriores exigem novo login. Confira o login, recarregue a página e faça logout no domínio publicado. Se o navegador bloquear cookies entre o Pages e o endereço `execute-api`, use um domínio personalizado da HTTP API no mesmo site, como `api.lestticompany.com.br`, e ajuste `VITE_API_URL` para esse endereço terminado em `/api`.

Nos deploys seguintes, use `npm run sam:build` e `sam deploy` com a configuração salva pela CLI. Os limites iniciais são 512 MB de memória e 25 segundos por invocação, com logs retidos por 14 dias. A referência dos recursos está na [documentação do AWS SAM](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-resource-function.html).


## E-mail e login com Google

1. No Amazon SES, selecione a mesma região da Lambda (no seu Learner Lab, `us-east-1`). Em **Identities → Create identity**, verifique o domínio `lestticompany.com.br` com Easy DKIM. Copie os registros DKIM para o DNS da Cloudflare e selecione **DNS only**. Aguarde **Verified**. No sandbox, verifique também o destinatário de teste. Para atender clientes reais, solicite acesso de produção com o tipo **Transactional**. [Guia do SES](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)
2. No Google Auth Platform, configure **Branding** e crie um cliente OAuth do tipo **Web application**. Em **Authorized JavaScript origins**, adicione `https://lestticompany.com.br` e os domínios das outras barbearias que oferecerão Google. Para desenvolvimento, adicione `http://localhost` e `http://localhost:5173`. Copie o **Client ID**. O botão usa o SDK oficial e o catálogo entrega o ID público ao React. [Configuração do Google](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
3. Prepare SES e Google antes de ativar a migração e publicar os dois aplicativos. Após a atualização, clientes antigos devem usar **Reenviar confirmação de e-mail** e escolher sua senha no link. Os agendamentos continuam vinculados à mesma ficha. A equipe usa o login individual de trabalho. Na pasta local `supabase/migrations`, aplique no SQL Editor a migração `20261210000200_identidade_clientes.sql` após as anteriores.
4. No CMD, com o perfil do laboratório atualizado, execute os comandos abaixo na pasta do backend.

```bat
set "PATH=%USERPROFILE%\.local\bin;%PATH%"
set "AWS_PROFILE=learner-lab"
set "AWS_REGION=us-east-1"
npm run sam:build
sam deploy --guided --profile learner-lab --region us-east-1
```

Selecione a stack existente. Em `EmailIdentity`, informe o domínio verificado. Em `EmailFrom`, use o endereço de envio, por exemplo `acesso@lestticompany.com.br`. Em `GoogleClientId`, informe o Client ID público. Preserve os valores atuais de `ConfigParameter`, `FrontendOrigins` e `ExecutionRoleArn`. O papel criado pelo SAM recebe `ses:SendEmail` para essa identidade e remetente. Se usar `LabRole`, ele precisa ter essa permissão na conta e região do laboratório. A Lambda usa as credenciais temporárias do próprio papel.

5. Publique a versão atualizada do React no projeto Cloudflare Pages, em modo conectado. Teste com um endereço verificado no sandbox e confirme que o link abre a loja correta. Teste o botão Google com uma conta Gmail ou Google Workspace. Endereços já cadastrados por senha continuam usando esse método para preservar o vínculo com as reservas.
