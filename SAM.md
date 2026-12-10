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

Nos deploys seguintes, use `npm run sam:build` e `sam deploy` com a configuração salva pela CLI. Os limites iniciais são 512 MB de memória e 25 segundos por invocação, com logs retidos por 14 dias. SMTP continua opcional e desativado nesta configuração. A referência dos recursos está na [documentação do AWS SAM](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-resource-function.html).
