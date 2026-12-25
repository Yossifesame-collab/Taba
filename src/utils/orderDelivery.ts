import { Order } from '../types/taba';

/**
 * Exact approved customer-facing confirmation notice shown after order checkout
 * and inside the storefront delivery info section.
 */
export const CUSTOMER_DELIVERY_NOTICE_TEXT =
  'سيتم التواصل معك هاتفيًا من مندوب التوصيل لتأكيد تفاصيل الطلب وإبلاغك بتكلفة التوصيل قبل إتمام عملية التوصيل.';

/**
 * Exact admin status label shown whenever a delivery fee has not yet been confirmed.
 */
export const ADMIN_DELIVERY_FEE_UNCONFIRMED_TEXT = 'تكلفة التوصيل لم تُحدد بعد';

/**
 * Internal report bucket label for new orders submitted without a delivery zone.
 */
export const UNSPECIFIED_ZONE_REPORT_LABEL = 'غير محددة (بعد التنسيق)';

/**
 * Determines whether an order's delivery fee is explicitly confirmed.
 *
 * Backwards-compatibility rule:
 * - `deliveryFeeConfirmed === true`  => confirmed.
 * - `deliveryFeeConfirmed === false` => NOT confirmed.
 * - `deliveryFeeConfirmed === undefined` (legacy orders):
 *   - `deliveryFee > 0` => preserve as historical recorded fee (confirmed).
 *   - `deliveryFee === 0` or missing => NEVER auto-treat as confirmed!
 */
export function isOrderDeliveryFeeConfirmed(
  order: Pick<Order, 'deliveryFee' | 'deliveryFeeConfirmed'>
): boolean {
  if (order.deliveryFeeConfirmed === true) return true;
  if (order.deliveryFeeConfirmed === false) return false;
  return typeof order.deliveryFee === 'number' && Number.isFinite(order.deliveryFee) && order.deliveryFee > 0;
}

/**
 * Returns the order's confirmed delivery fee, or 0 when still unconfirmed.
 */
export function getConfirmedOrderDeliveryFee(
  order: Pick<Order, 'deliveryFee' | 'deliveryFeeConfirmed'>
): number {
  if (!isOrderDeliveryFeeConfirmed(order)) return 0;
  const val = Number(order.deliveryFee);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

/**
 * Clamps any discount value to a finite non-negative amount rounded to 2 decimals.
 * Prevents negative discounts from ever inflating order totals.
 */
export function sanitizeOrderDiscount(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100) / 100;
}

/**
 * Computes authoritative internal order totals from resolved items, discount, and delivery fee state.
 * - Always clamps negative quantities, prices, discounts, and fees to >= 0.
 * - Never returns a final total (`reviewedTotal`) while `deliveryFeeConfirmed` is false.
 */
export function calculateOrderTotals(params: {
  items: Array<{ internalUnitPrice: number; quantity: number }>;
  discount: unknown;
  deliveryFee: unknown;
  deliveryFeeConfirmed: boolean;
}): {
  itemsSubtotal: number;
  safeDiscount: number;
  itemsNetAfterDiscount: number;
  safeDeliveryFee: number;
  reviewedTotal: number | undefined;
} {
  const itemsSubtotal =
    Math.round(
      params.items.reduce((sum, it) => {
        const price = Number(it.internalUnitPrice);
        const qty = Number(it.quantity);
        const safePrice = Number.isFinite(price) && price > 0 ? price : 0;
        const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
        return sum + safePrice * safeQty;
      }, 0) * 100
    ) / 100;
  const safeDiscount = sanitizeOrderDiscount(params.discount);
  const itemsNetAfterDiscount = Math.max(0, Math.round((itemsSubtotal - safeDiscount) * 100) / 100);
  const rawFee = Number(params.deliveryFee);
  const safeDeliveryFee =
    Number.isFinite(rawFee) && rawFee > 0 ? Math.round(rawFee * 100) / 100 : 0;
  const reviewedTotal = params.deliveryFeeConfirmed
    ? Math.max(0, Math.round((itemsSubtotal - safeDiscount + safeDeliveryFee) * 100) / 100)
    : undefined;

  return {
    itemsSubtotal,
    safeDiscount,
    itemsNetAfterDiscount,
    safeDeliveryFee,
    reviewedTotal,
  };
}

