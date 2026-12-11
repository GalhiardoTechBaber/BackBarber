import { Pool } from "pg";

export function criarPool(connectionString: string) {
  // Limita esse pool a uma conexão por instância. Se ela estiver em uso, outro pedido de conexão precisa aguardar.
  return new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
}
