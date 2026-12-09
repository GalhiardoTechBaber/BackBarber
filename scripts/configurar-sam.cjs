const { SSMClient, PutParameterCommand } = require("@aws-sdk/client-ssm");
async function configurar() {
  const { DATABASE_URL, JWT_SECRET } = process.env;
  if (!DATABASE_URL || !JWT_SECRET || Buffer.byteLength(JWT_SECRET)<32) throw Error("ConfiguracaoIncompleta");
  const url = new URL(DATABASE_URL);
  if (!url.username.startsWith("barbearia_api.") || url.searchParams.get("sslmode")!=="verify-full" ||
      url.searchParams.get("sslrootcert")!=="db/prod-ca-2021.crt") throw Error("ConfiraUsuarioRestritoECertificado");
  const ssm = new SSMClient({region:process.env.AWS_REGION || "sa-east-1"});
  try {
    await ssm.send(new PutParameterCommand({
      Name:process.env.CONFIG_PARAMETER || "/barbearia/producao/api",
      Type:"SecureString",Tier:"Standard",Overwrite:false,
      Value:JSON.stringify({DATABASE_URL,JWT_SECRET})
    }));
    console.log("Configuração criptografada criada no Parameter Store.");
  } finally {ssm.destroy();}
}
configurar().catch(e=>{console.error("Falha ao criar parâmetro:",e.name==="Error"?e.message:e.name);process.exitCode=1;});
