import { inserirCliente } from "../clientes/repository";
import type { PoolClient } from "pg";
import { ErroHttp } from "../http/ErroHttp";
import { texto, invalido } from "../http/validacao";
import * as contas from "./contasRepository";
import * as senhas from "./senhasRepository";
import { digest, novoToken } from "./tokens";
import { conferirSenha, criarHash, versaoSenha } from "./senhas";
import { clienteAtual } from "./cliente";
import { equipe } from "./equipe";
import type { Perfil } from "./sessao";

export async function prepararConfirmacao(
  db: PoolClient,
  endereco: string,
  token: string,
  cadastro?: Record<string, unknown>,
) {
  if (cadastro) {
    const nome = texto(cadastro.nome, "nome", 120);
    const telefone = texto(cadastro.telefone, "telefone", 24);
    if (!/^\d{8,15}$/.test(telefone.replace(/\D/g, ""))) invalido("telefone");

    await contas.bloquearCadastro(db, endereco);
    if (!(await contas.emailCadastrado(db, endereco))) {
      const cliente = await inserirCliente(db, nome, telefone, endereco);
      await contas.criarConta(db, cliente, endereco, novoToken());
    }
  }
  return contas.solicitarConfirmacao(db, endereco, digest(token));
}

export async function confirmarEmail(db: PoolClient, token: string, hash: string) {
  if (!(await contas.confirmarEmail(db, digest(token), hash)))
    throw new ErroHttp(400, "Link expirado ou inválido.");
}

export async function recuperarSenha(
  db: PoolClient,
  tipo: Perfil,
  endereco: string,
  token: string,
  segredo: string,
) {
  const atual = await senhas.credencial(db, tipo, endereco);
  if (!atual) return false;
  return senhas.registrarRedefinicao(
    db,
    tipo,
    endereco,
    digest(token),
    versaoSenha(atual, segredo),
  );
}

async function substituirSenha(
  db: PoolClient,
  tipo: Perfil,
  email: string,
  atual: string,
  nova: string,
) {
  if (!(await senhas.trocarSenha(db, tipo, email, atual, nova)))
    throw new ErroHttp(409, "A conta mudou. Tente novamente.");
}

export async function redefinirSenha(db: PoolClient, token: string, hash: string, segredo: string) {
  // Consome o link e troca a senha na mesma transação.
  const pedido = await senhas.consumirRedefinicao(db, digest(token));
  if (!pedido) throw new ErroHttp(400, "Link expirado ou inválido.");
  const atual = await senhas.credencial(db, pedido.tipo, pedido.email);
  if (!atual || versaoSenha(atual, segredo) !== pedido.versao_senha)
    throw new ErroHttp(400, "Link expirado ou inválido.");
  await substituirSenha(db, pedido.tipo, pedido.email, atual, hash);
}

export async function alterarSenha(
  db: PoolClient,
  loja: string,
  segredo: string,
  tipo: Perfil,
  token: string,
  senhaAtual: unknown,
  senha: unknown,
) {
  let conta;
  if (tipo === "cliente") {
    const cliente = await clienteAtual(db, token, loja, segredo);
    conta = await senhas.credencialCliente(db, cliente);
  } else {
    const membro = await equipe(db, loja, token, segredo);
    conta = await senhas.credencialMembro(db, membro.usuario_id);
  }
  if (!conta || !(await conferirSenha(senhaAtual, conta.senha_hash)))
    throw new ErroHttp(400, "Confira a senha atual. Contas Google gerenciam a senha no Google.");
  const nova = await criarHash(senha);
  await substituirSenha(db, tipo, conta.email, conta.senha_hash, nova);
  await senhas.invalidarRedefinicoes(db, tipo, conta.email);
}
