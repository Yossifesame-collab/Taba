import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  Home,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  PhoneCall,
  Plus,
  Printer,
  ShoppingBag,
  Store,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTaba } from '../../context/TabaContext';
import { AddressPlaceType, Order } from '../../types/taba';
import {
  buildOrderTotalInquiryWhatsAppUrl,
  buildQuickWhatsAppCartOrderUrl,
  getStoreBusinessHoursStatus,
} from '../../utils/whatsapp';
import { BrandLogo } from '../BrandLogo';
import { ProductVisual } from '../ProductVisual';
import { formatTrackingSecret } from '../../utils/crypto';
import { normalizePhoneDigits } from '../../utils/phone';
import { getOrderItemKey } from '../../utils/productVariants';
import {
  appendOutOfStockPreferenceNote,
  OUT_OF_STOCK_OPTIONS,
  OutOfStockPreference,
} from '../../utils/smartSearch';
import {
  clearSavedCustomerProfile,
  CUSTOMER_PROFILE_STORAGE_KEY,
  hasAnySavedCustomerData,
  loadSavedCustomerProfile,
  saveCustomerProfile,
} from '../../utils/customerProfile';

const CHECKOUT_IDEM_STORAGE_KEY = 'taba_active_checkout_idem_v1';

function generateCheckoutIdemKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `k-${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }
  return `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getOrCreateCheckoutIdemKey(): string {
  try {
    const saved = localStorage.getItem(CHECKOUT_IDEM_STORAGE_KEY);
    if (saved && /^[a-zA-Z0-9_-]{8,64}$/.test(saved)) {
      return saved;
    }
    const fresh = generateCheckoutIdemKey();
    localStorage.setItem(CHECKOUT_IDEM_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateCheckoutIdemKey();
  }
}

function rotateCheckoutIdemKey(): string {
  const fresh = generateCheckoutIdemKey();
  try {
    localStorage.setItem(CHECKOUT_IDEM_STORAGE_KEY, fresh);
  } catch {
    // Ignore storage error
  }
  return fresh;
}

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenTrackingWithOrder: (orderNumber: string, phone: string, trackingSecret?: string) => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  onOpenTrackingWithOrder,
}) => {
  const {
    cart,
    products,
    zones,
    settings,
    updateCartQty,
    removeFromCart,
    clearCart,
    validateCouponAsync,
    submitOrder,
  } = useTaba();

  const activeZones = useMemo(() => zones.filter((z) => z.isActive), [zones]);
  const hoursStatus = getStoreBusinessHoursStatus(settings.businessHours);

  const initialSavedProfile = useMemo(() => loadSavedCustomerProfile(), []);
  const hasHydratedProfileRef = useRef(true);

  const [customerName, setCustomerName] = useState(() => initialSavedProfile.customerName ?? '');
  const [customerPhone, setCustomerPhone] = useState(() => initialSavedProfile.customerPhone ?? '');
  const [zoneId, setZoneId] = useState<string>(() => {
    const savedZone = initialSavedProfile.zoneId;
    if (savedZone && activeZones.some((z) => z.id === savedZone)) return savedZone;
    return activeZones[0]?.id ?? '';
  });
  const [addressType, setAddressType] = useState<AddressPlaceType>(
    () => initialSavedProfile.addressType ?? 'شقة'
  );
  const [streetName, setStreetName] = useState(() => initialSavedProfile.streetName ?? '');
  const [buildingNumber, setBuildingNumber] = useState(
    () => initialSavedProfile.buildingNumber ?? ''
  );
  const [floorNumber, setFloorNumber] = useState(() => initialSavedProfile.floorNumber ?? '');
  const [apartmentNumber, setApartmentNumber] = useState(
    () => initialSavedProfile.apartmentNumber ?? ''
  );
  const [locationUrl, setLocationUrl] = useState(() => initialSavedProfile.locationUrl ?? '');
  const [landmark, setLandmark] = useState(() => initialSavedProfile.landmark ?? '');
  const [notes, setNotes] = useState(() => initialSavedProfile.notes ?? '');
  const [outOfStockPref, setOutOfStockPref] = useState<OutOfStockPreference>(
    () => initialSavedProfile.outOfStockPref ?? 'contact'
  );
  const [saveAddressForFuture, setSaveAddressForFuture] = useState(true);
  const [profileClearedNotice, setProfileClearedNotice] = useState(false);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);

  const [couponCode, setCouponCode] = useState('');
  const [couponChecking, setCouponChecking] = useState(false);
  const [couponFeedback, setCouponFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingLockRef = useRef(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => getOrCreateCheckoutIdemKey());
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [completedTrackingSecret, setCompletedTrackingSecret] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const [secretCopied, setSecretCopied] = useState(false);

  // Ensure zoneId always points to an active zone once Firestore zones load
  useEffect(() => {
    if (activeZones.length === 0) return;
    if (!zoneId || !activeZones.some((z) => z.id === zoneId)) {
      const savedZone = loadSavedCustomerProfile().zoneId;
      if (savedZone && activeZones.some((z) => z.id === savedZone)) {
        setZoneId(savedZone);
      } else {
        setZoneId(activeZones[0].id);
      }
    }
  }, [activeZones, zoneId]);

  // Auto-save customer details immediately (debounced) so leaving mid-checkout never loses info
  useEffect(() => {
    if (!hasHydratedProfileRef.current || !saveAddressForFuture) return;
    const hasEnteredData = hasAnySavedCustomerData({
      customerName,
      customerPhone,
      streetName,
      buildingNumber,
      floorNumber,
      apartmentNumber,
      landmark,
      locationUrl,
      notes,
    });
    if (!hasEnteredData && !hasAnySavedCustomerData(loadSavedCustomerProfile())) {
      return;
    }
    const timer = window.setTimeout(() => {
      saveCustomerProfile({
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        zoneId: zoneId || undefined,
        addressType,
        streetName: streetName.trim() || undefined,
        buildingNumber: buildingNumber.trim() || undefined,
        floorNumber: floorNumber.trim() || undefined,
        apartmentNumber: apartmentNumber.trim() || undefined,
        landmark: landmark.trim() || undefined,
        locationUrl: locationUrl.trim() || undefined,
        notes: notes.trim() || undefined,
        outOfStockPref,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    saveAddressForFuture,
    customerName,
    customerPhone,
    zoneId,
    addressType,
    streetName,
    buildingNumber,
    floorNumber,
    apartmentNumber,
    landmark,
    locationUrl,
    notes,
    outOfStockPref,
  ]);

  // Re-sync name/phone when updated from another form (e.g. MissingProductModal / InfoHubModal) or tab
  useEffect(() => {
    if (!isOpen) return;
    const saved = loadSavedCustomerProfile();
    if (!customerName && saved.customerName) setCustomerName(saved.customerName);
    if (!customerPhone && saved.customerPhone) setCustomerPhone(saved.customerPhone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CUSTOMER_PROFILE_STORAGE_KEY) return;
      const saved = loadSavedCustomerProfile();
      setCustomerName(saved.customerName ?? '');
      setCustomerPhone(saved.customerPhone ?? '');
      if (saved.zoneId && activeZones.some((z) => z.id === saved.zoneId)) setZoneId(saved.zoneId);
      if (saved.addressType) setAddressType(saved.addressType);
      setStreetName(saved.streetName ?? '');
      setBuildingNumber(saved.buildingNumber ?? '');
      setFloorNumber(saved.floorNumber ?? '');
      setApartmentNumber(saved.apartmentNumber ?? '');
      setLandmark(saved.landmark ?? '');
      setLocationUrl(saved.locationUrl ?? '');
      setNotes(saved.notes ?? '');
      if (saved.outOfStockPref) setOutOfStockPref(saved.outOfStockPref);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [activeZones]);

  const hasSavedInfo = hasAnySavedCustomerData({
    customerName,
    customerPhone,
    streetName,
    buildingNumber,
    floorNumber,
    apartmentNumber,
    landmark,
    locationUrl,
    notes,
  });

  const handleClearSavedProfile = () => {
    clearSavedCustomerProfile();
    setCustomerName('');
    setCustomerPhone('');
    setStreetName('');
    setBuildingNumber('');
    setFloorNumber('');
    setApartmentNumber('');
    setLandmark('');
    setLocationUrl('');
    setNotes('');
    setOutOfStockPref('contact');
    setProfileClearedNotice(true);
    window.setTimeout(() => setProfileClearedNotice(false), 2500);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  const selectedZone = zones.find((z) => z.id === zoneId) ?? activeZones[0];
  const totalItems = cart.reduce((sum, entry) => sum + entry.quantity, 0);
  const missingCartEntries = cart.filter(
    (entry) => !products.some((p) => p.id === entry.productId)
  );
  const itemsSubtotal = cart.reduce((sum, entry) => {
    const prod = products.find((p) => p.id === entry.productId);
    if (!prod) return sum;
    return sum + (prod.internalPrice + (entry.unitPriceDelta ?? 0)) * entry.quantity;
  }, 0);
  const quickCartItems = cart
    .map((entry) => {
      const prod = products.find((p) => p.id === entry.productId);
      if (!prod) return null;
      const variantParts = [entry.selectedColor, entry.selectedSize].filter(Boolean);
      const label = variantParts.length > 0 ? `${prod.name} (${variantParts.join(' · ')})` : prod.name;
      return { productName: label, quantity: entry.quantity };
    })
    .filter((x): x is { productName: string; quantity: number } => x !== null);

  const composedAddressPreview = [
    streetName.trim(),
    buildingNumber.trim() ? `عمارة/منزل ${buildingNumber.trim()}` : '',
    floorNumber.trim() ? `الدور ${floorNumber.trim()}` : '',
    apartmentNumber.trim() ? `شقة/وحدة ${apartmentNumber.trim()}` : '',
    `(${addressType})`,
  ]
    .filter(Boolean)
    .join(' — ');

  const handleDetectGpsLocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus('متصفحك لا يدعم تحديد الموقع تلقائيًا، يمكنك لصق رابط خرائط جوجل يدويًا.');
      return;
    }
    setIsLocating(true);
    setGeoStatus(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setLocationUrl(`https://maps.google.com/?q=${lat},${lng}`);
        setGeoStatus('تم التقاط إحداثيات موقعك بدقة وإضافتها لتسهيل وصول المندوب.');
        setIsLocating(false);
      },
      () => {
        setGeoStatus('لم يتم السماح بالوصول للموقع، تأكد من كتابة اسم الشارع والعلامة المميزة بدقة.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleCheckCoupon = async () => {
    if (couponChecking) return;
    setCouponChecking(true);
    setCouponFeedback(null);
    try {
      const res = await validateCouponAsync(couponCode, totalItems);
      setCouponFeedback({ ok: res.valid, text: res.message });
    } catch {
      setCouponFeedback({ ok: false, text: 'تعذر فحص الكوبون حاليًا، يمكنك المحاولة مجددًا.' });
    } finally {
      setCouponChecking(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || submittingLockRef.current) return;
    setErrorMsg(null);
    if (streetName.trim().length < 2) {
      setErrorMsg('يرجى كتابة اسم الشارع أو العنوان لتوصيل الطلب بدقة.');
      return;
    }

    submittingLockRef.current = true;
    setIsSubmitting(true);

    try {
      const normalizedPhone = normalizePhoneDigits(customerPhone);
      const res = await submitOrder({
        customerName,
        customerPhone: normalizedPhone,
        zoneId: selectedZone?.id ?? '',
        addressType,
        streetName,
        buildingNumber,
        floorNumber,
        apartmentNumber,
        locationUrl,
        detailedAddress: composedAddressPreview,
        landmark,
        notes: appendOutOfStockPreferenceNote(notes, outOfStockPref),
        couponCode: couponCode.trim() || undefined,
        idempotencyKey,
      });

      if (!res.ok || !res.order) {
        setErrorMsg(res.error ?? 'تعذر إرسال الطلب، يرجى مراجعة البيانات');
        return;
      }

      if (saveAddressForFuture) {
        saveCustomerProfile({
          customerName: customerName.trim(),
          customerPhone: normalizedPhone,
          zoneId: selectedZone?.id ?? '',
          addressType,
          streetName: streetName.trim(),
          buildingNumber: buildingNumber.trim(),
          floorNumber: floorNumber.trim(),
          apartmentNumber: apartmentNumber.trim(),
          landmark: landmark.trim(),
          locationUrl: locationUrl.trim(),
          notes: undefined,
          outOfStockPref,
        });
      } else {
        clearSavedCustomerProfile();
      }

      setNotes('');
      setCompletedOrder(res.order);
      setCompletedTrackingSecret(res.trackingSecret ?? null);
      setIdempotencyKey(rotateCheckoutIdemKey());
    } catch (err) {
      console.error('Unexpected submit error:', err);
      setErrorMsg('تعذر تسجيل الطلب حاليًا، يرجى المحاولة مرة أخرى.');
    } finally {
      submittingLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const resetFormAndClose = () => {
    setCompletedOrder(null);
    setCompletedTrackingSecret(null);
    setErrorMsg(null);
    setCouponFeedback(null);
    setCodeCopied(false);
    setSecretCopied(false);
    onClose();
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 2000);
    } catch {
      // Ignore copy error
    }
  };

  const handleCopySecret = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(formatTrackingSecret(secret));
      setSecretCopied(true);
      window.setTimeout(() => setSecretCopied(false), 2500);
    } catch {
      // Ignore copy error
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="cart-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="سلة الطلبات"
          onClick={resetFormAndClose}
        >
          <motion.div
            key="cart-drawer-panel"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="w-full max-w-xl bg-white dark:bg-[#121a2f] text-slate-900 dark:text-[#eaf0fd] h-full flex flex-col border-r border-slate-200 dark:border-[#29365a] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#29365a] flex items-center justify-between gap-4 no-print">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="w-5 h-5 text-[#1D4ED8] dark:text-blue-400" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {completedOrder ? 'تم استلام طلبك بنجاح' : `سلة الطلب (${totalItems})`}
                  </h2>
                  {!completedOrder && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      تُحفظ سلتك تلقائيًا على هذا الجهاز لسهولة الرجوع إليها
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={resetFormAndClose}
                aria-label="إغلاق السلة"
                className="w-9 h-9 rounded-lg border border-slate-200 dark:border-[#29365a] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {completedOrder ? (
            <div className="space-y-5">
              {/* Clear Confirmation & Inquiry Code Card */}
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-5 space-y-3">
                <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-extrabold text-base sm:text-lg">
                  <CheckCircle2 className="w-6 h-6 shrink-0" />
                  <span>{settings.copy.orderSuccessTitle}</span>
                </div>
                <p className="text-sm text-emerald-950 dark:text-emerald-100 leading-relaxed flex items-start gap-2">
                  <PhoneCall className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-1" />
                  <span>{settings.copy.orderSuccessSubtitle}</span>
                </p>

                {/* Prominent Inquiry Code Box */}
                <div className="rounded-xl bg-white dark:bg-[#16203a] border border-emerald-200 dark:border-[#29365a] p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      كود الطلب للاستفسار والمتابعة:
                    </div>
                    <div className="text-xl font-extrabold text-[#0b347e] dark:text-blue-300 font-mono tabular-nums mt-0.5">
                      {completedOrder.orderNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyCode(completedOrder.orderNumber)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#1c2847] hover:bg-slate-200 dark:hover:bg-[#24335a] text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
                  >
                    {codeCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ الكود</span>
                      </>
                    )}
                  </button>
                </div>

                {completedTrackingSecret && (
                  <div className="rounded-xl bg-amber-50 dark:bg-[#16203a] border border-amber-200 dark:border-amber-800/60 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-amber-950 dark:text-amber-200">
                        كود التتبع السري (للأجهزة الأخرى):
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopySecret(completedTrackingSecret)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1c2847] border border-amber-200 dark:border-[#29365a] text-amber-950 dark:text-slate-100 text-[11px] font-bold cursor-pointer"
                      >
                        {secretCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>تم نسخ الكود السري</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>نسخ الكود السري</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div
                      dir="ltr"
                      className="text-xs sm:text-sm font-extrabold text-amber-950 dark:text-amber-300 font-mono tracking-wider break-all bg-white/80 dark:bg-[#0d1424] rounded-lg px-2.5 py-1.5 border border-amber-200/70 dark:border-[#29365a]"
                    >
                      {formatTrackingSecret(completedTrackingSecret)}
                    </div>
                    <p className="text-[11px] text-amber-900 dark:text-amber-200/90 leading-relaxed">
                      يُحفظ هذا الكود تلقائيًا على هذا الجهاز. احتفظ بنسخة منه إذا رغبت في متابعة طلبك أو تعديله من جهاز أو متصفح آخر.
                    </p>
                  </div>
                )}

                {/* Primary WhatsApp Total Inquiry CTA */}
                <a
                  href={buildOrderTotalInquiryWhatsAppUrl(
                    completedOrder,
                    settings.whatsappNumber,
                    settings.businessHours
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-xl bg-[#168b53] hover:bg-[#137445] text-white text-sm sm:text-base font-extrabold shadow-md transition-colors"
                >
                  <MessageCircle className="w-5 h-5" />
                  <span>{settings.copy.orderWhatsappCtaText}</span>
                </a>
                <p className="text-[11px] text-emerald-900/80 text-center">
                  بالضغط على الزر سيتم فتح واتساب برسالة جاهزة تحتوي على كود طلبك ({completedOrder.orderNumber}) وأصنافك للاستفسار عن التوتال.
                </p>
              </div>

              {/* Printable Summary */}
              <div className="rounded-xl border border-slate-200 dark:border-[#29365a] p-5 space-y-4 bg-white dark:bg-[#16203a]">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#29365a] pb-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">معرض طابا — ملخص طلب</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      كود الطلب: {completedOrder.orderNumber} ·{' '}
                      {new Date(completedOrder.createdAt).toLocaleString('ar-EG')}
                    </div>
                  </div>
                  <BrandLogo
                    src={settings.brandLogoUrl}
                    alt="شعار طابا"
                    className="h-10 w-auto object-contain rounded-lg bg-white p-0.5"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">العميل: </span>
                    <span className="font-semibold text-slate-900 dark:text-white">{completedOrder.customerName}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">الهاتف: </span>
                    <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                      {completedOrder.customerPhone}
                    </span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-500 dark:text-slate-400">المنطقة والعنوان: </span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {completedOrder.zoneName} — {completedOrder.detailedAddress}
                      {completedOrder.landmark && completedOrder.landmark !== 'غير محدد'
                        ? ` (علامة مميزة: ${completedOrder.landmark})`
                        : ''}
                    </span>
                  </div>
                </div>

                <div className="border-t border-slate-100 dark:border-[#29365a] pt-3">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">المنتجات المطلوبة</div>
                  <ul className="space-y-2 text-sm">
                    {completedOrder.items.map((item, idx) => (
                      <li
                        key={getOrderItemKey(item, idx)}
                        className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-[#29365a] pb-2 last:border-none"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="text-slate-800 dark:text-slate-200">{item.productName}</span>
                          {item.selectedSize && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900/60 text-[11px] font-bold text-[#1554b9] dark:text-blue-300">
                              المقاس: {item.selectedSize}
                            </span>
                          )}
                        </div>
                        <span className="font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                          الكمية: {item.quantity}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-t border-slate-100 dark:border-[#29365a] pt-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                  <span>
                    رسوم التوصيل للمنطقة:{' '}
                    <strong className="tabular-nums">{completedOrder.deliveryFee} ج.م</strong>
                  </span>
                  <span>طريقة الدفع: {completedOrder.paymentMethod}</span>
                </div>
                {completedOrder.couponCode && (
                  <div className="text-xs text-[#1D4ED8] dark:text-blue-400 font-medium">
                    الكوبون المسجل للمراجعة: {completedOrder.couponCode}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-[#29365a] text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1a2542] cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة ملخص الطلب</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const num = completedOrder.orderNumber;
                    const ph = completedOrder.customerPhone;
                    const secret = completedTrackingSecret ?? undefined;
                    resetFormAndClose();
                    onOpenTrackingWithOrder(num, ph, secret);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] cursor-pointer"
                >
                  <span>متابعة أو تعديل الطلب بالكود</span>
                </button>
              </div>
            </div>
          ) : cart.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <ShoppingBag className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-base font-bold text-slate-900 dark:text-white">سلة الطلبات فارغة</div>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                تصفح أقسام معرض طابا وأضف احتياجاتك إلى السلة لإرسال طلبك للمراجعة.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Trial Mode Notice or Live Pricing Card */}
              {settings.theme.showPricesOnStore ? (
                <div className="rounded-xl bg-blue-50 dark:bg-[#16203a] border border-blue-200 dark:border-[#29365a] p-3.5 text-xs sm:text-sm text-[#0B3B91] dark:text-blue-200 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span>إجمالي المنتجات ({totalItems} قطعة):</span>
                    <strong className="tabular-nums">{itemsSubtotal} ج.م</strong>
                  </div>
                  {selectedZone && (
                    <div className="flex items-center justify-between">
                      <span>رسوم التوصيل ({selectedZone.name}):</span>
                      <strong className="tabular-nums">{selectedZone.fee} ج.م</strong>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-blue-200 dark:border-[#29365a] pt-1.5 font-extrabold text-sm">
                    <span>الإجمالي التقديري قبل الكوبون:</span>
                    <strong className="tabular-nums">
                      {itemsSubtotal + (selectedZone?.fee ?? 0)} ج.م
                    </strong>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-blue-50 dark:bg-[#16203a] border border-blue-200 dark:border-[#29365a] p-3.5 text-xs sm:text-sm text-[#0B3B91] dark:text-blue-200 font-medium leading-relaxed">
                  {settings.copy.cartNoticeText}
                </div>
              )}

              {/* Cart Items List */}
              {missingCartEntries.length > 0 && (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-950 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="font-semibold">
                    تنبيه: يوجد {missingCartEntries.length} صنف لم يعد متاحًا في الكتالوج الحالي. أزله لتأكيد باقي الطلب بدون أخطاء.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      missingCartEntries.forEach((m) =>
                        removeFromCart(m.productId, m.selectedColor, m.selectedSize)
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold cursor-pointer whitespace-nowrap"
                  >
                    إزالة الأصناف غير المتاحة
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                <span className="font-bold text-slate-800 dark:text-white">
                  الأصناف المختارة ({cart.length} {cart.length === 1 ? 'صنف' : 'أصناف'} · {totalItems} قطعة)
                </span>
                <button
                  type="button"
                  onClick={clearCart}
                  className="inline-flex items-center gap-1 text-[#DC2626] dark:text-rose-400 hover:underline font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>إفراغ السلة</span>
                </button>
              </div>
              <div className="space-y-3">
                {cart.map((entry) => {
                  const prod = products.find((p) => p.id === entry.productId);
                  if (!prod) return null;
                  const entryKey = `${entry.productId}-${entry.selectedColor ?? ''}-${entry.selectedSize ?? ''}`;
                  const unitPrice = prod.internalPrice + (entry.unitPriceDelta ?? 0);
                  return (
                    <div
                      key={entryKey}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] p-3"
                    >
                      <div className="w-16 h-14 rounded-lg overflow-hidden bg-slate-50 dark:bg-[#0d1424] border border-slate-100 dark:border-[#29365a] shrink-0">
                        <ProductVisual
                          visualKind={prod.visualKind}
                          imageUrl={prod.imageUrl}
                          alt={prod.name}
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{prod.name}</div>
                        {(entry.selectedColor || entry.selectedSize) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {entry.selectedSize && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900/60 text-[11px] font-extrabold text-[#1554b9] dark:text-blue-300">
                                المقاس: {entry.selectedSize}
                              </span>
                            )}
                            {entry.selectedColor && (
                              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                اللون: {entry.selectedColor}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                          <span>{prod.availability}</span>
                          {settings.theme.showPricesOnStore && (
                            <span className="font-bold text-[#1554b9] dark:text-blue-300 tabular-nums">
                              · {unitPrice * entry.quantity} ج.م
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            updateCartQty(
                              entry.productId,
                              entry.quantity - 1,
                              entry.selectedColor,
                              entry.selectedSize
                            )
                          }
                          aria-label="إنقاص الكمية"
                          className="w-8 h-8 rounded-lg border border-slate-200 dark:border-[#29365a] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1c2847] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-7 text-center text-sm font-bold tabular-nums">
                          {entry.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateCartQty(
                              entry.productId,
                              entry.quantity + 1,
                              entry.selectedColor,
                              entry.selectedSize
                            )
                          }
                          aria-label="زيادة الكمية"
                          className="w-8 h-8 rounded-lg border border-slate-200 dark:border-[#29365a] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1c2847] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            removeFromCart(entry.productId, entry.selectedColor, entry.selectedSize)
                          }
                          aria-label="حذف المنتج"
                          className="w-8 h-8 rounded-lg text-slate-400 hover:text-[#DC2626] flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Coupon Box */}
              <div className="rounded-xl border border-slate-200 dark:border-[#29365a] p-4 space-y-2.5 bg-slate-50 dark:bg-[#16203a]">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" />
                  <span>هل لديك كوبون خصم؟</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="أدخل كود الكوبون"
                    className="flex-1 rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2 text-sm uppercase focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={couponChecking}
                    onClick={() => void handleCheckCoupon()}
                    className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-[#1D4ED8] hover:bg-slate-800 dark:hover:bg-[#1E40AF] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    {couponChecking ? 'جاري الفحص...' : 'فحص الكوبون'}
                  </button>
                </div>
                {couponFeedback && (
                  <p
                    className={`text-xs font-medium ${
                      couponFeedback.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#DC2626] dark:text-rose-400'
                    }`}
                  >
                    {couponFeedback.text}
                  </p>
                )}
              </div>

              {/* Checkout Form */}
              <form onSubmit={handleSubmit} className="space-y-4 border-t border-slate-200 dark:border-[#29365a] pt-5">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">بيانات العميل والتوصيل</h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      اسم العميل *
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="الاسم"
                      className="w-full rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      رقم الهاتف (واتساب) *
                    </label>
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="010xxxxxxxx"
                      className="w-full rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2.5 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    منطقة التوصيل *
                  </label>
                  <select
                    required
                    value={selectedZone?.id ?? ''}
                    onChange={(e) => setZoneId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  >
                    {activeZones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name} — رسوم التوصيل: {z.fee} ج.م
                      </option>
                    ))}
                  </select>

                  {selectedZone && (
                    <div className="mt-2 rounded-lg bg-slate-50 dark:bg-[#16203a] border border-slate-200 dark:border-[#29365a] p-3 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                      <div>
                        رسوم التوصيل لهذه المنطقة:{' '}
                        <strong className="tabular-nums text-slate-900 dark:text-white">{selectedZone.fee} ج.م</strong>
                      </div>
                      <div>
                        الحد الأدنى للطلب: <strong>{selectedZone.minOrderNote}</strong>
                        {totalItems < selectedZone.minItemsCount && (
                          <span className="text-[#DC2626] dark:text-rose-400 font-bold block mt-1 tabular-nums">
                            يرجى إضافة {selectedZone.minItemsCount - totalItems} قطعة أخرى للوصول للحد الأدنى لهذه المنطقة.
                          </span>
                        )}
                      </div>
                      <div>مواعيد التوصيل: {selectedZone.deliveryHours}</div>
                    </div>
                  )}
                </div>

                {/* Simplified Address Registration (Floor & Apartment optional) */}
                <div className="rounded-xl border border-blue-200 dark:border-[#29365a] bg-blue-50/40 dark:bg-[#16203a] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-extrabold text-[#0b347e] dark:text-blue-300 flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-[#d9273e]" />
                      <span>عنوان التوصيل (بيانات سريعة وبسيطة)</span>
                    </div>
                  </div>

                  {/* Place Type Selector */}
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'شقة' as const, label: 'شقة سكنية', icon: Building2 },
                      { id: 'منزل عائلة' as const, label: 'منزل عائلة', icon: Home },
                      { id: 'محل / شركة' as const, label: 'محل / شركة', icon: Store },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      const active = addressType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setAddressType(opt.id)}
                          className={`py-2 px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                              : 'bg-white dark:bg-[#0d1424] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#29365a] hover:bg-slate-50 dark:hover:bg-[#1c2847]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        العنوان / اسم الشارع *
                      </label>
                      <input
                        type="text"
                        required
                        value={streetName}
                        onChange={(e) => setStreetName(e.target.value)}
                        placeholder="مثال: شارع الجمهورية أو تقسيم السلام"
                        className="w-full rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        رقم العقار / المنزل (اختياري)
                      </label>
                      <input
                        type="text"
                        value={buildingNumber}
                        onChange={(e) => setBuildingNumber(e.target.value)}
                        placeholder="مثال: 14 (اختياري)"
                        className="w-full rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        الدور (اختياري)
                      </label>
                      <input
                        type="text"
                        value={floorNumber}
                        onChange={(e) => setFloorNumber(e.target.value)}
                        placeholder="مثال: الثالث (اختياري)"
                        className="w-full rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {addressType === 'محل / شركة' ? 'اسم المحل / المكتب (اختياري)' : 'رقم الشقة (اختياري)'}
                      </label>
                      <input
                        type="text"
                        value={apartmentNumber}
                        onChange={(e) => setApartmentNumber(e.target.value)}
                        placeholder={addressType === 'محل / شركة' ? 'اختياري' : 'مثال: شقة 6 (اختياري)'}
                        className="w-full rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        علامة مميزة (اختياري)
                      </label>
                      <input
                        type="text"
                        value={landmark}
                        onChange={(e) => setLandmark(e.target.value)}
                        placeholder="بجوار مسجد / صيدلية (اختياري)"
                        className="w-full rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* GPS Location Pin / Maps Link */}
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      موقع الخريطة / GPS للمندوب (اختياري)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="url"
                        value={locationUrl}
                        onChange={(e) => setLocationUrl(e.target.value)}
                        placeholder="https://maps.google.com/?q=..."
                        dir="ltr"
                        className="flex-1 min-w-[180px] rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleDetectGpsLocation}
                        disabled={isLocating}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-[#1D4ED8] hover:bg-slate-800 dark:hover:bg-[#1E40AF] text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        <span>{isLocating ? 'جاري التحديد...' : 'تحديد موقعي الآن'}</span>
                      </button>
                    </div>
                    {geoStatus && (
                      <p className="text-[11px] font-medium text-[#0b347e] dark:text-blue-300">{geoStatus}</p>
                    )}
                  </div>

                  {/* Live Address Confirmation Preview */}
                  {streetName.trim() && (
                    <div className="rounded-lg bg-white dark:bg-[#0d1424] border border-blue-200 dark:border-[#29365a] p-2.5 text-xs text-slate-800 dark:text-slate-200 flex items-start gap-2">
                      <Navigation className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold text-[#0b347e] dark:text-blue-300">معاينة العنوان المسجل للمندوب:</div>
                        <div className="mt-0.5">
                          {selectedZone?.name} — {composedAddressPreview}
                          {landmark.trim() ? ` · علامة مميزة: ${landmark.trim()}` : ''}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveAddressForFuture}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setSaveAddressForFuture(next);
                          if (!next) {
                            clearSavedCustomerProfile();
                          }
                        }}
                      />
                      <span>حفظ السلة وبياناتي تلقائيًا على هذا الجهاز لطلباتي القادمة</span>
                    </label>
                    {hasSavedInfo && (
                      <button
                        type="button"
                        onClick={handleClearSavedProfile}
                        className="text-[11px] font-semibold text-[#DC2626] dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        مسح بياناتي المحفوظة
                      </button>
                    )}
                  </div>
                  {profileClearedNotice && (
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      تم مسح بياناتك المحفوظة من هذا الجهاز.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    ملاحظات إضافية للتوصيل
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="مثال: الاتصال قبل الوصول بنصف ساعة / وقت التسليم المفضل"
                    className="w-full rounded-lg border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-white px-3 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                {/* Out-of-stock handling preference */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    لو صنف خلصان أثناء التجهيز:
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {OUT_OF_STOCK_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setOutOfStockPref(opt.id)}
                        className={`px-2 py-2 rounded-lg border text-[11px] sm:text-xs font-bold leading-snug transition-colors cursor-pointer ${
                          outOfStockPref === opt.id
                            ? 'border-[#1554b9] bg-blue-50 text-[#0b347e] dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-500'
                            : 'border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] text-slate-600 dark:text-slate-300 hover:border-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 dark:border-[#29365a] pt-3">
                  <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between">
                    <span>طريقة الدفع:</span>
                    <strong className="text-slate-900 dark:text-white">الدفع عند الاستلام</strong>
                  </div>
                  <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900/60 px-3 py-2 text-[11px] sm:text-xs font-semibold text-emerald-900 dark:text-emerald-200 leading-relaxed flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#168b53] dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>
                      تُرسَل الفاتورة النهائية للتأكيد قبل خروج المندوب — لا يُلزمك الطلب إلا بعد موافقتك.
                    </span>
                  </div>
                </div>

                {errorMsg && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3 text-xs font-medium text-[#DC2626] dark:text-rose-300">
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="submit"
                    disabled={isSubmitting || !settings.isAcceptingOrders}
                    className="w-full py-3 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isSubmitting
                      ? 'جاري تسجيل الطلب...'
                      : 'تأكيد وإرسال الطلب للمعرض'}
                  </button>

                  {hoursStatus.isOutsideHours && (
                    <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 px-3 py-2 text-[11px] font-semibold text-amber-900 dark:text-amber-200 leading-relaxed">
                      تنبيه: المعرض خارج ساعات العمل الرسمية حاليًا ({hoursStatus.formattedRange})، وسيتم تضمين هذا التنبيه تلقائيًا في رسالة الطلب السريع عبر واتساب.
                    </div>
                  )}

                  <a
                    href={buildQuickWhatsAppCartOrderUrl(
                      quickCartItems,
                      selectedZone?.name,
                      settings.whatsappNumber,
                      settings.businessHours
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#168b53] hover:bg-[#137445] text-white text-xs sm:text-sm font-bold transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>الطلب السريع عبر واتساب ({settings.whatsappNumber})</span>
                  </a>
                </div>
              </form>
            </div>
          )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
