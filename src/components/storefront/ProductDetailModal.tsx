import React, { useEffect, useState } from 'react';
import {
  ArrowUpLeft,
  BellRing,
  Check,
  Maximize2,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTaba } from '../../context/TabaContext';
import { Product } from '../../types/taba';
import { buildQuickWhatsAppProductOrderUrl } from '../../utils/whatsapp';
import {
  getSizeSelectorLabel,
  requiresExplicitSizeSelection,
} from '../../utils/productVariants';
import { ProductVisual } from '../ProductVisual';

interface ProductDetailModalProps {
  product: Product | null;
  onClose: () => void;
  onOpenCart: () => void;
  onOpenFullPage?: (product: Product) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onOpenCart,
  onOpenFullPage,
}) => {
  const {
    categories,
    addToCart,
    submitStockAlert,
    settings,
  } = useTaba();

  const [selectedColorIdx, setSelectedColorIdx] = useState(0);
  const [selectedSizeIdx, setSelectedSizeIdx] = useState<number | null>(null);
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [addedToBag, setAddedToBag] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);

  const [alertName, setAlertName] = useState('');
  const [alertPhone, setAlertPhone] = useState('');
  const [alertSaving, setAlertSaving] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    setSelectedColorIdx(0);
    setSelectedSizeIdx(
      product && !requiresExplicitSizeSelection(product) && (product.sizeOptions?.length ?? 0) > 0
        ? 0
        : null
    );
    setSizeError(null);
    setQty(1);
    setAddedToBag(false);
    setZoomOpen(false);
    setAlertFeedback(null);
  }, [product?.id, product?.requireSizeSelection, product?.sizeOptions?.length]);

  useEffect(() => {
    if (!product) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomOpen) setZoomOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [product, zoomOpen, onClose]);

  const categoryName = product
    ? categories.find((c) => c.id === product.categoryId)?.name ?? 'قسم عام'
    : 'قسم عام';
  const isUnavailable = product ? product.availability === 'غير متوفر' : false;
  const colorOptions = product?.colorOptions ?? [];
  const sizeOptions = product?.sizeOptions ?? [];
  const mustChooseSize = product ? requiresExplicitSizeSelection(product) : false;
  const selectedColor = colorOptions[selectedColorIdx];
  const selectedSize = selectedSizeIdx !== null ? sizeOptions[selectedSizeIdx] : undefined;
  const unitPriceDelta = selectedSize?.priceDelta ?? 0;
  const effectiveUnitPrice = (product?.internalPrice ?? 0) + unitPriceDelta;
  const effectiveTotalPrice = effectiveUnitPrice * qty;

  const activeOffer = product
    ? product.isOffer &&
      (!product.offerExpiresAt || new Date(product.offerExpiresAt).getTime() > Date.now())
    : false;

  const badgeLabel = product
    ? activeOffer
      ? 'عرض خاص'
      : product.requestCount >= 10 || product.isFeaturedPick
      ? 'الأكثر مبيعًا'
      : product.isNew
      ? 'جديد'
      : null
    : null;

  const variantNote = product
    ? [
        selectedColor ? `اللون: ${selectedColor.name}` : '',
        selectedSize
          ? `المقاس/الحجم: ${selectedSize.label}`
          : product.unitOrSize
          ? `الحجم/النوع: ${product.unitOrSize}`
          : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const handleAddKeepBrowsing = () => {
    if (!product || isUnavailable || !settings.isAcceptingOrders) return;
    if (mustChooseSize && !selectedSize) {
      setSizeError('يرجى اختيار المقاس قبل الإضافة للسلة.');
      return;
    }
    setSizeError(null);
    addToCart(product.id, qty, {
      selectedColor: selectedColor?.name,
      selectedSize: selectedSize?.label,
      unitPriceDelta,
    });
    setAddedToBag(true);
    window.setTimeout(() => setAddedToBag(false), 2000);
  };

  const handleStockAlertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product || alertSaving) return;
    setAlertSaving(true);
    setAlertFeedback(null);
    try {
      const res = await submitStockAlert({
        productId: product.id,
        productName: product.name,
        customerName: alertName,
        customerPhone: alertPhone,
      });
      if (res.ok) {
        setAlertFeedback({
          ok: true,
          msg: 'تم تسجيل رقمك بنجاح! سنتواصل معك فور توفر المنتج في المعرض.',
        });
        setAlertName('');
        setAlertPhone('');
      } else {
        setAlertFeedback({ ok: false, msg: res.error ?? 'تعذر التسجيل حاليًا' });
      }
    } finally {
      setAlertSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {product && (
        <motion.div
          key="product-detail-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`معاينة ${product.name}`}
          onClick={onClose}
        >
          <motion.div
            key={`product-detail-card-${product.id}`}
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-lg bg-white dark:bg-[#10131a] text-slate-900 dark:text-[#eaf0fd] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#262c3d] overflow-hidden max-h-[94vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Scrollable Quick Sheet Body */}
            <div className="overflow-y-auto flex-1">
              {/* Top Uncropped Image Showcase with Floating Close & Badge */}
              <div
                onClick={() => product.imageUrl && setZoomOpen(true)}
                className={`relative h-[240px] sm:h-[280px] bg-slate-100/80 dark:bg-[#171b24] flex items-center justify-center p-4 ${
                  product.imageUrl ? 'cursor-zoom-in group' : ''
                }`}
              >
                <ProductVisual
                  visualKind={product.visualKind}
                  imageUrl={product.imageUrl}
                  alt={product.imageAlt || product.name}
                  fit="contain"
                />

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose();
                  }}
                  aria-label="إغلاق"
                  className="absolute top-3.5 left-3.5 w-10 h-10 rounded-full bg-white text-slate-900 shadow-md flex items-center justify-center hover:scale-105 transition-transform cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>

                {badgeLabel && (
                  <span
                    className={`absolute top-3.5 right-3.5 px-3.5 py-1 rounded-full text-xs font-extrabold text-white shadow-sm ${
                      activeOffer
                        ? 'bg-[#d9273e]'
                        : 'bg-gradient-to-l from-[#0b347e] to-[#1554b9]'
                    }`}
                  >
                    {badgeLabel}
                  </span>
                )}

                {product.imageUrl && (
                  <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/70 text-white text-[11px] font-semibold opacity-85 group-hover:opacity-100">
                    <Maximize2 className="w-3 h-3" />
                    <span>تكبير</span>
                  </span>
                )}
              </div>

              {/* Product Content Block */}
              <div className="p-5 sm:p-6 space-y-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-[#1554b9] dark:text-blue-300">
                      {categoryName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-bold ${
                        product.availability === 'متوفر'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : product.availability === 'كمية محدودة'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-[#d9273e]'
                      }`}
                    >
                      {product.availability}
                    </span>
                  </div>

                  <h2 className="mt-1.5 text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white leading-snug">
                    {product.name}
                  </h2>

                  {product.unitOrSize && (
                    <div className="mt-2">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900/60 text-xs font-extrabold text-[#1554b9] dark:text-blue-300">
                        {getSizeSelectorLabel(product)}: {product.unitOrSize}
                      </span>
                    </div>
                  )}

                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {product.shortDescription}
                  </p>
                </div>

                {/* Color Swatches */}
                {colorOptions.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs sm:text-sm">
                      <span className="text-slate-500 dark:text-slate-400">الألوان: </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {selectedColor?.name}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {colorOptions.map((col, idx) => {
                        const active = selectedColorIdx === idx;
                        return (
                          <button
                            key={`${col.name}-${idx}`}
                            type="button"
                            onClick={() => setSelectedColorIdx(idx)}
                            aria-label={`اختيار اللون ${col.name}`}
                            className={`w-9 h-9 rounded-full border-2 flex items-center justify-center transition-all cursor-pointer ${
                              active
                                ? 'border-[#1554b9] ring-2 ring-[#1554b9]/30 scale-105'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                            style={{ backgroundColor: col.hex }}
                          >
                            {active && (
                              <Check
                                className="w-4 h-4"
                                style={{
                                  color:
                                    col.hex.toLowerCase() === '#ffffff' ||
                                    col.hex.toLowerCase() === '#fff' ||
                                    col.hex.toLowerCase().startsWith('#f')
                                      ? '#0f172a'
                                      : '#ffffff',
                                }}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sizes / Volumes */}
                {sizeOptions.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300">
                      <span>
                        {mustChooseSize
                          ? `اختر ${getSizeSelectorLabel(product)} *`
                          : `${getSizeSelectorLabel(product)} المتاحة`}
                      </span>
                      {selectedSize ? (
                        <span className="text-xs font-extrabold text-[#1554b9] dark:text-blue-300">
                          المختار: {selectedSize.label}
                        </span>
                      ) : mustChooseSize ? (
                        <span className="text-[11px] font-bold text-[#d9273e]">
                          إلزامي قبل الإضافة
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {sizeOptions.map((sz, idx) => {
                        const active = selectedSizeIdx === idx;
                        const hasDelta = Boolean(sz.priceDelta && sz.priceDelta !== 0);
                        return (
                          <button
                            key={`${sz.label}-${idx}`}
                            type="button"
                            onClick={() => {
                              setSelectedSizeIdx(idx);
                              setSizeError(null);
                            }}
                            aria-pressed={active}
                            className={`min-w-[64px] px-3.5 py-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                              active
                                ? 'bg-[#1554b9] border-[#1554b9] text-white shadow-xs'
                                : 'bg-slate-50 dark:bg-[#191f2c] border-slate-200 dark:border-[#2a3245] text-slate-800 dark:text-slate-200 hover:border-[#1554b9]'
                            }`}
                          >
                            <span className="text-xs font-extrabold">{sz.label}</span>
                            {hasDelta && settings.theme.showPricesOnStore && (
                              <span
                                className={`text-[10px] tabular-nums ${
                                  active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {sz.priceDelta! > 0 ? `+${sz.priceDelta}` : sz.priceDelta}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {sizeError && (
                      <div
                        role="alert"
                        className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-3 py-2 text-xs font-bold text-[#d9273e] dark:text-rose-300"
                      >
                        {sizeError}
                      </div>
                    )}
                  </div>
                )}

                {/* Unified Total + Quantity Bar & Dual Pill CTAs */}
                {!isUnavailable ? (
                  <div className="space-y-3 pt-1">
                    <div className="rounded-2xl border border-slate-200 dark:border-[#2a3245] bg-slate-50/80 dark:bg-[#161b26] px-4 py-3 flex items-center justify-between gap-3">
                      <div>
                        {settings.theme.showPricesOnStore ? (
                          <div className="text-base sm:text-lg font-extrabold text-[#0b347e] dark:text-blue-300 tabular-nums">
                            الإجمالي: {effectiveTotalPrice} ج.م
                          </div>
                        ) : (
                          <div>
                            <div className="text-sm sm:text-base font-extrabold text-[#0b347e] dark:text-blue-300 tabular-nums">
                              الكمية: {qty} قطعة
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              يؤكد السعر عند مراجعة الطلب
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="inline-flex items-center rounded-full border border-slate-200 dark:border-[#2a3245] bg-white dark:bg-[#10131a] px-1 py-0.5">
                        <button
                          type="button"
                          onClick={() => setQty((q) => q + 1)}
                          aria-label="زيادة الكمية"
                          className="w-8 h-8 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1f2638] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-sm font-extrabold tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQty((q) => Math.max(1, q - 1))}
                          aria-label="تقليل الكمية"
                          className="w-8 h-8 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1f2638] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddKeepBrowsing}
                      disabled={!settings.isAcceptingOrders}
                      className={`w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-full text-sm font-extrabold transition-all active:scale-[0.99] cursor-pointer disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed shadow-md ${
                        addedToBag
                          ? 'bg-[#17803d] text-white'
                          : 'bg-gradient-to-l from-[#0b347e] to-[#1554b9] hover:opacity-95 text-white'
                      }`}
                    >
                      {addedToBag ? <Check className="w-4 h-4" /> : <ShoppingBag className="w-4 h-4" />}
                      <span>{addedToBag ? 'تمت الإضافة للسلة ✓' : 'أضف للسلة'}</span>
                    </button>

                    {addedToBag && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenCart();
                        }}
                        className="w-full py-2 rounded-full border border-[#1554b9] text-[#1554b9] dark:text-blue-300 text-xs font-extrabold cursor-pointer"
                      >
                        عرض السلة وإتمام الطلب
                      </button>
                    )}

                    <a
                      href={buildQuickWhatsAppProductOrderUrl(
                        product.name,
                        qty,
                        categoryName,
                        settings.whatsappNumber,
                        settings.businessHours,
                        variantNote || undefined
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-full bg-[#168b53] hover:bg-[#137445] text-white text-sm font-extrabold transition-colors shadow-sm"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>اطلب واتساب</span>
                    </a>
                  </div>
                ) : (
                  <form
                    onSubmit={handleStockAlertSubmit}
                    className="rounded-2xl border border-amber-200 bg-amber-50/90 dark:bg-amber-950/30 dark:border-amber-800/60 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 font-bold text-xs sm:text-sm">
                      <BellRing className="w-4 h-4 shrink-0" />
                      <span>المنتج غير متوفر — نبّهني فور عودته</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={alertName}
                        onChange={(e) => setAlertName(e.target.value)}
                        placeholder="الاسم"
                        className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      />
                      <input
                        type="tel"
                        required
                        value={alertPhone}
                        onChange={(e) => setAlertPhone(e.target.value)}
                        placeholder="رقم الهاتف"
                        className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums"
                      />
                    </div>
                    {alertFeedback && (
                      <div
                        className={`text-xs font-bold ${
                          alertFeedback.ok ? 'text-emerald-700' : 'text-[#DC2626]'
                        }`}
                      >
                        {alertFeedback.msg}
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={alertSaving}
                      className="w-full py-2 rounded-full bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold cursor-pointer"
                    >
                      {alertSaving ? 'جاري التسجيل...' : 'تسجيل تنبيه التوفر'}
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Bottom Full Product Page CTA Link (Matches "شاهد صفحة المنتج الكاملة ↗") */}
            {onOpenFullPage && (
              <button
                type="button"
                onClick={() => {
                  const target = product;
                  onClose();
                  onOpenFullPage(target);
                }}
                className="w-full px-5 py-3.5 border-t border-slate-200 dark:border-[#262c3d] bg-slate-50/70 dark:bg-[#141822] hover:bg-slate-100 dark:hover:bg-[#1a202e] text-xs sm:text-sm font-bold text-slate-800 dark:text-white flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <span>شاهد صفحة المنتج الكاملة</span>
                <ArrowUpLeft className="w-4 h-4 text-[#1554b9] dark:text-blue-300" />
              </button>
            )}
          </motion.div>

          {/* Image Lightbox Zoom */}
          {zoomOpen && product.imageUrl && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                setZoomOpen(false);
              }}
              className="fixed inset-0 z-[60] bg-slate-950/90 flex items-center justify-center p-4 cursor-zoom-out"
            >
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                aria-label="إغلاق التكبير"
                className="absolute top-4 left-4 w-10 h-10 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              <img
                src={product.imageUrl}
                alt={product.imageAlt || product.name}
                className="max-w-full max-h-[90vh] object-contain rounded-xl bg-white p-2"
                referrerPolicy="no-referrer"
              />
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
