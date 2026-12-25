import mysql from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';

export interface ItemRow extends RowDataPacket {
  id: number | string;
  name: string;
  description: string | null;
  price: number | string;
  quantity: number;
  updated_at: Date | string;
}

export interface CountRow extends RowDataPacket {
  total: number | string;
}

export interface DbConnectionConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

let pool: Pool | null = null;

function parseDbPort(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') {
    return 3306;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 65535) {
    return null;
  }
  return parsed;
}

function readDbConfig(): DbConnectionConfig | null {
  const host = process.env.DB_HOST?.trim() ?? '';
  const user = process.env.DB_USER?.trim() ?? '';
  const password = process.env.DB_PASSWORD ?? '';
  const database = process.env.DB_NAME?.trim() ?? '';
  const port = parseDbPort(process.env.DB_PORT);

  if (!host || !user || password === '' || !database || port === null) {
    return null;
  }

  return { host, port, user, password, database };
}

export function isDbConfigured(): boolean {
  return readDbConfig() !== null;
}

export function getDbPool(): Pool {
  if (pool) {
    return pool;
  }

  const config = readDbConfig();
  if (!config) {
    throw new Error('DB_NOT_CONFIGURED');
  }

  pool = mysql.createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    connectTimeout: 8000,
  });

  return pool;
}

export async function closeDbPool(): Promise<void> {
  if (!pool) {
    return;
  }
  const activePool = pool;
  pool = null;
  await activePool.end();
}
