import type { OrderItem } from '../types/taba';

export const ORDER_ITEM_CHUNK_SIZE = 10;
export const ORDER_ITEM_GROUP_CHUNK_COUNT = 5;
export const ORDER_ITEM_MAX_COUNT = 100;

export interface OrderValidationChunkDoc {
  id: string;
  items: OrderItem[];
}

export interface OrderValidationPlan {
  chunks: OrderValidationChunkDoc[];
  groups: OrderValidationChunkDoc[];
}

/**
 * Splits order items into atomic validation chunks (<= 10 items each) and optional
 * level-2 group docs (<= 5 chunks / 50 items each) so Firestore Security Rules can
 * strictly validate 100% of items (1..100) while staying well below the 1,000-expression
 * evaluation limit and the 10-per-doc / 20-per-batch getAfter() limits.
 *
 * Layout:
 * - 1..10 items  -> 1 chunk (`0`), 0 groups. orders.create verifies items == chunk/0.
 * - 11..50 items -> 2..5 chunks (`0..k`), 1 group (`0`). orders.create verifies items == group/0.
 * - 51..100 items -> 6..10 chunks (`0..k`), 2 groups (`0`, `1`). orders.create verifies items == group/0 + group/1.
 */
export function buildOrderValidationPlan(items: OrderItem[]): OrderValidationPlan {
  if (items.length < 1 || items.length > ORDER_ITEM_MAX_COUNT) {
    throw new Error(
      `Order item count (${items.length}) must be between 1 and ${ORDER_ITEM_MAX_COUNT}.`
    );
  }

  const chunks: OrderValidationChunkDoc[] = [];
  for (let start = 0; start < items.length; start += ORDER_ITEM_CHUNK_SIZE) {
    chunks.push({
      id: String(chunks.length),
      items: items.slice(start, start + ORDER_ITEM_CHUNK_SIZE),
    });
  }

  const groups: OrderValidationChunkDoc[] = [];
  if (items.length > ORDER_ITEM_CHUNK_SIZE) {
    for (let gStart = 0; gStart < chunks.length; gStart += ORDER_ITEM_GROUP_CHUNK_COUNT) {
      const slice = chunks.slice(gStart, gStart + ORDER_ITEM_GROUP_CHUNK_COUNT);
      const groupItems: OrderItem[] = [];
      for (const ch of slice) {
        groupItems.push(...ch.items);
      }
      groups.push({
        id: String(groups.length),
        items: groupItems,
      });
    }
  }

  return { chunks, groups };
}
