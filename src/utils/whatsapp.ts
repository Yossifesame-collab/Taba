import { BusinessHoursConfig, Order } from '../types/taba';
import { isOrderDeliveryFeeConfirmed } from './orderDelivery';

export const TABA_WHATSAPP_LOCAL = '01092094458';
export const TABA_WHATSAPP_INTL = '201092094458';

export function formatEgyptWhatsAppNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return TABA_WHATSAPP_INTL;
  if (digits.startsWith('20')) return digits;
  if (digits.startsWith('0')) return `20${digits.slice(1)}`;
  return `20${digits}`;
}

export function formatArabicTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const suffix = h >= 12 ? 'مساءً' : 'صباحًا';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mm = String(m).padStart(2, '0');
  return `${h12}:${mm} ${suffix}`;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export interface BusinessHoursStatus {
  enabled: boolean;
  isOpenNow: boolean;
  isOutsideHours: boolean;
  isClosedDay: boolean;
  formattedRange: string;
  outsideHoursNoticeText: string;
}

export function getStoreBusinessHoursStatus(
  businessHours?: BusinessHoursConfig,
  now: Date = new Date()
): BusinessHoursStatus {
  const openTime = businessHours?.openTime || '10:00';
  const closeTime = businessHours?.closeTime || '22:00';
  const formattedRange = `من ${formatArabicTime12h(openTime)} إلى ${formatArabicTime12h(closeTime)}`;
  const defaultAlert =
    businessHours?.outsideHoursAlertText?.trim() ||
    'تنبيه: تم إرسال هذا الطلب خارج ساعات العمل الرسمية للمعرض، وسيتم مراجعته والرد عليك فور بدء مواعيد العمل.';

  if (!businessHours || !businessHours.enabled) {
    return {
      enabled: false,
      isOpenNow: true,
      isOutsideHours: false,
      isClosedDay: false,
      formattedRange,
      outsideHoursNoticeText: '',
    };
  }

  let currentMinutes = now.getHours() * 60 + now.getMinutes();
  let currentWeekday = now.getDay();

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Cairo',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const wk = parts.find((p) => p.type === 'weekday')?.value;
    const hr = Number(parts.find((p) => p.type === 'hour')?.value);
    const min = Number(parts.find((p) => p.type === 'minute')?.value);
    if (wk && wk in WEEKDAY_MAP) currentWeekday = WEEKDAY_MAP[wk];
    if (Number.isFinite(hr) && Number.isFinite(min)) {
      currentMinutes = (hr % 24) * 60 + min;
    }
  } catch {
    // Fallback to local clock if Intl timeZone is unavailable
  }

  const closedWeekDays = Array.isArray(businessHours.closedWeekDays)
    ? businessHours.closedWeekDays
    : [];
  const isClosedDay = closedWeekDays.includes(currentWeekday);

  const [oh, om] = openTime.split(':').map(Number);
  const [ch, cm] = closeTime.split(':').map(Number);
  const openMin = (Number.isFinite(oh) ? oh : 10) * 60 + (Number.isFinite(om) ? om : 0);
  const closeMin = (Number.isFinite(ch) ? ch : 22) * 60 + (Number.isFinite(cm) ? cm : 0);

  let withinTimeWindow = true;
  if (openMin < closeMin) {
    withinTimeWindow = currentMinutes >= openMin && currentMinutes < closeMin;
  } else if (openMin > closeMin) {
    // Overnight schedule (e.g. 12:00 -> 02:00)
    withinTimeWindow = currentMinutes >= openMin || currentMinutes < closeMin;
  }

  const isOpenNow = !isClosedDay && withinTimeWindow;
  const isOutsideHours = !isOpenNow;

  const outsideHoursNoticeText = isOutsideHours
    ? `⚠️ *تنبيه: طلب خارج ساعات العمل الرسمية* (${formattedRange})\n${defaultAlert}`
    : '';

  return {
    enabled: true,
    isOpenNow,
    isOutsideHours,
    isClosedDay,
    formattedRange,
    outsideHoursNoticeText,
  };
}

export function buildProductInquiryWhatsAppUrl(
  productName: string,
  categoryName?: string,
  storePhone: string = TABA_WHATSAPP_LOCAL,
  businessHours?: BusinessHoursConfig
): string {
  const status = getStoreBusinessHoursStatus(businessHours);
  const text = [
    'السلام عليكم، أستفسر عن سعر وتوفر المنتج التالي من معرض طابا:',
    `المنتج: ${productName}`,
    categoryName ? `القسم: ${categoryName}` : '',
    status.isOutsideHours ? '' : '',
    status.isOutsideHours ? status.outsideHoursNoticeText : '',
  ]
    .filter(Boolean)
    .join('\n');

  const targetIntl = formatEgyptWhatsAppNumber(storePhone);
  return `https://wa.me/${targetIntl}?text=${encodeURIComponent(text)}`;
}

