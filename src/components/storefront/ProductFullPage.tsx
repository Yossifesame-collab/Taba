import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  Check,
  Heart,
  Layers,
  Maximize2,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Truck,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useTaba } from '../../context/TabaContext';
import { Product } from '../../types/taba';
import {
  buildQuickWhatsAppProductOrderUrl,
  getStoreBusinessHoursStatus,
} from '../../utils/whatsapp';
import { ProductVisual } from '../ProductVisual';
import { normalizePhoneDigits } from '../../utils/phone';
import {
  getSizeSelectorLabel,
  isProductPublishedToStorefront,
  requiresExplicitSizeSelection,
} from '../../utils/productVariants';

interface ProductFullPageProps {
  product: Product;
  onBack: () => void;
  onOpenCart: () => void;
  onSelectProduct: (product: Product) => void;
}

export const ProductFullPage: React.FC<ProductFullPageProps> = ({
  product,
  onBack,
  onOpenCart,
  onSelectProduct,
}) => {
  const {
    products,
    categories,
    favorites,
    cart,
    toggleFavorite,
    addToCart,
    reviews,
    submitProductReview,
    submitStockAlert,
    settings,
  } = useTaba();

  const colorOptions = product.colorOptions ?? [];
  const sizeOptions = product.sizeOptions ?? [];
  const allImages = useMemo(() => {
    const list: string[] = [];
    if (product.imageUrl) list.push(product.imageUrl);
    if (product.galleryImages) {
      for (const img of product.galleryImages) {
        if (img && !list.includes(img)) list.push(img);
      }
    }
    return list;
  }, [product.imageUrl, product.galleryImages]);

  const mustChooseSize = requiresExplicitSizeSelection(product);
  const sizeKindLabel = getSizeSelectorLabel(product);
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [selectedColorIdx, setSelectedColorIdx] = useState(0);
  const [selectedSizeIdx, setSelectedSizeIdx] = useState<number | null>(() =>
    !requiresExplicitSizeSelection(product) && (product.sizeOptions?.length ?? 0) > 0 ? 0 : null
  );
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [copied, setCopied] = useState(false);
  const [addedToBag, setAddedToBag] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);

  const [reviewerName, setReviewerName] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [alertName, setAlertName] = useState('');
  const [alertPhone, setAlertPhone] = useState('');
  const [alertSaving, setAlertSaving] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    setSelectedImageIdx(0);
    setSelectedColorIdx(0);
    setSelectedSizeIdx(
      !requiresExplicitSizeSelection(product) && (product.sizeOptions?.length ?? 0) > 0 ? 0 : null
    );
    setSizeError(null);
    setQty(1);
    setCopied(false);
    setAddedToBag(false);
    setZoomOpen(false);
    setReviewSubmitted(false);
    setAlertFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [product.id, product.requireSizeSelection, product.sizeOptions?.length]);

  useEffect(() => {
    const prevTitle = document.title;
    const setMeta = (selector: string, content: string) => {
      const el = document.querySelector(selector);
      const prev = el?.getAttribute('content') ?? null;
      if (el) el.setAttribute('content', content);
      return { el, prev };
    };
    const nextTitle = product.seoTitle || `${product.name} | معرض طابا`;
    const nextDesc =
      product.seoDescription ||
      product.shortDescription ||
      `اطلب ${product.name} من معرض طابا مع مراجعة السعر والتوفر قبل التوصيل.`;
    document.title = nextTitle;
    const saved = [
      setMeta('meta[name="description"]', nextDesc),
      setMeta('meta[property="og:title"]', nextTitle),
      setMeta('meta[property="og:description"]', nextDesc),
    ];
    return () => {
      document.title = prevTitle;
      for (const entry of saved) {
        if (entry.el && entry.prev !== null) {
          entry.el.setAttribute('content', entry.prev);
        }
      }
    };
  }, [product.id, product.name, product.seoTitle, product.seoDescription, product.shortDescription]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomOpen) setZoomOpen(false);
        else onBack();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [zoomOpen, onBack]);

  const similarProducts = useMemo(() => {
    return products
      .filter(
        (p) =>
          p.id !== product.id &&
          isProductPublishedToStorefront(p) &&
          (p.categoryId === product.categoryId || p.visualKind === product.visualKind)
      )
      .sort((a, b) => {
        const aSameCat = a.categoryId === product.categoryId ? 1 : 0;
        const bSameCat = b.categoryId === product.categoryId ? 1 : 0;
        if (aSameCat !== bSameCat) return bSameCat - aSameCat;
        const aAvail = a.availability !== 'غير متوفر' ? 1 : 0;
        const bAvail = b.availability !== 'غير متوفر' ? 1 : 0;
        if (aAvail !== bAvail) return bAvail - aAvail;
        return b.requestCount - a.requestCount;
      })
      .slice(0, 4);
  }, [product, products]);

  const categoryName = categories.find((c) => c.id === product.categoryId)?.name ?? 'قسم عام';
  const isFav = favorites.includes(product.id);
  const isUnavailable = product.availability === 'غير متوفر';
  const totalCartItems = cart.reduce((sum, entry) => sum + entry.quantity, 0);

  const activeOffer =
    product.isOffer &&
    (!product.offerExpiresAt || new Date(product.offerExpiresAt).getTime() > Date.now());

  const badgeLabel = activeOffer
    ? 'عرض خاص'
    : product.requestCount >= 10 || product.isFeaturedPick
    ? 'الأكثر مبيعًا'
    : product.isNew
    ? 'جديد'
    : null;

  const selectedColor = colorOptions[selectedColorIdx];
  const selectedSize = selectedSizeIdx !== null ? sizeOptions[selectedSizeIdx] : undefined;
  const unitPriceDelta = selectedSize?.priceDelta ?? 0;
  const effectiveUnitPrice = product.internalPrice + unitPriceDelta;
  const effectiveTotalPrice = effectiveUnitPrice * qty;

  const variantNote = [
    selectedColor ? `اللون: ${selectedColor.name}` : '',
    selectedSize ? `المقاس/الحجم: ${selectedSize.label}` : product.unitOrSize ? `الحجم/النوع: ${product.unitOrSize}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const approvedReviews = reviews.filter(
    (r) => r.productId === product.id && r.status === 'approved'
  );
  const avgRating =
    approvedReviews.length > 0
      ? (approvedReviews.reduce((s, r) => s + r.rating, 0) / approvedReviews.length).toFixed(1)
      : null;

  const hoursStatus = getStoreBusinessHoursStatus(settings.businessHours);
  const activeImageUrl = allImages[selectedImageIdx] ?? product.imageUrl;

  const handleAddToCart = () => {
    if (isUnavailable || !settings.isAcceptingOrders) return;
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
    window.setTimeout(() => setAddedToBag(false), 2400);
  };

  const handleOrderNow = () => {
    if (isUnavailable || !settings.isAcceptingOrders) return;
    if (mustChooseSize && !selectedSize) {
      setSizeError('يرجى اختيار المقاس قبل إتمام الطلب.');
      return;
    }
    setSizeError(null);
    addToCart(product.id, qty, {
      selectedColor: selectedColor?.name,
      selectedSize: selectedSize?.label,
      unitPriceDelta,
    });
    onOpenCart();
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}#product-${product.id}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${product.name} | معرض طابا`,
          text: product.shortDescription,
          url: shareUrl,
        });
      } else {
        await navigator.clipboard.writeText(`${product.name} — معرض طابا\n${shareUrl}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // Ignore share cancellation
    }
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setReviewError(null);
    const cleanName = reviewerName.trim();
    const cleanComment = comment.trim();
    if (cleanName.length < 2 || cleanName.length > 100) {
      setReviewError('يرجى كتابة اسمك بشكل صحيح (من 2 إلى 100 حرف).');
      return;
    }
    if (cleanComment.length < 2 || cleanComment.length > 600) {
      setReviewError('يجب أن يكون التقييم بين حرفين و600 حرف.');
      return;
    }
    submitProductReview({
      productId: product.id,
      customerName: cleanName,
      rating,
      comment: cleanComment,
    });
    setReviewerName('');
    setComment('');
    setRating(5);
    setReviewSubmitted(true);
  };

  const handleStockAlertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (alertSaving) return;
    setAlertSaving(true);
    setAlertFeedback(null);
    try {
      const res = await submitStockAlert({
        productId: product.id,
        productName: product.name,
        customerName: alertName,
        customerPhone: normalizePhoneDigits(alertPhone),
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
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="mx-auto max-w-[1200px] px-3 sm:px-5 py-4 sm:py-6 space-y-8"
    >
      {/* Top Breadcrumb & Quick Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] px-4 py-3 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#1c2847] hover:bg-slate-200 dark:hover:bg-[#24345c] text-xs sm:text-sm font-bold text-[#0b347e] dark:text-white cursor-pointer shrink-0 transition-colors"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للمتجر</span>
          </button>
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
            <span>{categoryName}</span>
            <span aria-hidden="true">/</span>
            <span className="font-bold text-slate-900 dark:text-white truncate">{product.name}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => toggleFavorite(product.id)}
            aria-label={isFav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-[#29365a] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#d9273e] cursor-pointer"
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-[#d9273e] text-[#d9273e]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleShare}
            aria-label="مشاركة المنتج"
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-[#29365a] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#1554b9] cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-[#168b53]" /> : <Share2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0b347e] hover:bg-[#082964] text-white text-xs font-bold cursor-pointer transition-colors"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>السلة</span>
            <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[11px] tabular-nums">
              {totalCartItems}
            </span>
          </button>
        </div>
      </div>

      {/* Main Above-The-Fold Product Showcase + Contiguous Purchase Module */}
      <div className="rounded-3xl border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#121a2f] p-4 sm:p-6 lg:p-8 shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-9 items-start">
          {/* Right (in RTL): Sticky Full Uncropped Image Gallery */}
          <div className="lg:col-span-6 lg:sticky lg:top-20 space-y-3">
            <div
              onClick={() => activeImageUrl && setZoomOpen(true)}
              className={`relative aspect-[4/3] sm:aspect-square rounded-2xl border border-slate-200 dark:border-[#29365a] bg-slate-50/70 dark:bg-[#16203a] overflow-hidden p-4 flex items-center justify-center ${
                activeImageUrl ? 'cursor-zoom-in group' : ''
              }`}
            >
              <ProductVisual
                visualKind={product.visualKind}
                imageUrl={activeImageUrl}
                alt={product.imageAlt || product.name}
                fit="contain"
              />

              {/* Floating close/back button on mobile view */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onBack();
                }}
                aria-label="الرجوع للمتجر"
                className="lg:hidden absolute top-3 left-3 w-10 h-10 rounded-full bg-white/95 text-slate-900 shadow-md border border-slate-200 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Floating right pill badge ("الأكثر مبيعًا" / "عرض خاص" / "جديد") */}
              {badgeLabel && (
                <span
                  className={`absolute top-3 right-3 px-3.5 py-1 rounded-full text-xs font-extrabold text-white shadow-sm ${
                    activeOffer
                      ? 'bg-[#d9273e]'
                      : 'bg-gradient-to-l from-[#0b347e] to-[#1554b9]'
                  }`}
                >
                  {badgeLabel}
                </span>
              )}

              {activeImageUrl && (
                <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/75 text-white text-[11px] font-semibold opacity-90 group-hover:opacity-100 transition-opacity">
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>اضغط لتكبير الصورة</span>
                </span>
              )}
            </div>

            {allImages.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {allImages.map((imgUrl, idx) => (
                  <button
                    key={`thumb-${idx}`}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    className={`w-16 h-16 sm:w-20 sm:h-20 rounded-xl border-2 bg-white dark:bg-[#16203a] overflow-hidden p-1 shrink-0 cursor-pointer transition-all ${
                      selectedImageIdx === idx
                        ? 'border-[#1554b9] ring-2 ring-[#1554b9]/20'
                        : 'border-slate-200 dark:border-[#29365a] opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={imgUrl}
                      alt={`${product.imageAlt || product.name} صورة ${idx + 1}`}
                      className="w-full h-full object-contain"
                      referrerPolicy="no-referrer"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Left (in RTL): Contiguous Purchase Module (Screenshot-inspired layout) */}
          <div className="lg:col-span-6 space-y-5">
            {/* Metadata & Product Title */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-bold text-[#1554b9] dark:text-blue-300">{categoryName}</span>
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
                {avgRating && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-bold text-amber-600 tabular-nums">
                      <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                      <span>{avgRating}</span>
                    </span>
                  </>
                )}
                {product.subCategory && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-600 dark:text-slate-300">
                      {product.subCategory}
                    </span>
                  </>
                )}
                {product.brand && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      {product.brand}
                    </span>
                  </>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-snug">
                {product.name}
              </h1>

              {product.unitOrSize && (
                <div className="pt-0.5">
                  <span className="inline-flex items-center px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900/60 text-xs sm:text-sm font-extrabold text-[#1554b9] dark:text-blue-300">
                    {sizeKindLabel}: {product.unitOrSize}
                  </span>
                </div>
              )}

              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                {product.shortDescription}
              </p>
            </div>

            {/* Interactive Color Selector (when defined) */}
            {colorOptions.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center gap-1.5 text-sm">
                  <span className="font-semibold text-slate-500 dark:text-slate-400">الألوان:</span>
                  <span className="font-extrabold text-slate-900 dark:text-white">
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
                        title={col.name}
                        aria-label={`اختيار اللون ${col.name}`}
                        className={`w-10 h-10 rounded-full border-2 flex items-center justify-center transition-all cursor-pointer ${
                          active
                            ? 'border-[#1554b9] ring-2 ring-[#1554b9]/30 scale-105'
                            : 'border-slate-300 dark:border-slate-600 hover:scale-105'
                        }`}
                        style={{ backgroundColor: col.hex }}
                      >
                        {active && (
                          <Check
                            className="w-4 h-4 drop-shadow-xs"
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

            {/* Interactive Sizes / Volumes Selector (with optional +priceDelta) */}
            {sizeOptions.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                  <span>
                    {mustChooseSize ? `اختر ${sizeKindLabel} *` : `${sizeKindLabel} المتاحة`}
                  </span>
                  {selectedSize ? (
                    <span className="text-xs font-extrabold text-[#1554b9] dark:text-blue-300">
                      المختار: {selectedSize.label}
                    </span>
                  ) : mustChooseSize ? (
                    <span className="text-xs font-bold text-[#d9273e]">إلزامي قبل الإضافة</span>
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
                        className={`min-w-[70px] px-4 py-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                          active
                            ? 'bg-[#1554b9] border-[#1554b9] text-white shadow-sm'
                            : 'bg-slate-50 dark:bg-[#16203a] border-slate-200 dark:border-[#29365a] text-slate-800 dark:text-slate-200 hover:border-[#1554b9]'
                        }`}
                      >
                        <span className="text-xs sm:text-sm font-extrabold leading-tight">
                          {sz.label}
                        </span>
                        {hasDelta && settings.theme.showPricesOnStore && (
                          <span
                            className={`text-[10px] font-bold tabular-nums mt-0.5 ${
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
                    className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-3.5 py-2 text-xs font-bold text-[#d9273e] dark:text-rose-300"
                  >
                    {sizeError}
                  </div>
                )}
              </div>
            )}

            {/* Unified Total + Quantity Pill Stepper Container (Matches Screenshot) */}
            {!isUnavailable ? (
              <>
                <div className="rounded-2xl border border-slate-200 dark:border-[#29365a] bg-slate-50/80 dark:bg-[#16203a] p-3.5 sm:p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    {settings.theme.showPricesOnStore ? (
                      <>
                        <div className="text-lg sm:text-xl font-extrabold text-[#0b347e] dark:text-blue-300 tabular-nums">
                          الإجمالي: {effectiveTotalPrice} ج.م
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          سعر القطعة: {effectiveUnitPrice} ج.م
                          {unitPriceDelta !== 0 ? ` (شامل فرق الحجم +${unitPriceDelta})` : ''}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-base sm:text-lg font-extrabold text-[#0b347e] dark:text-blue-300 tabular-nums">
                          الكمية: {qty} قطعة
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          تُراجع الأسعار الإجمالية والتوصيل فور تسجيل الطلب
                        </div>
                      </>
                    )}
                  </div>

                  {/* Pill Stepper */}
                  <div className="inline-flex items-center rounded-full border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] px-1.5 py-1 shrink-0 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setQty((q) => q + 1)}
                      aria-label="زيادة الكمية"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1c2847] cursor-pointer transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    <span className="w-9 text-center text-sm sm:text-base font-extrabold tabular-nums">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      aria-label="تقليل الكمية"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1c2847] cursor-pointer transition-colors"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {hoursStatus.isOutsideHours && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                    تنبيه: المعرض خارج ساعات العمل الرسمية حاليًا ({hoursStatus.formattedRange})، سيتم التواصل معك فور بدء العمل.
                  </div>
                )}

                {/* Dual Full-Width Pill Action Buttons (Matches Screenshot) */}
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleAddToCart}
                    disabled={!settings.isAcceptingOrders}
                    className={`w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-full text-sm sm:text-base font-extrabold transition-all active:scale-[0.99] cursor-pointer disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed shadow-md ${
                      addedToBag
                        ? 'bg-[#17803d] text-white'
                        : 'bg-gradient-to-l from-[#0b347e] to-[#1554b9] hover:opacity-95 text-white'
                    }`}
                  >
                    {addedToBag ? (
                      <>
                        <Check className="w-5 h-5" />
                        <span>تمت الإضافة للسلة بنجاح</span>
                      </>
                    ) : (
                      <>
                        <ShoppingBag className="w-5 h-5" />
                        <span>أضف للسلة</span>
                      </>
                    )}
                  </button>

                  {addedToBag && (
                    <button
                      type="button"
                      onClick={onOpenCart}
                      className="w-full py-2.5 rounded-full border-2 border-[#0b347e] text-[#0b347e] dark:text-blue-300 dark:border-blue-400 text-xs sm:text-sm font-extrabold hover:bg-blue-50 dark:hover:bg-blue-950/30 cursor-pointer transition-colors"
                    >
                      فتح السلة وإتمام الطلب الآن ←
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
                    className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-full bg-[#168b53] hover:bg-[#137445] text-white text-sm sm:text-base font-extrabold transition-colors shadow-md"
                  >
                    <MessageCircle className="w-5 h-5" />
                    <span>اطلب واتساب</span>
                  </a>
                </div>

                {!addedToBag && (
                  <button
                    type="button"
                    onClick={handleOrderNow}
                    disabled={!settings.isAcceptingOrders}
                    className="w-full py-2.5 rounded-full border border-slate-200 dark:border-[#29365a] hover:border-[#1554b9] text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold cursor-pointer transition-colors disabled:opacity-50"
                  >
                    اطلب المنتج وأكمل البيانات الآن
                  </button>
                )}
              </>
            ) : (
              <div className="space-y-3">
                <form
                  onSubmit={handleStockAlertSubmit}
                  className="rounded-2xl border border-amber-200 bg-amber-50/90 dark:bg-amber-950/30 dark:border-amber-800/60 p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 font-bold text-sm">
                    <BellRing className="w-4 h-4 shrink-0" />
                    <span>المنتج غير متوفر حاليًا — نبّهني فور عودته للمخزون</span>
                  </div>
                  <p className="text-xs text-amber-800 dark:text-amber-200/80">
                    اترك اسمك ورقم هاتفك لنرسل لك تنبيهًا فور توفر المنتج، أو اختر من البدائل المشابهة بالأسفل.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={alertName}
                      onChange={(e) => setAlertName(e.target.value)}
                      placeholder="الاسم"
                      className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none"
                    />
                    <input
                      type="tel"
                      required
                      value={alertPhone}
                      onChange={(e) => setAlertPhone(e.target.value)}
                      placeholder="رقم الهاتف (010...)"
                      className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs text-slate-900 tabular-nums focus:outline-none"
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
                    className="w-full py-2.5 rounded-full bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {alertSaving ? 'جاري التسجيل...' : 'تسجيل طلب تنبيه عند التوفر'}
                  </button>
                </form>

                <a
                  href={buildQuickWhatsAppProductOrderUrl(
                    product.name,
                    1,
                    categoryName,
                    settings.whatsappNumber,
                    settings.businessHours,
                    variantNote || undefined
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-full bg-[#168b53] hover:bg-[#137445] text-white text-sm font-extrabold transition-colors"
                >
                  <MessageCircle className="w-5 h-5" />
                  <span>استفسار عن البدائل عبر واتساب</span>
                </a>
              </div>
            )}

            {/* Direct Call & Trust Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <a
                href={`tel:${settings.whatsappNumber}`}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#29365a] bg-slate-50 dark:bg-[#16203a] hover:border-[#1554b9] text-slate-800 dark:text-white text-xs sm:text-sm font-bold transition-colors"
              >
                <Phone className="w-4 h-4 text-[#1554b9]" />
                <span className="tabular-nums">اتصال مباشر: {settings.whatsappNumber}</span>
              </a>

              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#29365a] bg-slate-50 dark:bg-[#16203a] hover:border-[#1554b9] text-slate-800 dark:text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors"
              >
                {copied ? <Check className="w-4 h-4 text-[#168b53]" /> : <Share2 className="w-4 h-4 text-slate-500" />}
                <span>{copied ? 'تم نسخ رابط المنتج' : 'مشاركة رابط المنتج'}</span>
              </button>
            </div>

            {/* Service Promises */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-[#29365a] text-center">
              <div className="rounded-xl bg-slate-50 dark:bg-[#16203a] p-2.5 space-y-1">
                <Truck className="w-4 h-4 text-[#1554b9] mx-auto" />
                <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                  توصيل سريع
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-[#16203a] p-2.5 space-y-1">
                <ShieldCheck className="w-4 h-4 text-[#168b53] mx-auto" />
                <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                  الدفع عند الاستلام
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-[#16203a] p-2.5 space-y-1">
                <Sparkles className="w-4 h-4 text-[#d9273e] mx-auto" />
                <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                  جودة طابا منذ 2007
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full Specifications & Details Card */}
      {(product.details || product.unitOrSize) && (
        <section className="rounded-3xl border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#121a2f] p-5 sm:p-7 space-y-3 shadow-xs">
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white border-r-[5px] border-[#1554b9] pr-3">
            تفاصيل ومواصفات المنتج الكاملة
          </h2>
          {product.unitOrSize && (
            <div className="text-xs sm:text-sm font-bold text-[#1554b9] dark:text-blue-300">
              {sizeKindLabel}: {product.unitOrSize}
            </div>
          )}
          {product.details && (
            <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {product.details}
            </p>
          )}
        </section>
      )}

      {/* Similar / Alternative Products Grid */}
      {similarProducts.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white border-r-[5px] border-[#1554b9] pr-3 flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#1554b9]" />
            <span>
              {isUnavailable ? 'منتجات بديلة متوفرة قد تناسبك' : 'منتجات مشابهة وبدائل'}
            </span>
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
            {similarProducts.map((alt) => (
              <button
                key={alt.id}
                type="button"
                onClick={() => onSelectProduct(alt)}
                className="text-right rounded-2xl border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] hover:border-[#1554b9] p-3 transition-all hover:-translate-y-0.5 cursor-pointer flex flex-col justify-between gap-2.5 shadow-xs"
              >
                <div className="h-32 w-full rounded-xl bg-slate-50 dark:bg-[#131d35] overflow-hidden flex items-center justify-center p-2">
                  <ProductVisual
                    visualKind={alt.visualKind}
                    imageUrl={alt.imageUrl}
                    alt={alt.imageAlt || alt.name}
                    fit="contain"
                  />
                </div>
                <div>
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2">
                    {alt.name}
                  </div>
                  <div className="text-[11px] font-semibold mt-1 text-emerald-700 dark:text-emerald-400">
                    {alt.availability}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Customer Reviews Section */}
      {settings.allowProductReviews && (
        <section className="rounded-3xl border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#121a2f] p-5 sm:p-7 grid grid-cols-1 md:grid-cols-12 gap-8 shadow-xs">
          <div className="md:col-span-7 space-y-4">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              تقييمات العملاء المعتمدة ({approvedReviews.length})
            </h2>
            {approvedReviews.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                لا توجد تقييمات منشورة لهذا المنتج بعد. شاركنا تجربتك بعد الشراء.
              </p>
            ) : (
              <div className="space-y-3">
                {approvedReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-2xl border border-slate-200 dark:border-[#29365a] p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {rev.customerName}
                      </span>
                      <div className="flex items-center gap-0.5 text-amber-500">
                        {Array.from({ length: rev.rating }).map((_, i) => (
                          <Star key={i} className="w-3.5 h-3.5 fill-amber-500" />
                        ))}
                      </div>
                    </div>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {rev.comment}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form
            onSubmit={handleReviewSubmit}
            className="md:col-span-5 rounded-2xl border border-slate-200 dark:border-[#29365a] bg-slate-50 dark:bg-[#16203a] p-4 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              أضف تقييمك للمنتج
            </h3>
            {reviewSubmitted ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 font-semibold">
                تم إرسال تقييمك بنجاح، وسيظهر بعد مراجعة واعتماد الإدارة.
              </div>
            ) : (
              <>
                <input
                  type="text"
                  required
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  placeholder="اسمك"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
                <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <span>التقييم:</span>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      className="p-1 cursor-pointer"
                      aria-label={`${star} نجوم`}
                    >
                      <Star
                        className={`w-4 h-4 ${
                          star <= rating ? 'fill-amber-500 text-amber-500' : 'text-slate-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  required
                  maxLength={600}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="اكتب رأيك في جودة المنتج..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
                {reviewError && (
                  <div
                    role="alert"
                    className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-[#DC2626]"
                  >
                    {reviewError}
                  </div>
                )}
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  إرسال التقييم للمراجعة
                </button>
              </>
            )}
          </form>
        </section>
      )}

      {/* Lightbox Image Zoom */}
      {zoomOpen && activeImageUrl && (
        <div
          onClick={() => setZoomOpen(false)}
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
            src={activeImageUrl}
            alt={product.imageAlt || product.name}
            className="max-w-full max-h-[90vh] object-contain rounded-2xl bg-white p-2"
            referrerPolicy="no-referrer"
          />
        </div>
      )}
    </motion.div>
  );
};
