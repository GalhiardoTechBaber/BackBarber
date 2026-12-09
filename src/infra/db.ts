import { Pool } from "pg";

export function criarPool(connectionString: string) {
  return new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
}