export function buildGeneralWhatsAppUrl(
  customMessage?: string,
  storePhone: string = TABA_WHATSAPP_LOCAL,
  businessHours?: BusinessHoursConfig
): string {
  const baseText = customMessage ?? 'السلام عليكم، أود التواصل مع معرض طابا بخصوص طلب.';
  const status = getStoreBusinessHoursStatus(businessHours);
  const text = status.isOutsideHours
    ? `${baseText}\n\n${status.outsideHoursNoticeText}`
    : baseText;
  const targetIntl = formatEgyptWhatsAppNumber(storePhone);
  return `https://wa.me/${targetIntl}?text=${encodeURIComponent(text)}`;
}

export function buildOrderTotalInquiryWhatsAppUrl(
  order: Order,
  storePhone: string = TABA_WHATSAPP_LOCAL,
  businessHours?: BusinessHoursConfig
): string {
  const itemsSummary = order.items
    .map((item) => `- ${item.productName} × ${item.quantity}`)
    .join('\n');
  const status = getStoreBusinessHoursStatus(businessHours);

  const lines = [
    'السلام عليكم، أود الاستفسار عن السعر الإجمالي (التوتال) وتأكيد طلبي من معرض طابا:',
    `كود الاستفسار / رقم الطلب: ${order.orderNumber}`,
    `الاسم: ${order.customerName}`,
    `رقم الهاتف: ${order.customerPhone}`,
    `العنوان: ${order.detailedAddress}`,
    order.couponCode ? `كوبون الخصم المسجل: ${order.couponCode}` : '',
    '',
    'الأصناف المطلوبة:',
    itemsSummary,
    '',
    'برجاء مراجعة التوفر وإبلاغي بتفاصيل الطلب وموعد التوصيل.',
    ...(status.isOutsideHours ? ['', status.outsideHoursNoticeText] : []),
  ].filter((line) => line !== undefined);

  const targetIntl = formatEgyptWhatsAppNumber(storePhone);
  return `https://wa.me/${targetIntl}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildStaffOrderUpdateWhatsAppUrl(order: Order): string {
  const customerWa = formatEgyptWhatsAppNumber(order.customerPhone);
  const itemsSummary = order.items
    .map((item) => `- ${item.productName} × ${item.quantity}`)
    .join('\n');
  const feeConfirmed = isOrderDeliveryFeeConfirmed(order);

  const totalLine =
    feeConfirmed && order.reviewedTotal !== undefined
      ? `الإجمالي النهائي بعد مراجعة الأسعار والتوصيل${
          order.reviewedDiscount > 0 ? ` وخصم (${order.reviewedDiscount} ج.م)` : ''
        }: ${order.reviewedTotal} ج.م`
      : 'سيتم التواصل معك هاتفيًا لتأكيد تفاصيل الطلب وإبلاغك بتكلفة التوصيل الفعلية قبل إتمام عملية التوصيل.';

  const lines = [
    `مرحبًا ${order.customerName}، معك فريق معرض طابا بخصوص طلبك رقم ${order.orderNumber}`,
    `الحالة الحالية للطلب: ${order.status}`,
    `رقم العميل المسجل: ${order.customerPhone}`,
    '',
    'المنتجات:',
    itemsSummary,
    '',
    totalLine,
    '',
    'يرجى الرد بالموافقة لإتمام التجهيز والشحن. شكرًا لاختيارك معرض طابا.',
  ];

  return `https://wa.me/${customerWa}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildQuickWhatsAppProductOrderUrl(
  productName: string,
  quantity: number,
  categoryName?: string,
  storePhone: string = TABA_WHATSAPP_LOCAL,
  businessHours?: BusinessHoursConfig,
  variantNote?: string
): string {
  const status = getStoreBusinessHoursStatus(businessHours);
  const lines = [
    'السلام عليكم، أرغب في عمل *طلب سريع* من معرض طابا:',
    `المنتج: ${productName}`,
    variantNote ? `المواصفة المختارة: ${variantNote}` : '',
    categoryName ? `القسم: ${categoryName}` : '',
    `الكمية المطلوبة: ${quantity}`,
    '',
    'برجاء تأكيد التوفر والسعر الإجمالي والتوصيل.',
    ...(status.isOutsideHours ? ['', status.outsideHoursNoticeText] : []),
  ].filter(Boolean);

  const targetIntl = formatEgyptWhatsAppNumber(storePhone);
  return `https://wa.me/${targetIntl}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildQuickWhatsAppCartOrderUrl(
  items: Array<{ productName: string; quantity: number }>,
  _zoneName?: string,
  storePhone: string = TABA_WHATSAPP_LOCAL,
  businessHours?: BusinessHoursConfig
): string {
  const summary = items.map((i) => `- ${i.productName} × ${i.quantity}`).join('\n');
  const status = getStoreBusinessHoursStatus(businessHours);
  const lines = [
    'السلام عليكم، أرغب في *طلب سريع عبر واتساب* للأصناف التالية من معرض طابا:',
    '',
    summary,
    '',
    'برجاء مراجعة توفر الأصناف وتأكيد تفاصيل الطلب والتوصيل.',
    ...(status.isOutsideHours ? ['', status.outsideHoursNoticeText] : []),
  ].filter((l) => l !== '');

  const targetIntl = formatEgyptWhatsAppNumber(storePhone);
  return `https://wa.me/${targetIntl}?text=${encodeURIComponent(lines.join('\n'))}`;
}
