import express from 'express';
import type { Request, Response, Router } from 'express';
import type { CountRow, ItemRow } from './db.ts';
import { getDbPool, isDbConfigured } from './db.ts';

export interface ItemRecord {
  id: number | string;
  name: string;
  description: string | null;
  price: number | string;
  quantity: number;
  updated_at: Date | string;
}

export interface QueryExecutor {
  query<T>(sql: string, values?: unknown[]): Promise<[T, unknown]>;
}

export interface ItemsRouterDependencies {
  isConfigured?: () => boolean;
  getExecutor?: () => QueryExecutor;
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_PAGE = 1_000_000;
const MAX_SEARCH_LENGTH = 120;

const UNAVAILABLE_DB_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ECONNRESET',
  'PROTOCOL_CONNECTION_LOST',
  'ER_ACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
  'ER_CON_COUNT_ERROR',
]);

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function parsePositiveIntParam(
  raw: unknown,
  fallback: number,
  maxValue: number,
  paramName: string
): { value: number } | { error: string } {
  if (raw === undefined || raw === '') {
    return { value: fallback };
  }
  if (typeof raw !== 'string') {
    return { error: `Invalid ${paramName} parameter. Must be a positive integer.` };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: fallback };
  }
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return { error: `Invalid ${paramName} parameter. Must be a positive integer.` };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return { error: `Invalid ${paramName} parameter. Must be a positive integer.` };
  }
  if (parsed > maxValue) {
    return paramName === 'limit'
      ? { value: maxValue }
      : { error: `Invalid ${paramName} parameter. Exceeds maximum allowed value.` };
  }
  return { value: parsed };
}

function parseSearchParam(req: Request): { value: string } | { error: string } {
  const raw = req.query.search !== undefined ? req.query.search : req.query.q;
  if (raw === undefined) {
    return { value: '' };
  }
  if (typeof raw !== 'string') {
    return { error: 'Invalid search parameter. Must be a text string.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length > MAX_SEARCH_LENGTH) {
    return {
      error: `Invalid search parameter. Maximum length is ${MAX_SEARCH_LENGTH} characters.`,
    };
  }
  return { value: trimmed };
}

function toItemRecord(row: ItemRow): ItemRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: row.price,
    quantity: row.quantity,
    updated_at: row.updated_at,
  };
}

function getErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return 'UNKNOWN';
}

export function createItemsRouter(deps: ItemsRouterDependencies = {}): Router {
  const router = express.Router();
  const checkConfigured = deps.isConfigured ?? isDbConfigured;
  const getExecutor = deps.getExecutor ?? (() => getDbPool());

  router.get('/', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const pageResult = parsePositiveIntParam(req.query.page, DEFAULT_PAGE, MAX_PAGE, 'page');
    if ('error' in pageResult) {
      res.status(400).json({ error: pageResult.error });
      return;
    }

    const limitResult = parsePositiveIntParam(req.query.limit, DEFAULT_LIMIT, MAX_LIMIT, 'limit');
    if ('error' in limitResult) {
      res.status(400).json({ error: limitResult.error });
      return;
    }

    const searchResult = parseSearchParam(req);
    if ('error' in searchResult) {
      res.status(400).json({ error: searchResult.error });
      return;
    }

    if (!checkConfigured()) {
      res.status(503).json({ error: 'Database connection is not configured.' });
      return;
    }

    const page = pageResult.value;
    const limit = limitResult.value;
    const offset = (page - 1) * limit;
    const search = searchResult.value;

    const whereClause = search ? "WHERE name LIKE ? ESCAPE '\\\\'" : '';
    const filterParams: unknown[] = search ? [`%${escapeLikePattern(search)}%`] : [];

    const countSql = `SELECT COUNT(*) AS total FROM items ${whereClause}`;
    const itemsSql = `SELECT id, name, description, price, quantity, updated_at FROM items ${whereClause} ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`;

    try {
      const executor = getExecutor();
      const [countRows] = await executor.query<CountRow[]>(countSql, filterParams);
      const total = Number(countRows[0]?.total ?? 0);
      const safeTotal = Number.isFinite(total) && total >= 0 ? total : 0;

      const [rows] = await executor.query<ItemRow[]>(itemsSql, [...filterParams, limit, offset]);
      const items = rows.map(toItemRecord);
      const totalPages = safeTotal === 0 ? 0 : Math.ceil(safeTotal / limit);

      res.status(200).json({
        items,
        pagination: {
          page,
          limit,
          total: safeTotal,
          totalPages,
          hasNextPage: totalPages > 0 && page < totalPages,
          hasPrevPage: page > 1 && totalPages > 0,
        },
        search,
      });
    } catch (err) {
      const code = getErrorCode(err);
      if (err instanceof Error && err.message === 'DB_NOT_CONFIGURED') {
        res.status(503).json({ error: 'Database connection is not configured.' });
        return;
      }
      console.error(`[api/items] MySQL error (${code})`);
      if (UNAVAILABLE_DB_CODES.has(code)) {
        res.status(503).json({ error: 'Database is currently unavailable.' });
        return;
      }
      res.status(500).json({ error: 'Failed to load items.' });
    }
  });

  return router;
}
