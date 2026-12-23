import React, { useMemo, useState } from 'react';
import { Clock, Eye, Flame, ShoppingBag, Tag, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTaba } from '../../context/TabaContext';
import { Product } from '../../types/taba';
import {
  getProductPrimaryImage,
  isProductPublishedToStorefront,
} from '../../utils/productVariants';
import { ProductVisual } from '../ProductVisual';

interface OffersModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenProduct: (product: Product) => void;
  onQuickAddFeedback?: (productName: string) => void;
}

function getOfferRemainingLabel(expiresAt?: string): string {
  if (!expiresAt) return 'عرض سارٍ';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return 'انتهى العرض';
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  if (days > 0) return `متبقي ${days} يوم و ${remHours} ساعة`;
  return `متبقي ${Math.max(1, hours)} ساعة`;
}

export const OffersModal: React.FC<OffersModalProps> = ({
  isOpen,
  onClose,
  onOpenProduct,
  onQuickAddFeedback,
}) => {
  const { products, categories, banners, addToCart, settings } = useTaba();
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');

  const activeOfferProducts = useMemo(() => {
    const now = Date.now();
    return products.filter(
      (p) =>
        isProductPublishedToStorefront(p) &&
        p.isOffer &&
        (!p.offerExpiresAt || new Date(p.offerExpiresAt).getTime() > now)
    );
  }, [products]);

  const activeOfferBanners = useMemo(() => {
    const now = Date.now();
    return banners.filter(
      (b) =>
        b.isActive &&
        b.isOfferBanner &&
        (!b.offerExpiresAt || new Date(b.offerExpiresAt).getTime() > now)
    );
  }, [banners]);

  const filteredOffers = useMemo(() => {
    if (selectedCategoryId === 'all') return activeOfferProducts;
    return activeOfferProducts.filter((p) => p.categoryId === selectedCategoryId);
  }, [activeOfferProducts, selectedCategoryId]);

  const offerCategoryIds = useMemo(
    () => new Set(activeOfferProducts.map((p) => p.categoryId)),
    [activeOfferProducts]
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="offers-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="صفحة العروض الحالية"
          onClick={onClose}
        >
          <motion.div
            key="offers-card"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-5xl bg-white dark:bg-[#121a2f] text-slate-900 dark:text-[#eaf0fd] rounded-2xl border border-slate-200 dark:border-[#29365a] overflow-hidden my-auto max-h-[92vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 bg-gradient-to-l from-[#b81f33] via-[#d9273e] to-[#0b347e] text-white flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Flame className="w-5 h-5 text-amber-300" />
                </div>
                <div>
                  <h2 className="text-lg sm:text-xl font-extrabold">
                    عروض طابا الخاصة ({activeOfferProducts.length})
                  </h2>
                  <p className="text-xs text-white/85">
                    أقوى العروض السارية لمدة محدودة — تضاف فورًا إلى سلة طلبك
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق صفحة العروض"
                className="w-9 h-9 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* Offer Promo Banners */}
              {activeOfferBanners.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {activeOfferBanners.map((b) => (
                    <div
                      key={b.id}
                      className="rounded-2xl bg-gradient-to-l from-[#0b347e] to-[#1554b9] text-white p-4 flex items-center justify-between gap-3 shadow-sm"
                    >
                      <div className="space-y-1 min-w-0">
                        {b.badgeText && (
                          <span className="inline-block px-2 py-0.5 rounded-full bg-[#d9273e] text-[10px] font-extrabold">
                            {b.badgeText}
                          </span>
                        )}
                        <div className="text-sm sm:text-base font-extrabold truncate">{b.title}</div>
                        <p className="text-xs text-white/80 line-clamp-2">{b.subtitle}</p>
                        {b.offerExpiresAt && (
                          <div className="text-[11px] text-amber-300 font-bold inline-flex items-center gap-1 pt-0.5">
                            <Clock className="w-3 h-3" />
                            <span>{getOfferRemainingLabel(b.offerExpiresAt)}</span>
                          </div>
                        )}
                      </div>
                      {b.imageUrl && (
                        <img
                          src={b.imageUrl}
                          alt={b.title}
                          className="w-20 h-20 rounded-xl object-contain bg-white/95 p-1 shrink-0"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Category Filter Chips */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                    selectedCategoryId === 'all'
                      ? 'bg-[#d9273e] text-white'
                      : 'bg-slate-100 dark:bg-[#1a2542] text-slate-700 dark:text-slate-200'
                  }`}
                >
                  كل العروض ({activeOfferProducts.length})
                </button>
                {categories
                  .filter((c) => offerCategoryIds.has(c.id))
                  .map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategoryId(cat.id)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                        selectedCategoryId === cat.id
                          ? 'bg-[#1554b9] text-white'
                          : 'bg-slate-100 dark:bg-[#1a2542] text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {cat.name}
                    </button>
                  ))}
              </div>

              {/* Offers Product Grid */}
              {filteredOffers.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 dark:border-[#29365a] p-10 text-center space-y-2">
                  <Tag className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="text-sm font-bold">لا توجد عروض نشطة في هذا التصنيف حاليًا</div>
                  <p className="text-xs text-slate-500">
                    تابعنا باستمرار أو تصفح كل منتجات المعرض للحصول على أفضل الأسعار.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                  {filteredOffers.map((prod) => {
                    const unavailable = prod.availability === 'غير متوفر';
                    const catName =
                      categories.find((c) => c.id === prod.categoryId)?.name ?? 'قسم عام';
                    return (
                      <div
                        key={prod.id}
                        className="rounded-2xl border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] overflow-hidden flex flex-col shadow-xs hover:shadow-md transition-shadow"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenProduct(prod);
                          }}
                          className="relative aspect-[4/3] w-full bg-[#f4f7fc] dark:bg-[#0d1424] cursor-pointer text-right overflow-hidden"
                        >
                          <ProductVisual
                            visualKind={prod.visualKind}
                            imageUrl={getProductPrimaryImage(prod)}
                            alt={prod.name}
                            fit="contain"
                          />
                          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-[#d9273e] text-white text-[10px] font-extrabold shadow-xs">
                            عرض خاص
                          </span>
                        </button>

                        <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                          <div>
                            <div className="text-[11px] text-[#69758d] dark:text-[#9aa8c7]">
                              {catName}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenProduct(prod);
                              }}
                              className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2 text-right hover:text-[#1554b9] cursor-pointer"
                            >
                              {prod.name}
                            </button>
                            {prod.offerExpiresAt && (
                              <div className="text-[10px] font-bold text-amber-700 dark:text-amber-300 mt-1 inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                <span>{getOfferRemainingLabel(prod.offerExpiresAt)}</span>
                              </div>
                            )}
                            {settings.theme.showPricesOnStore && (
                              <div className="text-xs font-extrabold text-[#1554b9] dark:text-blue-300 mt-1 tabular-nums">
                                {prod.internalPrice} ج.م
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              disabled={unavailable || !settings.isAcceptingOrders}
                              onClick={() => {
                                addToCart(prod.id, 1);
                                onQuickAddFeedback?.(prod.name);
                              }}
                              className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl bg-[#1554b9] hover:bg-[#0b347e] disabled:bg-slate-200 disabled:text-slate-400 text-white text-[11px] font-bold cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ShoppingBag className="w-3.5 h-3.5" />
                              <span>{unavailable ? 'غير متوفر' : 'أضف للسلة'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenProduct(prod);
                              }}
                              aria-label={`تفاصيل ${prod.name}`}
                              className="w-8 h-8 rounded-xl border border-slate-200 dark:border-[#29365a] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#1554b9] cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
