import serverlessExpress from "@codegenie/serverless-express";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { appDoAmbiente } from "./app";

async function iniciar() {
  const parametro = process.env.CONFIG_PARAMETER;
  if (parametro) {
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
  return serverlessExpress({ app: appDoAmbiente() });
}

let inicializacao: ReturnType<typeof iniciar> | undefined;
export async function handler(...args: Parameters<Awaited<ReturnType<typeof iniciar>>>) {
  inicializacao ??= iniciar().catch((erro) => {
    inicializacao = undefined;
    throw erro;
  });
  return (await inicializacao)(...args);
}
