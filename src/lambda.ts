import serverlessExpress from "@codegenie/serverless-express";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { appDoAmbiente } from "./app";

async function iniciar() {
  const parametro = process.env.CONFIG_PARAMETER;
  if (parametro) {
    // O ambiente da Lambda recebe o nome do parâmetro. O SDK busca e descriptografa seu valor.
    const ssm = new SSMClient({});
    try {
      const resposta = await ssm.send(new GetParameterCommand({ Name: parametro, WithDecryption: true }));
      if (!resposta.Parameter?.Value) throw new Error("Configuração da API ausente no Parameter Store.");
      const config = JSON.parse(resposta.Parameter.Value);
      if (typeof config.DATABASE_URL !== "string" || typeof config.JWT_SECRET !== "string")
        throw new Error("Configuração da API incompleta.");
      process.env.DATABASE_URL = config.DATABASE_URL;
      process.env.JWT_SECRET = config.JWT_SECRET;
    } finally {
      ssm.destroy();
    }
  }
  // O adaptador converte eventos do API Gateway em requisições que o Express entende.
  return serverlessExpress({ app: appDoAmbiente() });
}

// Guarda a promessa de inicialização enquanto a AWS reutilizar esta instância.
let inicializacao: ReturnType<typeof iniciar> | undefined;
export async function handler(...args: Parameters<Awaited<ReturnType<typeof iniciar>>>) {
  inicializacao ??= iniciar().catch((erro) => {
    // Uma falha na inicialização permite tentar de novo na próxima invocação.
    inicializacao = undefined;
    throw erro;
  });
  // Aguarda o adaptador e então chama a função retornada com os argumentos da invocação.
  return (await inicializacao)(...args);
}
