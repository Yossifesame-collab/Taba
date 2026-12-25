import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  ExternalLink,
  MapPin,
  MessageCircle,
  Phone,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import { useTaba } from '../../context/TabaContext';
import { Order, OrderItem, OrderStatus } from '../../types/taba';
import { buildStaffOrderUpdateWhatsAppUrl } from '../../utils/whatsapp';
import { getOrderItemKey } from '../../utils/productVariants';
import {
  ADMIN_DELIVERY_FEE_UNCONFIRMED_TEXT,
  calculateOrderTotals,
  getConfirmedOrderDeliveryFee,
  isOrderDeliveryFeeConfirmed,
  sanitizeOrderDiscount,
} from '../../utils/orderDelivery';

const ALL_STATUSES: OrderStatus[] = [
  'طلب جديد',
  'تم التأكيد',
  'جاري التجهيز',
  'خرج للتوصيل',
  'تم التسليم',
  'ملغي',
];

function getOrderTimeMs(ord: Order): number {
  const parsed = Date.parse(ord.createdAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface AdminOrdersProps {
  focusedOrderId?: string | null;
}

export const AdminOrders: React.FC<AdminOrdersProps> = ({ focusedOrderId }) => {
  const {
    orders,
    products,
    coupons,
    settings,
    currentStaff,
    updateOrderByStaff,
    updateOrderItemsAndFeeByStaff,
    proposeSubstituteItem,
    hasMoreOrders,
    loadMoreOrders,
  } = useTaba();

  const isOrderDelayed = (ord: Order) => {
    if (ord.status === 'تم التسليم' || ord.status === 'ملغي') return false;
    const thresholdMs = (settings.delayedOrderThresholdMinutes || 60) * 60 * 1000;
    return Date.now() - new Date(ord.createdAt).getTime() >= thresholdMs;
  };

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    focusedOrderId ?? null
  );
  const [saving, setSaving] = useState(false);

  const canAccessOrders = Boolean(
    currentStaff &&
      (currentStaff.role === 'owner' ||
        currentStaff.permissions.manageOrders ||
        currentStaff.permissions.manageDelivery ||
        currentStaff.permissions.viewReports)
  );

  const openOrderPage = (orderId: string) => {
    setSelectedOrderId(orderId);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const backToOrdersList = () => {
    setSelectedOrderId(null);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  React.useEffect(() => {
    if (focusedOrderId && orders.some((o) => o.id === focusedOrderId)) {
      setSelectedOrderId(focusedOrderId);
      setStatusFilter('all');
      setQuery('');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [focusedOrderId, orders]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders
      .filter((o) => {
        if (statusFilter !== 'all' && o.status !== statusFilter) return false;
        if (q) {
          const match =
            o.orderNumber.toLowerCase().includes(q) ||
            o.customerPhone.includes(q) ||
            o.customerName.toLowerCase().includes(q);
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff = getOrderTimeMs(b) - getOrderTimeMs(a);
        if (diff !== 0) return sortOrder === 'newest' ? diff : -diff;
        return sortOrder === 'newest'
          ? b.orderNumber.localeCompare(a.orderNumber)
          : a.orderNumber.localeCompare(b.orderNumber);
      });
  }, [orders, query, statusFilter, sortOrder]);

  const activeOrder: Order | undefined = selectedOrderId
    ? orders.find((o) => o.id === selectedOrderId)
    : undefined;

  const [nextStatus, setNextStatus] = useState<OrderStatus>('طلب جديد');
  const [noteInput, setNoteInput] = useState('');
  const [discountInput, setDiscountInput] = useState<number>(0);
  const [deliveryFeeInputStr, setDeliveryFeeInputStr] = useState<string>('');
  const [feeConfirmFeedback, setFeeConfirmFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [customerApprovedInput, setCustomerApprovedInput] = useState<boolean>(false);
  const [editableItems, setEditableItems] = useState<OrderItem[]>([]);
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [subTargetProductId, setSubTargetProductId] = useState('');
  const [subProductId, setSubProductId] = useState('');
  const [subNote, setSubNote] = useState('');
  const [itemsFeedback, setItemsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const productsRef = React.useRef(products);
  productsRef.current = products;
  const lastOrderIdRef = React.useRef<string | null>(null);

  const activeOrderSignature = activeOrder
    ? `${activeOrder.id}:${activeOrder.status}:${activeOrder.history.length}:${activeOrder.items
        .map((i) => `${i.productId}|${i.selectedSize ?? ''}|${i.quantity}|${i.internalUnitPrice}`)
        .join(',')}:${activeOrder.deliveryFee ?? ''}:${String(activeOrder.deliveryFeeConfirmed)}:${activeOrder.reviewedDiscount}:${activeOrder.customerApprovedTotal}:${activeOrder.priceReviewedByStaff}`
    : '';

  React.useEffect(() => {
    if (!activeOrder) return;
    const isOrderSwitch = lastOrderIdRef.current !== activeOrder.id;
    lastOrderIdRef.current = activeOrder.id;

    const currentProducts = productsRef.current;
    const confirmedFee = isOrderDeliveryFeeConfirmed(activeOrder);
    setNextStatus(activeOrder.status);
    setDiscountInput(sanitizeOrderDiscount(activeOrder.reviewedDiscount));
    setDeliveryFeeInputStr(confirmedFee ? String(activeOrder.deliveryFee ?? 0) : '');
    setCustomerApprovedInput(activeOrder.customerApprovedTotal);
    setEditableItems(
      activeOrder.items.map((it) => {
        const catalogProd = currentProducts.find((p) => p.id === it.productId);
        const resolvedPrice =
          !activeOrder.priceReviewedByStaff && it.internalUnitPrice <= 0
            ? catalogProd?.internalPrice ?? 0
            : it.internalUnitPrice;
        return { ...it, internalUnitPrice: resolvedPrice };
      })
    );
    setCancelReasonInput(activeOrder.cancellationReason || '');
    setSubTargetProductId(
      activeOrder.items[0] ? getOrderItemKey(activeOrder.items[0], 0) : ''
    );
    setSubProductId(currentProducts.find((p) => p.availability === 'متوفر')?.id ?? '');
    if (isOrderSwitch) {
      setNoteInput('');
      setItemsFeedback(null);
      setStatusFeedback(null);
      setFeeConfirmFeedback(null);
    }
  }, [activeOrder?.id, activeOrderSignature]);

  const calcInternalSubtotal = (items: OrderItem[]) =>
    items.reduce((sum, item) => sum + item.internalUnitPrice * item.quantity, 0);

  const matchedCoupon = activeOrder?.couponCode
    ? coupons.find((c) => c.code.toUpperCase() === activeOrder.couponCode?.toUpperCase())
    : undefined;

  const handleSaveItemsAndFee = async () => {
    if (!activeOrder || saving) return;
    if (editableItems.length === 0) {
      setItemsFeedback({ type: 'error', text: 'يجب بقاء صنف واحد على الأقل في الطلب' });
      return;
    }
    setSaving(true);
    setItemsFeedback(null);
    try {
      const res = await updateOrderItemsAndFeeByStaff(activeOrder.id, {
        items: editableItems,
      });
      setItemsFeedback(
        res.ok
          ? { type: 'success', text: 'تم تحديث كميات وأسعار البنود بنجاح' }
          : { type: 'error', text: res.error ?? 'تعذر حفظ تعديل البنود' }
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeliveryFee = async () => {
    if (!activeOrder || saving) return;
    const raw = deliveryFeeInputStr.trim();
    if (raw === '') {
      setFeeConfirmFeedback({
        type: 'error',
        text: 'يرجى إدخال تكلفة التوصيل الفعلية أولًا قبل التأكيد.',
      });
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setFeeConfirmFeedback({
        type: 'error',
        text: 'يرجى إدخال رقم صحيح غير سالب لتكلفة التوصيل.',
      });
      return;
    }
    const cleanFee = Math.round(parsed * 100) / 100;
    const safeDiscount = sanitizeOrderDiscount(discountInput);
    setSaving(true);
    setFeeConfirmFeedback(null);
    try {
      const res = await updateOrderByStaff(activeOrder.id, {
        newStatus: activeOrder.status,
        items: editableItems,
        reviewedDiscount: safeDiscount,
        deliveryFee: cleanFee,
        deliveryFeeConfirmed: true,
        priceReviewedByStaff: true,
        notes: `تأكيد وحفظ تكلفة التوصيل الفعلية (${cleanFee} ج.م)`,
      });
      const resolvedFinal =
        res.computedTotal ??
        calculateOrderTotals({
          items: editableItems,
          discount: safeDiscount,
          deliveryFee: cleanFee,
          deliveryFeeConfirmed: true,
        }).reviewedTotal ??
        0;
      setFeeConfirmFeedback(
        res.ok
          ? {
              type: 'success',
              text: `تم تأكيد وحفظ تكلفة التوصيل (${cleanFee} ج.م) وتحديث الإجمالي النهائي داخليًا إلى ${resolvedFinal} ج.م`,
            }
          : { type: 'error', text: res.error ?? 'تعذر تأكيد تكلفة التوصيل' }
      );
    } finally {
      setSaving(false);
    }
  };

  const handleApplyCouponCalc = () => {
    if (!matchedCoupon) return;
    const sub = calcInternalSubtotal(editableItems);
    const val =
      matchedCoupon.discountType === 'percent'
        ? Math.round((sub * matchedCoupon.discountValue) / 100)
        : matchedCoupon.discountValue;
    setDiscountInput(sanitizeOrderDiscount(Math.min(sub, val)));
  };

  const handleSaveOrderUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || saving) return;
    const isOwner = currentStaff?.role === 'owner';
    if (nextStatus === 'ملغي' && !isOwner && !currentStaff?.permissions.cancelOrders) {
      setStatusFeedback({ type: 'error', text: 'ليس لديك صلاحية إلغاء الطلبات' });
      return;
    }

    const safeDiscount = sanitizeOrderDiscount(discountInput);
    if (discountInput < 0) {
      setStatusFeedback({ type: 'error', text: 'لا يمكن إدخال قيمة خصم سالبة.' });
      return;
    }

    setSaving(true);
    setStatusFeedback(null);
    try {
      const res = await updateOrderByStaff(activeOrder.id, {
        newStatus: nextStatus,
        notes: noteInput || `تحديث الحالة إلى ${nextStatus}`,
        reviewedDiscount: safeDiscount,
        priceReviewedByStaff: true,
        customerApprovedTotal: customerApprovedInput,
        cancellationReason: nextStatus === 'ملغي' ? cancelReasonInput : undefined,
        items: editableItems,
      });
      if (res.ok) {
        setNoteInput('');
        setStatusFeedback({
          type: 'success',
          text: `تم حفظ تحديث الطلب (${nextStatus}) والمخزون بنجاح`,
        });
      } else {
        setStatusFeedback({
          type: 'error',
          text: res.error ?? 'تعذر حفظ تحديث الطلب',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleProposeSubstitute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || !subTargetProductId || !subProductId) return;
    proposeSubstituteItem(activeOrder.id, subTargetProductId, subProductId, subNote);
    setSubNote('');
  };

  const activeOrderFeeConfirmed = activeOrder ? isOrderDeliveryFeeConfirmed(activeOrder) : false;
  const activeConfirmedFee = activeOrder ? getConfirmedOrderDeliveryFee(activeOrder) : 0;

  const safeDiscountDisplay = sanitizeOrderDiscount(discountInput);
  const previewTotals = activeOrder
    ? calculateOrderTotals({
        items: editableItems,
        discount: safeDiscountDisplay,
        deliveryFee: activeOrderFeeConfirmed ? activeConfirmedFee : 0,
        deliveryFeeConfirmed: activeOrderFeeConfirmed,
      })
    : undefined;

  const previewOrderForWa: Order | undefined = activeOrder
    ? {
        ...activeOrder,
        items: editableItems,
        deliveryFee: activeOrderFeeConfirmed ? activeConfirmedFee : 0,
        deliveryFeeConfirmed: activeOrderFeeConfirmed,
        reviewedDiscount: safeDiscountDisplay,
        reviewedTotal: previewTotals?.reviewedTotal,
      }
    : undefined;

  if (!canAccessOrders) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-8 text-center text-sm font-bold text-[#DC2626]">
        ليس لديك صلاحية عرض تفاصيل الطلبات أو الأسعار الداخلية.
      </div>
    );
  }

  // Dedicated Full-Page Order Details View
  if (activeOrder && previewOrderForWa && previewTotals) {
    const internalSub = previewTotals.itemsSubtotal;
    const itemsNetAfterDiscount = previewTotals.itemsNetAfterDiscount;
    const computedFinalTotal = previewTotals.reviewedTotal ?? itemsNetAfterDiscount;

    return (
      <div className="space-y-3">
        {/* Top Bar: Back + Order Identity + Quick Actions */}
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={backToOrdersList}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-extrabold text-slate-800 cursor-pointer no-print"
              >
                <ArrowRight className="w-4 h-4" />
                <span>العودة إلى قائمة الطلبات</span>
              </button>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums">
                طلب رقم {activeOrder.orderNumber}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                  activeOrder.status === 'ملغي'
                    ? 'bg-red-100 text-[#DC2626]'
                    : activeOrder.status === 'تم التسليم'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-blue-100 text-[#1D4ED8]'
                }`}
              >
                {activeOrder.status}
              </span>
              {isOrderDelayed(activeOrder) && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-[#DC2626] text-[11px] font-bold">
                  <Clock className="w-3.5 h-3.5" />
                  <span>طلب متأخر</span>
                </span>
              )}
            <span className="text-[11px] text-slate-500 tabular-nums border-r border-slate-200 pr-2.5">
              {new Date(activeOrder.createdAt).toLocaleString('ar-EG')}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <a
              href={buildStaffOrderUpdateWhatsAppUrl(previewOrderForWa)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" />
              <span>إرسال التحديث واتساب</span>
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة الطلب</span>
            </button>
          </div>
        </div>

        {/* Above-the-fold Full Order Summary Grid (Mobile & Desktop) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5 text-xs">
            <div className="flex items-center gap-1.5 font-extrabold text-slate-900 text-xs">
              <User className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>بيانات العميل</span>
            </div>
            <div className="font-bold text-slate-800 text-sm">{activeOrder.customerName}</div>
            <div className="flex items-center gap-2">
              <Phone className="w-3.5 h-3.5 text-slate-500" />
              <a
                href={`tel:${activeOrder.customerPhone}`}
                className="font-extrabold text-[#1D4ED8] hover:underline tabular-nums"
              >
                {activeOrder.customerPhone}
              </a>
            </div>
            <div
              className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                activeOrder.customerApprovedTotal
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {activeOrder.customerApprovedTotal
                ? 'موافقة العميل على الإجمالي مسجلة'
                : 'بانتظار موافقة العميل على الإجمالي'}
            </div>
            {activeOrder.notes && (
              <div className="pt-1.5 border-t border-slate-100 text-slate-700 leading-relaxed">
                <strong>ملاحظات الطلب:</strong> {activeOrder.notes}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1 text-xs text-slate-700">
            <div className="flex items-center gap-1.5 font-extrabold text-slate-900 text-xs">
              <MapPin className="w-3.5 h-3.5 text-[#d9273e]" />
              <span>العنوان والتوصيل</span>
            </div>
            <div className="font-bold text-slate-900">
              {activeOrder.zoneName?.trim()
                ? `${activeOrder.zoneName} (طلب سابق)`
                : 'بدون تحديد منطقة مسبق'}
              {activeOrder.addressType ? ` (${activeOrder.addressType})` : ''}
            </div>
            <div className="leading-relaxed">{activeOrder.detailedAddress}</div>
            {(activeOrder.streetName ||
              activeOrder.buildingNumber ||
              activeOrder.floorNumber ||
              activeOrder.apartmentNumber) && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
                {activeOrder.streetName && <span>شارع: {activeOrder.streetName}</span>}
                {activeOrder.buildingNumber && (
                  <span>عقار/برج: {activeOrder.buildingNumber}</span>
                )}
                {activeOrder.floorNumber && <span>الدور: {activeOrder.floorNumber}</span>}
                {activeOrder.apartmentNumber && (
                  <span>شقة/محل: {activeOrder.apartmentNumber}</span>
                )}
              </div>
            )}
            <div className="text-[11px] text-slate-600">
              علامة مميزة: <strong>{activeOrder.landmark || '—'}</strong>
            </div>
            {activeOrder.locationUrl && (
              <a
                href={activeOrder.locationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1D4ED8] hover:underline no-print pt-1"
              >
                <ExternalLink className="w-3 h-3" />
                <span>فتح موقع العميل على خرائط جوجل</span>
              </a>
            )}
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 space-y-1 text-xs">
            <div className="font-extrabold text-[#0b347e] text-xs">ملخص الحساب الداخلي</div>
            <div className="flex justify-between">
              <span className="text-slate-600">عدد الأصناف:</span>
              <strong className="tabular-nums">{editableItems.length} صنف</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">إجمالي المنتجات:</span>
              <strong className="tabular-nums">{internalSub} ج.م</strong>
            </div>
            <div className="flex justify-between items-center gap-2">
              <span className="text-slate-600">تكلفة التوصيل:</span>
              {activeOrderFeeConfirmed ? (
                <strong className="tabular-nums text-emerald-700">
                  {activeConfirmedFee} ج.م (مؤكدة)
                </strong>
              ) : (
                <strong className="text-amber-700 bg-amber-100 px-2 py-0.5 rounded text-[11px]">
                  {ADMIN_DELIVERY_FEE_UNCONFIRMED_TEXT}
                </strong>
              )}
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">الخصم المراجع:</span>
              <strong className="tabular-nums text-[#d9273e]">- {discountInput} ج.م</strong>
            </div>
            {activeOrderFeeConfirmed ? (
              <div className="flex justify-between border-t border-blue-200 pt-1 text-sm font-extrabold text-[#0b347e]">
                <span>الإجمالي النهائي الداخلي:</span>
                <span className="tabular-nums">{computedFinalTotal} ج.م</span>
              </div>
            ) : (
              <div className="border-t border-blue-200 pt-1 space-y-0.5">
                <div className="flex justify-between text-xs font-extrabold text-slate-800">
                  <span>إجمالي المنتجات بعد الخصم (قبل التوصيل):</span>
                  <span className="tabular-nums">{itemsNetAfterDiscount} ج.م</span>
                </div>
                <div className="text-[11px] font-bold text-amber-800">
                  غير نهائي — بانتظار تسجيل وتأكيد تكلفة التوصيل الفعلية.
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Full-Width Side-by-Side Workspace (Items + Controls visible together above the fold) */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Editable Internal Price & Items Review Table */}
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-700">
                  المنتجات والأسعار الداخلية للمراجعة (قابلة للتعديل في الإدارة فقط):
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveItemsAndFee()}
                  className="px-3 py-1 rounded-lg bg-slate-900 disabled:opacity-60 text-white text-[11px] font-semibold cursor-pointer no-print"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ تعديل البنود والأسعار'}
                </button>
              </div>

              {itemsFeedback && (
                <div
                  className={`text-xs font-medium rounded-lg p-2 border ${
                    itemsFeedback.type === 'error'
                      ? 'text-[#DC2626] bg-red-50 border-red-200'
                      : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  }`}
                >
                  {itemsFeedback.text}
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-2.5 font-semibold">المنتج</th>
                      <th className="p-2.5 font-semibold">الكمية</th>
                      <th className="p-2.5 font-semibold">سعر الوحدة الداخلي</th>
                      <th className="p-2.5 font-semibold">الإجمالي الفرعي</th>
                      <th className="p-2.5 font-semibold no-print">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {editableItems.map((item, idx) => (
                      <tr key={getOrderItemKey(item, idx)}>
                        <td className="p-2.5 font-medium text-slate-900">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{item.productName}</span>
                            {item.selectedSize && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[11px] font-bold text-[#1554b9]">
                                المقاس: {item.selectedSize}
                              </span>
                            )}
                          </div>
                          {item.substitute && (
                            <div className="mt-1 text-[11px] text-amber-800">
                              بديل مقترح: {item.substitute.productName} (
                              {item.substitute.status === 'pending'
                                ? 'بانتظار موافقة العميل'
                                : item.substitute.status === 'accepted'
                                ? 'وافق العميل'
                                : 'رفض العميل'}
                              )
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 tabular-nums">
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) => {
                              const val = Math.max(1, Number(e.target.value) || 1);
                              setEditableItems((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, quantity: val } : it))
                              );
                            }}
                            className="w-16 rounded border border-slate-200 px-2 py-1 text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2.5 tabular-nums">
                          <input
                            type="number"
                            min={0}
                            value={item.internalUnitPrice}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setEditableItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, internalUnitPrice: val } : it
                                )
                              );
                            }}
                            className="w-20 rounded border border-slate-200 px-2 py-1 text-xs tabular-nums"
                          />{' '}
                          ج.م
                        </td>
                        <td className="p-2.5 tabular-nums font-bold">
                          {item.internalUnitPrice * item.quantity} ج.م
                        </td>
                        <td className="p-2.5 no-print">
                          {editableItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditableItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="حذف البند"
                              className="text-slate-400 hover:text-[#DC2626] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-2.5">
                <div className="flex justify-between">
                  <span>إجمالي المنتجات الداخلي:</span>
                  <strong className="tabular-nums">{calcInternalSubtotal(editableItems)} ج.م</strong>
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 space-y-2 no-print">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-900">
                      تكلفة التوصيل الفعلية (داخليًا فقط):
                    </span>
                    {activeOrderFeeConfirmed ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                        مؤكدة: {activeConfirmedFee} ج.م
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[11px] font-bold">
                        {ADMIN_DELIVERY_FEE_UNCONFIRMED_TEXT}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={deliveryFeeInputStr}
                        onChange={(e) => setDeliveryFeeInputStr(e.target.value)}
                        placeholder="أدخل التكلفة الفعلية"
                        className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                      />
                      <strong>ج.م</strong>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleConfirmDeliveryFee()}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0b347e] hover:bg-[#082964] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                    >
                      {activeOrderFeeConfirmed
                        ? 'تحديث وتأكيد تكلفة التوصيل'
                        : 'تأكيد وحفظ تكلفة التوصيل'}
                    </button>
                  </div>
                  {feeConfirmFeedback && (
                    <div
                      className={`text-[11px] font-bold rounded-md p-2 border ${
                        feeConfirmFeedback.type === 'error'
                          ? 'text-[#DC2626] bg-red-50 border-red-200'
                          : 'text-emerald-800 bg-emerald-50 border-emerald-200'
                      }`}
                    >
                      {feeConfirmFeedback.text}
                    </div>
                  )}
                </div>

                {activeOrder.couponCode && (
                  <div className="flex flex-wrap justify-between items-center text-[#1D4ED8] gap-2">
                    <span>
                      الكوبون المسجل ({activeOrder.couponCode}
                      {matchedCoupon
                        ? ` — ${
                            matchedCoupon.discountType === 'percent'
                              ? `${matchedCoupon.discountValue}%`
                              : `${matchedCoupon.discountValue} ج.م`
                          }`
                        : ''}
                      ):
                    </span>
                    <div className="flex items-center gap-2">
                      {matchedCoupon && (
                        <button
                          type="button"
                          onClick={handleApplyCouponCalc}
                          className="underline text-[11px] font-bold cursor-pointer no-print"
                        >
                          حساب الخصم تلقائيًا
                        </button>
                      )}
                      <strong className="tabular-nums">خصم {discountInput} ج.م</strong>
                    </div>
                  </div>
                )}
                {activeOrderFeeConfirmed ? (
                  <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                    <span>الإجمالي النهائي الداخلي (شامل التوصيل المؤكد):</span>
                    <span className="tabular-nums">{computedFinalTotal} ج.م</span>
                  </div>
                ) : (
                  <div className="flex justify-between border-t border-slate-200 pt-1.5 text-xs sm:text-sm font-bold text-slate-800">
                    <span>إجمالي المنتجات بعد الخصم (قبل التوصيل):</span>
                    <span className="tabular-nums">{itemsNetAfterDiscount} ج.م</span>
                  </div>
                )}
              </div>
            </div>

            {/* Staff Update Status & Review Form (Beside Items Table on Desktop) */}
            <form onSubmit={handleSaveOrderUpdate} className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5 no-print">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    تحديث حالة الطلب
                  </label>
                  <select
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value as OrderStatus)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  >
                    {ALL_STATUSES.map((st) => {
                      const canCancel =
                        currentStaff?.role === 'owner' || currentStaff?.permissions.cancelOrders;
                      return (
                        <option key={st} value={st} disabled={st === 'ملغي' && !canCancel}>
                          {st}
                          {st === 'ملغي' && !canCancel ? ' (يتطلب صلاحية الإلغاء)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    قيمة الخصم المراجع (ج.م)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={discountInput}
                    onChange={(e) => setDiscountInput(sanitizeOrderDiscount(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={customerApprovedInput}
                  onChange={(e) => setCustomerApprovedInput(e.target.checked)}
                />
                <span>تمت موافقة العميل على الإجمالي النهائي عبر واتساب</span>
              </label>

              {nextStatus === 'ملغي' && (
                <div>
                  <label className="block text-xs font-bold text-[#DC2626] mb-1">
                    سبب الإلغاء *
                  </label>
                  <input
                    type="text"
                    required
                    value={cancelReasonInput}
                    onChange={(e) => setCancelReasonInput(e.target.value)}
                    placeholder="اكتب سبب الإلغاء لتسجيله في السجل"
                    className="w-full rounded-lg border border-red-200 px-3 py-2 text-sm focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ملاحظات الموظف (تُسجل في سجل التعديلات)
                </label>
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="مثال: تمت مراجعة الأسعار وإرسال الإجمالي عبر واتساب"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              {statusFeedback && (
                <div
                  className={`text-xs font-medium rounded-lg p-2.5 border ${
                    statusFeedback.type === 'error'
                      ? 'text-[#DC2626] bg-red-50 border-red-200'
                      : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  }`}
                >
                  {statusFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                {saving ? 'جاري حفظ التحديث...' : 'حفظ تحديث الطلب والأسعار'}
              </button>
            </form>
          </div>

            {/* Propose Substitute Item */}
            <form
              onSubmit={handleProposeSubstitute}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 no-print"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <RefreshCw className="w-4 h-4 text-[#1D4ED8]" />
                <span>اقتراح منتج بديل (لا يتم الاستبدال إلا بموافقة العميل)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={subTargetProductId}
                  onChange={(e) => setSubTargetProductId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  {activeOrder.items.map((it, idx) => {
                    const key = getOrderItemKey(it, idx);
                    return (
                      <option key={key} value={key}>
                        الصنف الأصلي: {it.productName}
                        {it.selectedSize ? ` (المقاس: ${it.selectedSize})` : ''}
                      </option>
                    );
                  })}
                </select>
                <select
                  value={subProductId}
                  onChange={(e) => setSubProductId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  {products
                    .filter((p) => p.availability !== 'غير متوفر')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        البديل: {p.name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={subNote}
                  onChange={(e) => setSubNote(e.target.value)}
                  placeholder="رسالة توضيحية للعميل عن البديل..."
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  إرسال المقترح للعميل
                </button>
              </div>
            </form>

            {/* History Log */}
            <div className="border-t border-slate-100 pt-4 space-y-2">
              <div className="text-xs font-bold text-slate-700">سجل تغييرات الطلب:</div>
              {activeOrder.history.map((h) => (
                <div key={h.id} className="text-xs text-slate-600 flex flex-wrap justify-between gap-2">
                  <span>
                    <strong>{h.changedBy}:</strong> {h.oldStatus} ← {h.newStatus} ({h.notes})
                  </span>
                  <span className="tabular-nums text-slate-400">
                    {new Date(h.changedAt).toLocaleString('ar-EG')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
  }

  // Orders List View (click any order to open its dedicated full-page details view)
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">إدارة الطلبات ومراجعة الأسعار</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            اضغط على أي طلب لفتح صفحته المستقلة بكافة التفاصيل والمنتجات والأسعار الداخلية دون الحاجة للنزول للأسفل.
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center gap-3 no-print">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث برقم الطلب أو رقم الهاتف أو اسم العميل..."
            className="w-full rounded-lg border border-slate-200 pr-9 pl-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
          />
        </div>
        <select
          aria-label="تصفية الطلبات حسب الحالة"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
        >
          <option value="all">كل الحالات ({orders.length})</option>
          {ALL_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <select
          aria-label="ترتيب الطلبات حسب التاريخ"
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 focus:border-[#1D4ED8] focus:outline-none"
        >
          <option value="newest">الأحدث أولًا</option>
          <option value="oldest">الأقدم أولًا</option>
        </select>
      </div>

      {/* Full-Width Orders List */}
      <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden shadow-xs no-print">
        {filteredOrders.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            لا توجد طلبات مطابقة للبحث.
          </div>
        ) : (
          filteredOrders.map((ord) => {
            const delayed = isOrderDelayed(ord);
            return (
              <button
                key={ord.id}
                type="button"
                onClick={() => openOrderPage(ord.id)}
                className="w-full text-right p-4 sm:p-5 hover:bg-blue-50/60 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm sm:text-base font-extrabold text-slate-900 tabular-nums">
                      {ord.orderNumber}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        ord.status === 'ملغي'
                          ? 'bg-red-100 text-[#DC2626]'
                          : ord.status === 'تم التسليم'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-blue-100 text-[#1D4ED8]'
                      }`}
                    >
                      {ord.status}
                    </span>
                    {delayed && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-[#DC2626] text-[10px] font-bold">
                        <Clock className="w-3 h-3" />
                        <span>متأخر</span>
                      </span>
                    )}
                  </div>
                  <div className="text-xs sm:text-sm text-slate-700 font-semibold">
                    {ord.customerName} · <span className="tabular-nums">{ord.customerPhone}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] sm:text-xs text-slate-500">
                    <span>
                      {ord.zoneName?.trim() ? `${ord.zoneName} · ` : ''}
                      {ord.items.length} أصناف
                    </span>
                    {isOrderDeliveryFeeConfirmed(ord) ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold tabular-nums">
                        التوصيل مؤكد: {getConfirmedOrderDeliveryFee(ord)} ج.م
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-bold">
                        {ADMIN_DELIVERY_FEE_UNCONFIRMED_TEXT}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {new Date(ord.createdAt).toLocaleString('ar-EG')}
                  </span>
                  <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0b347e] text-white text-xs font-bold">
                    <span>عرض التفاصيل</span>
                  </span>
                </div>
              </button>
            );
          })
        )}
        {hasMoreOrders && (
          <button
            type="button"
            onClick={loadMoreOrders}
            className="w-full py-3 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-[#1D4ED8] cursor-pointer"
          >
            تحميل المزيد من الطلبات (عرض {orders.length}+)
          </button>
        )}
      </div>
    </div>
  );
};
