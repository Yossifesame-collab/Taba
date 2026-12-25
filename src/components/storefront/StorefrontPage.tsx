import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  BellRing,
  CheckCircle2,
  Clock,
  Flame,
  HelpCircle,
  Info,
  Layers,
  MapPin,
  MessageCircle,
  MessageSquareHeart,
  MessageSquareWarning,
  Package,
  PackageSearch,
  Phone,
  RefreshCw,
  SearchX,
  Shield,
  ShieldCheck,
  Sparkles,
  SprayCan,
  Star,
  Truck,
  Utensils,
  Video,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { BrandLogo } from '../BrandLogo';
import { useTaba } from '../../context/TabaContext';
import {
  AvailabilityStatus,
  Banner,
  MissingProductMode,
  Product,
  ProductVisualKind,
} from '../../types/taba';
import { resolveSiteTheme } from '../../utils/themePresets';
import { isProductPublishedToStorefront } from '../../utils/productVariants';
import { getSmartAlternatives, scoreSmartProductSearch } from '../../utils/smartSearch';
import { buildGeneralWhatsAppUrl } from '../../utils/whatsapp';
import { CUSTOMER_DELIVERY_NOTICE_TEXT } from '../../utils/orderDelivery';
import {
  buildDynamicCanonicalUrl,
  DEFAULT_GOOGLE_MAPS_URL,
  DEFAULT_SEO_DESCRIPTION,
  DEFAULT_SEO_TITLE,
  GOOGLE_MAPS_EMBED_URL,
  STORE_CONFIRMED_ADDRESS,
} from '../../utils/seo';
import { BannerCarousel } from './BannerCarousel';
import { InfoHubTab } from './InfoHubModal';
import { ProductCard } from './ProductCard';
import { SplashOverlay } from './SplashOverlay';
import { StoreFooter } from './StoreFooter';
import { StoreHeader } from './StoreHeader';

const CartDrawer = React.lazy(() =>
  import('./CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const FavoritesDrawer = React.lazy(() =>
  import('./FavoritesDrawer').then((m) => ({ default: m.FavoritesDrawer }))
);
const GuideVideoModal = React.lazy(() =>
  import('./GuideVideoModal').then((m) => ({ default: m.GuideVideoModal }))
);
const InfoHubModal = React.lazy(() =>
  import('./InfoHubModal').then((m) => ({ default: m.InfoHubModal }))
);
const MissingProductModal = React.lazy(() =>
  import('./MissingProductModal').then((m) => ({ default: m.MissingProductModal }))
);
const OffersModal = React.lazy(() =>
  import('./OffersModal').then((m) => ({ default: m.OffersModal }))
);
const OrderTrackingModal = React.lazy(() =>
  import('./OrderTrackingModal').then((m) => ({ default: m.OrderTrackingModal }))
);
const ProductDetailModal = React.lazy(() =>
  import('./ProductDetailModal').then((m) => ({ default: m.ProductDetailModal }))
);
const ProductFullPage = React.lazy(() =>
  import('./ProductFullPage').then((m) => ({ default: m.ProductFullPage }))
);
const SiteFeedbackModal = React.lazy(() =>
  import('./SiteFeedbackModal').then((m) => ({ default: m.SiteFeedbackModal }))
);

export const StorefrontPage: React.FC = () => {
  const {
    products,
    categories,
    settings,
    setCurrentView,
    orderStatusAlerts,
    dismissOrderStatusAlert,
    isOffline,
    isUsingCachedData,
    refreshStorefrontCatalog,
  } = useTaba();
  const resolvedTheme = resolveSiteTheme(settings.theme);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | AvailabilityStatus>('all');
  const [quickFilter, setQuickFilter] = useState<'all' | 'new' | 'offer'>('all');
  const [sortBy, setSortBy] = useState<'default' | 'mostRequested' | 'newest' | 'nameAsc'>('default');
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('taba_store_theme_v1') !== 'light';
    } catch {
      return true;
    }
  });
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [toastProduct, setToastProduct] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [activeFullProduct, setActiveFullProduct] = useState<Product | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isFavoritesOpen, setIsFavoritesOpen] = useState(false);
  const [isTrackingOpen, setIsTrackingOpen] = useState(false);
  const [isOffersOpen, setIsOffersOpen] = useState(false);
  const [missingProductState, setMissingProductState] = useState<{
    open: boolean;
    query: string;
    mode: MissingProductMode;
  }>({
    open: false,
    query: '',
    mode: 'both',
  });
  const [isGuideVideoOpen, setIsGuideVideoOpen] = useState(false);
  const [isSiteFeedbackOpen, setIsSiteFeedbackOpen] = useState(false);
  const [trackingPrefill, setTrackingPrefill] = useState<{
    orderNumber: string;
    phone: string;
    trackingSecret?: string;
  }>({
    orderNumber: '',
    phone: '',
  });
  const [infoHubState, setInfoHubState] = useState<{
    open: boolean;
    tab: InfoHubTab;
    orderNum?: string;
    phone?: string;
  }>({
    open: false,
    tab: 'faq',
  });

  const catalogAnchorRef = useRef<HTMLDivElement>(null);
  const missingProductSectionRef = useRef<HTMLElement>(null);

  const scrollToMissingProductSection = () => {
    closeFullProductPage();
    window.setTimeout(() => {
      const target = missingProductSectionRef.current;
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 80);
  };

  const triggerAddToast = (productName: string) => {
    setToastProduct(productName);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastProduct(null), 3000);
  };

  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 320);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark && settings.theme.showDarkModeToggle) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('taba_store_theme_v1', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage write errors
    }
  }, [isDark, settings.theme.showDarkModeToggle]);

  const openFullProductPage = (prod: Product) => {
    setSelectedProduct(null);
    setActiveFullProduct(prod);
    const nextUrl = `/?product=${encodeURIComponent(prod.id)}`;
    if (window.location.search !== `?product=${encodeURIComponent(prod.id)}`) {
      window.history.replaceState(null, '', nextUrl);
    }
  };

  const closeFullProductPage = () => {
    setActiveFullProduct(null);
    const params = new URLSearchParams(window.location.search);
    if (params.has('product') || window.location.hash.startsWith('#product-')) {
      params.delete('product');
      const qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
    }
  };

  useEffect(() => {
    const syncRouteFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const queryProdId = params.get('product');
      const queryCatId = params.get('category');
      const queryPage = params.get('page');

      if (queryCatId && categories.some((c) => c.id === queryCatId)) {
        setSelectedCategoryId(queryCatId);
      }
      if (queryPage === 'about') {
        setInfoHubState({ open: true, tab: 'about' });
      } else if (queryPage === 'contact') {
        setInfoHubState({ open: true, tab: 'about' });
      }

      const hash = window.location.hash;
      const hashProdId = hash.startsWith('#product-') ? hash.slice('#product-'.length) : null;
      const targetProdId = queryProdId || hashProdId;
      if (targetProdId) {
        const match = products.find(
          (p) => p.id === targetProdId && isProductPublishedToStorefront(p)
        );
        if (match) {
          setActiveFullProduct(match);
        }
      }
    };
    syncRouteFromUrl();
    window.addEventListener('hashchange', syncRouteFromUrl);
    window.addEventListener('popstate', syncRouteFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncRouteFromUrl);
      window.removeEventListener('popstate', syncRouteFromUrl);
    };
  }, [products, categories]);

  useEffect(() => {
    const activeCat =
      selectedCategoryId !== 'all'
        ? categories.find((c) => c.id === selectedCategoryId)
        : undefined;
    const isAboutOpen = infoHubState.open && infoHubState.tab === 'about';
    const nextTitle = activeFullProduct
      ? activeFullProduct.seoTitle || `${activeFullProduct.name} | معرض طابا القناطر الخيرية`
      : activeCat
      ? `${activeCat.name} | معرض طابا القناطر الخيرية`
      : isAboutOpen
      ? 'عن معرض طابا والعنوان | القناطر الخيرية'
      : DEFAULT_SEO_TITLE;

    const nextDesc = activeFullProduct
      ? activeFullProduct.seoDescription ||
        `${activeFullProduct.name} متوفر في معرض طابا القناطر الخيرية — ${activeFullProduct.shortDescription}`.slice(
          0,
          160
        )
      : activeCat
      ? `تصفح قسم ${activeCat.name} في موقع معرض طابا القناطر الخيرية — جودة مضمونة وتوصيل سريع.`
      : DEFAULT_SEO_DESCRIPTION;

    const nextCanonical = buildDynamicCanonicalUrl({
      productId: activeFullProduct?.id,
      categoryId: !activeFullProduct && activeCat ? activeCat.id : undefined,
      page: !activeFullProduct && !activeCat && isAboutOpen ? 'about' : null,
    });

    document.title = nextTitle;
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) descMeta.setAttribute('content', nextDesc);
    const canonicalLink = document.querySelector('link[rel="canonical"]');
    if (canonicalLink) canonicalLink.setAttribute('href', nextCanonical);
  }, [activeFullProduct, selectedCategoryId, categories, infoHubState.open, infoHubState.tab]);

  const visibleProducts = useMemo(
    () => products.filter((p) => isProductPublishedToStorefront(p)),
    [products]
  );

  const isFilteredView =
    searchQuery.trim().length > 0 ||
    selectedCategoryId !== 'all' ||
    availabilityFilter !== 'all' ||
    quickFilter !== 'all' ||
    sortBy !== 'default';

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim();
    const now = Date.now();
    const scoredMatches: Array<{ product: Product; score: number }> = [];

    for (const p of visibleProducts) {
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) continue;
      if (availabilityFilter !== 'all' && p.availability !== availabilityFilter) continue;
      if (quickFilter === 'new' && !p.isNew) continue;
      if (quickFilter === 'offer') {
        const started = !p.offerStartsAt || new Date(p.offerStartsAt).getTime() <= now;
        const notExpired = !p.offerExpiresAt || new Date(p.offerExpiresAt).getTime() > now;
        if (!p.isOffer || !started || !notExpired) continue;
      }
      if (q) {
        const catName = categoryNameById.get(p.categoryId) ?? '';
        const score = scoreSmartProductSearch(p, q, catName);
        if (score <= 0) continue;
        scoredMatches.push({ product: p, score });
      } else {
        scoredMatches.push({ product: p, score: 1 });
      }
    }

    if (sortBy === 'mostRequested') {
      return scoredMatches
        .sort((a, b) => b.product.requestCount - a.product.requestCount)
        .map((m) => m.product);
    }
    if (sortBy === 'newest') {
      return scoredMatches
        .sort(
          (a, b) =>
            new Date(b.product.createdAt).getTime() - new Date(a.product.createdAt).getTime()
        )
        .map((m) => m.product);
    }
    if (sortBy === 'nameAsc') {
      return scoredMatches
        .sort((a, b) => a.product.name.localeCompare(b.product.name, 'ar'))
        .map((m) => m.product);
    }
    if (q) {
      return scoredMatches
        .sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name, 'ar'))
        .map((m) => m.product);
    }
    return scoredMatches.map((m) => m.product);
  }, [
    visibleProducts,
    selectedCategoryId,
    availabilityFilter,
    quickFilter,
    searchQuery,
    categoryNameById,
    sortBy,
  ]);

  const smartAlternatives = useMemo(() => {
    if (filteredProducts.length > 0 || !searchQuery.trim()) return [];
    return getSmartAlternatives(searchQuery, visibleProducts, categoryNameById, 4);
  }, [filteredProducts.length, searchQuery, visibleProducts, categoryNameById]);

  const newestProducts = useMemo(
    () =>
      [...visibleProducts]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 6),
    [visibleProducts]
  );

  const mostRequestedProducts = useMemo(
    () => [...visibleProducts].sort((a, b) => b.requestCount - a.requestCount).slice(0, 6),
    [visibleProducts]
  );

  const featuredProducts = useMemo(
    () => visibleProducts.filter((p) => p.isFeaturedPick).slice(0, 6),
    [visibleProducts]
  );

  const handleBannerAction = (banner: Banner) => {
    if (banner.isOfferBanner) {
      setQuickFilter('offer');
      setSelectedCategoryId(banner.targetCategoryId || 'all');
    } else if (banner.targetCategoryId) {
      setQuickFilter('all');
      setSelectedCategoryId(banner.targetCategoryId);
    } else {
      setQuickFilter('all');
      setSelectedCategoryId('all');
    }
    catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const getCategoryIcon = (catId: string, iconKey?: ProductVisualKind) => {
    if (iconKey === 'tissue' || catId === 'cat-paper') {
      return <Layers className={`w-6 h-6 ${resolvedTheme.primaryText}`} />;
    }
    if (iconKey === 'detergent' || catId === 'cat-detergents') {
      return <SprayCan className={`w-6 h-6 ${resolvedTheme.primaryText}`} />;
    }
    if (iconKey === 'plastic' || catId === 'cat-plastic') {
      return <Package className={`w-6 h-6 ${resolvedTheme.primaryText}`} />;
    }
    if (iconKey === 'kitchenware' || catId === 'cat-homeware') {
      return <Utensils className={`w-6 h-6 ${resolvedTheme.primaryText}`} />;
    }
    return <Sparkles className={`w-6 h-6 ${resolvedTheme.primaryText}`} />;
  };

  const renderShowcaseRow = (items: Product[]) => {
    const countLimit = settings.theme.desktopColumns === 5 ? 5 : 4;
    return (
      <div
        className={`flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2 md:grid ${resolvedTheme.desktopGridCols} md:gap-4 md:overflow-visible`}
      >
        {items.slice(0, countLimit).map((p) => (
          <div key={p.id} className="w-[185px] shrink-0 snap-start md:w-auto">
            <ProductCard
              product={p}
              onOpenDetail={openFullProductPage}
              onQuickView={setSelectedProduct}
              onQuickAddFeedback={triggerAddToast}
            />
          </div>
        ))}
      </div>
    );
  };

  const renderSectionByKey = (key: 'newest' | 'mostRequested' | 'featured') => {
    if (key === 'newest') {
      if (!settings.theme.showNewestSection) return null;
      return (
        <motion.section
          key="newest"
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 0.28 }}
          className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-8"
        >
          <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
            <h3
              className={`text-xl font-extrabold text-[#17243e] dark:text-[#eaf0fd] border-r-[5px] ${resolvedTheme.sectionBorder} pr-3`}
            >
              {settings.copy.newestSectionTitle}
            </h3>
            <button
              type="button"
              onClick={() => setQuickFilter('new')}
              className={`text-xs sm:text-sm font-semibold ${resolvedTheme.primaryText} hover:underline cursor-pointer`}
            >
              عرض الكل
            </button>
          </div>
          {renderShowcaseRow(newestProducts)}
        </motion.section>
      );
    }

    if (key === 'mostRequested') {
      if (!settings.theme.showMostRequestedSection) return null;
      return (
        <motion.section
          key="mostRequested"
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 0.28 }}
          className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-8"
        >
          <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
            <h3
              className={`text-xl font-extrabold text-[#17243e] dark:text-[#eaf0fd] border-r-[5px] ${resolvedTheme.sectionBorder} pr-3`}
            >
              {settings.copy.mostRequestedSectionTitle}
            </h3>
          </div>
          {renderShowcaseRow(mostRequestedProducts)}
        </motion.section>
      );
    }

    if (!settings.theme.showFeaturedSection) return null;
    return (
      <motion.section
        key="featured"
        initial={{ opacity: 0, y: 14 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.1 }}
        transition={{ duration: 0.28 }}
        className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
          <h3
            className={`text-xl font-extrabold text-[#17243e] dark:text-[#eaf0fd] border-r-[5px] ${resolvedTheme.sectionBorder} pr-3`}
          >
            {settings.copy.featuredSectionTitle}
          </h3>
          <button
            type="button"
            onClick={() => setIsOffersOpen(true)}
            className="text-xs sm:text-sm font-semibold text-[#d9273e] hover:underline cursor-pointer"
          >
            تصفح صفحة العروض الحالية
          </button>
        </div>
        {renderShowcaseRow(featuredProducts)}
      </motion.section>
    );
  };

  if (settings.isMaintenanceMode) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-[#0b347e] via-[#1554b9] to-[#0a2d6b] text-white flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-xl rounded-3xl bg-white text-slate-900 p-7 sm:p-10 shadow-2xl border border-white/30 text-center space-y-5">
          <div className="flex justify-center">
            <BrandLogo
              src={settings.brandLogoUrl}
              alt="شعار معرض طابا"
              priority="high"
              className="h-16 sm:h-20 w-auto object-contain"
            />
          </div>

          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
            <Wrench className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <span className="inline-block px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-extrabold">
              وضع الصيانة والتحديث
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#0b347e]">
              {settings.maintenanceTitle || 'الموقع تحت الصيانة والتحديث حاليًا'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-md mx-auto">
              {settings.maintenanceMessage}
            </p>
            {settings.maintenanceExpectedReturn && (
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1554b9] bg-blue-50 border border-blue-200 px-3.5 py-1.5 rounded-xl mt-2">
                <Clock className="w-4 h-4" />
                <span>{settings.maintenanceExpectedReturn}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {settings.maintenanceAllowWhatsApp && (
              <a
                href={buildGeneralWhatsAppUrl(
                  'السلام عليكم، أتواصل معكم بخصوص متجر معرض طابا.',
                  settings.whatsappNumber,
                  settings.businessHours
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#168b53] hover:bg-[#137445] text-white text-xs sm:text-sm font-bold"
              >
                <MessageCircle className="w-4 h-4" />
                <span>تواصل عبر واتساب ({settings.whatsappNumber})</span>
              </a>
            )}
            {settings.maintenanceAllowTracking && (
              <button
                type="button"
                onClick={() => setIsTrackingOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                <PackageSearch className="w-4 h-4" />
                <span>متابعة طلب حالي</span>
              </button>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>معرض طابا · 19 عامًا من الثقة</span>
            <button
              type="button"
              onClick={() => setCurrentView('admin')}
              className="inline-flex items-center gap-1 text-slate-500 hover:text-[#1554b9] font-semibold cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>دخول الإدارة</span>
            </button>
          </div>
        </div>

        {isTrackingOpen && (
          <Suspense fallback={null}>
            <OrderTrackingModal
              isOpen={isTrackingOpen}
              initialOrderNumber={trackingPrefill.orderNumber}
              initialPhone={trackingPrefill.phone}
              initialTrackingSecret={trackingPrefill.trackingSecret}
              onClose={() => setIsTrackingOpen(false)}
              onOpenCart={() => {}}
            />
          </Suspense>
        )}
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col ${resolvedTheme.pageBg} text-[#17243e] dark:text-[#eaf0fd]`}
    >
      <SplashOverlay />

      <StoreHeader
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          if (activeFullProduct && q.trim()) closeFullProductPage();
        }}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={(id) => {
          closeFullProductPage();
          setQuickFilter('all');
          setSelectedCategoryId(id);
          window.setTimeout(() => {
            catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
        }}
        onQuickViewProduct={openFullProductPage}
        onQuickAddToast={triggerAddToast}
        onShowOffersFilter={() => {
          closeFullProductPage();
          setSelectedCategoryId('all');
          setQuickFilter('offer');
          window.setTimeout(() => {
            catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
        }}
        onOpenOffersPage={() => setIsOffersOpen(true)}
        onOpenMissingProduct={(prefill) =>
          setMissingProductState({ open: true, query: prefill ?? searchQuery, mode: 'both' })
        }
        onGoToMissingProductSection={scrollToMissingProductSection}
        onOpenGuideVideo={() => setIsGuideVideoOpen(true)}
        onOpenSiteFeedback={() => setIsSiteFeedbackOpen(true)}
        onShowAllResults={() => {
          closeFullProductPage();
          window.setTimeout(() => {
            catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
        }}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenFavorites={() => setIsFavoritesOpen(true)}
        onOpenTracking={() => {
          setTrackingPrefill({ orderNumber: '', phone: '' });
          setIsTrackingOpen(true);
        }}
        onOpenInfoHub={(tab) => setInfoHubState({ open: true, tab })}
        isDark={isDark}
        onToggleDark={() => setIsDark((d) => !d)}
      />

      <main className="flex-1">
        <AnimatePresence>
          {(isOffline || isUsingCachedData) && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-3"
              role="status"
              aria-live="polite"
            >
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300/80 dark:border-amber-700/60 text-amber-950 dark:text-amber-100 px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
                  <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    {isOffline
                      ? 'لا يوجد اتصال بالإنترنت حاليًا — البيانات المعروضة (مثل رقم الهاتف والعروض) قد تكون نسخة محفوظة قديمة. سيتم التحديث تلقائيًا فور عودة الاتصال.'
                      : 'تعذر تحديث البيانات من الخادم الآن — قد تكون النسخة المعروضة (مثل رقم الهاتف أو العروض) نسخة محفوظة مؤقتًا.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshStorefrontCatalog(false, 'manual')}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>إعادة المحاولة</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {activeFullProduct ? (
          <Suspense
            fallback={
              <div className="py-20 text-center text-sm font-bold text-slate-500 dark:text-slate-300">
                جاري تحميل تفاصيل المنتج...
              </div>
            }
          >
            <ProductFullPage
              product={activeFullProduct}
              onBack={closeFullProductPage}
              onOpenCart={() => setIsCartOpen(true)}
              onSelectProduct={openFullProductPage}
            />
          </Suspense>
        ) : (
          <>
        {/* Live Customer Order Status Updates Banner */}
        <AnimatePresence>
          {orderStatusAlerts.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-3 space-y-2"
            >
              {orderStatusAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="rounded-2xl bg-gradient-to-l from-[#0b347e] to-[#1554b9] text-white px-4 py-3 shadow-lg flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold">
                    <BellRing className="w-5 h-5 text-amber-300 shrink-0" />
                    <span>
                      تحديث لطلبك رقم ({alert.orderNumber}): تغيّرت الحالة إلى{' '}
                      <strong className="text-amber-300">«{alert.newStatus}»</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setTrackingPrefill({
                          orderNumber: alert.orderNumber,
                          phone: alert.phone,
                        });
                        setIsTrackingOpen(true);
                        dismissOrderStatusAlert(alert.id);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white text-[#0b347e] text-xs font-extrabold cursor-pointer hover:bg-slate-100"
                    >
                      متابعة الطلب
                    </button>
                    <button
                      type="button"
                      onClick={() => dismissOrderStatusAlert(alert.id)}
                      aria-label="إغلاق التنبيه"
                      className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* 3-Banner Block: 1 Wide Carousel + 2 Side-by-Side Promo Banners */}
        {settings.theme.showBanners && <BannerCarousel onBannerAction={handleBannerAction} />}

        {/* Dedicated Missing Product & Suggestion Section (Directly below main banners) */}
        <section
          id="missing-products-section"
          ref={missingProductSectionRef}
          className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-5 scroll-mt-24"
        >
          <div
            className={`${resolvedTheme.cardRadius} border border-blue-200 dark:border-[#29365a] bg-gradient-to-l from-blue-50/90 via-white to-white dark:from-[#182544] dark:via-[#16203a] dark:to-[#16203a] p-5 sm:p-7 shadow-[0_6px_18px_rgba(20,45,90,0.05)]`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="flex items-start gap-3.5 max-w-2xl">
                <span className="w-12 h-12 rounded-2xl bg-[#0b347e] text-white flex items-center justify-center shrink-0">
                  <SearchX className="w-6 h-6" />
                </span>
                <div className="space-y-1.5">
                  <h3 className="text-lg sm:text-xl font-extrabold text-[#17243e] dark:text-[#eaf0fd]">
                    مش لاقي المنتج اللي بتدور عليه؟
                  </h3>
                  <p className="text-xs sm:text-sm text-[#4a5875] dark:text-[#b4c2e0] leading-relaxed">
                    اطلبه مباشرة من معرض طابا أو اقترح إضافته على الموقع - ممكن يكون موجودًا بالمحل بالفعل.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setMissingProductState({ open: true, query: searchQuery, mode: 'order_only' })
                  }
                  className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-[#0b347e] hover:bg-[#082964] text-white text-xs sm:text-sm font-extrabold transition-colors cursor-pointer"
                >
                  <PackageSearch className="w-4 h-4 shrink-0" />
                  <span>طلب منتج من معرض طابا</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMissingProductState({ open: true, query: searchQuery, mode: 'suggest_only' })
                  }
                  className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl border border-[#0b347e]/25 dark:border-blue-400/35 bg-white dark:bg-[#10192e] hover:bg-blue-50 dark:hover:bg-[#1b294a] text-[#0b347e] dark:text-blue-200 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>اقتراح إضافة منتج للموقع</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Centered Tagline */}
        {settings.storeTagline && (
          <p className="mx-auto max-w-[1240px] px-4 text-center text-sm sm:text-base font-semibold text-[#69758d] dark:text-[#9aa8c7] mt-5 mb-2">
            {settings.storeTagline}
          </p>
        )}

        {/* Quick Customer Services Strip */}
        <section className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-2">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setIsOffersOpen(true)}
              className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-gradient-to-l from-red-50 to-white dark:from-red-950/40 dark:to-[#16203a] p-3 sm:p-3.5 text-right flex items-center gap-3 hover:-translate-y-0.5 transition-all shadow-xs cursor-pointer"
            >
              <span className="w-10 h-10 rounded-xl bg-[#d9273e] text-white flex items-center justify-center shrink-0">
                <Flame className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold text-[#d9273e] truncate">
                  صفحة العروض الحالية
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                  عروض وخصومات طابا الحصرية
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMissingProductState({ open: true, query: searchQuery, mode: 'both' })}
              className="rounded-2xl border border-blue-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] p-3 sm:p-3.5 text-right flex items-center gap-3 hover:-translate-y-0.5 transition-all shadow-xs cursor-pointer"
            >
              <span className="w-10 h-10 rounded-xl bg-[#0b347e] text-white flex items-center justify-center shrink-0">
                <SearchX className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold text-[#0b347e] dark:text-blue-300 truncate">
                  مش لاقي المنتج؟
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                  اطلبه أو اقترح إضافته بالصورة
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setIsGuideVideoOpen(true)}
              className="rounded-2xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] p-3 sm:p-3.5 text-right flex items-center gap-3 hover:-translate-y-0.5 transition-all shadow-xs cursor-pointer"
            >
              <span className="w-10 h-10 rounded-xl bg-[#1554b9] text-white flex items-center justify-center shrink-0">
                <Video className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold text-[#17243e] dark:text-white truncate">
                  فيديو شرح الطلب
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                  كيف تطلب وتتابع خطوة بخطوة
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setIsSiteFeedbackOpen(true)}
              className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 sm:p-3.5 text-right flex items-center gap-3 hover:-translate-y-0.5 transition-all shadow-xs cursor-pointer"
            >
              <span className="w-10 h-10 rounded-xl bg-[#168b53] text-white flex items-center justify-center shrink-0">
                <MessageSquareHeart className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold text-emerald-900 dark:text-emerald-300 truncate">
                  قيّم تجربة الموقع
                </div>
                <div className="text-[11px] text-emerald-800/80 dark:text-emerald-400 truncate">
                  رأيك يساعدنا على تطوير طابا
                </div>
              </div>
            </button>
          </div>
        </section>

        {/* Categories Cards Strip (matching mockup including عروض خاصة) */}
        {settings.theme.showCategoriesStrip && (
          <section aria-label="الأقسام" className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-4">
            <h3
              className={`text-xl font-extrabold text-[#17243e] dark:text-[#eaf0fd] border-r-[5px] ${resolvedTheme.sectionBorder} pr-3 mb-3`}
            >
              {settings.copy.categoriesSectionTitle}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-3">
              <button
                type="button"
                onClick={() => {
                  setQuickFilter('all');
                  setSelectedCategoryId('all');
                  catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className={`${resolvedTheme.cardRadius} border p-3.5 text-center flex flex-col items-center justify-center gap-2 transition-all cursor-pointer ${
                  selectedCategoryId === 'all' && quickFilter === 'all'
                    ? 'border-[#1554b9] bg-blue-50/70 dark:bg-blue-950/40 shadow-sm'
                    : 'border-[#e8edf6] dark:border-[#29365a] bg-white dark:bg-[#16203a] hover:-translate-y-0.5 shadow-[0_6px_18px_rgba(20,45,90,0.045)]'
                }`}
              >
                <span className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-900/40 flex items-center justify-center">
                  <Layers className={`w-6 h-6 ${resolvedTheme.primaryText}`} />
                </span>
                <span className="text-xs sm:text-sm font-bold">{settings.copy.allCategoryLabel}</span>
              </button>

              {[...categories]
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((cat) => {
                  const catProdCount = visibleProducts.filter((p) => p.categoryId === cat.id).length;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setQuickFilter('all');
                        setSelectedCategoryId(cat.id);
                        catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className={`${resolvedTheme.cardRadius} border p-3.5 text-center flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        selectedCategoryId === cat.id
                          ? 'border-[#1554b9] bg-blue-50/70 dark:bg-blue-950/40 shadow-sm'
                          : 'border-[#e8edf6] dark:border-[#29365a] bg-white dark:bg-[#16203a] hover:-translate-y-0.5 shadow-[0_6px_18px_rgba(20,45,90,0.045)]'
                      }`}
                    >
                      <span className="w-11 h-11 rounded-xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center">
                        {getCategoryIcon(cat.id, cat.iconKey)}
                      </span>
                      <span className="text-xs sm:text-sm font-bold">{cat.name}</span>
                      <span className="text-[11px] text-[#69758d] dark:text-[#9aa8c7] tabular-nums">
                        {catProdCount} منتج
                      </span>
                    </button>
                  );
                })}

              {settings.theme.showSpecialOffersTile && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId('all');
                    setQuickFilter('offer');
                    catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className={`${resolvedTheme.cardRadius} border p-3.5 text-center flex flex-col items-center justify-center gap-2 transition-all cursor-pointer ${
                    quickFilter === 'offer'
                      ? 'border-[#d9273e] bg-red-50/80 dark:bg-red-950/40 shadow-sm'
                      : 'border-[#e8edf6] dark:border-[#29365a] bg-white dark:bg-[#16203a] hover:-translate-y-0.5 shadow-[0_6px_18px_rgba(20,45,90,0.045)]'
                  }`}
                >
                  <span className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-900/30 flex items-center justify-center">
                    <Star className="w-6 h-6 text-[#d9273e] fill-amber-400" />
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-[#d9273e]">
                    {settings.copy.specialOffersTileLabel}
                  </span>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Filter Controls */}
        <div ref={catalogAnchorRef} className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-6">
          <div
            className={`${resolvedTheme.cardRadius} border border-[#e2e8f3] dark:border-[#29365a] bg-white dark:bg-[#16203a] p-3 flex flex-wrap items-center justify-between gap-3`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setQuickFilter('all')}
                className={`px-3 py-1.5 ${resolvedTheme.buttonRadius} text-xs font-semibold cursor-pointer ${
                  quickFilter === 'all'
                    ? resolvedTheme.primaryBtn
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                }`}
              >
                كل التشكيلة
              </button>
              <button
                type="button"
                onClick={() => setQuickFilter('new')}
                className={`px-3 py-1.5 ${resolvedTheme.buttonRadius} text-xs font-semibold cursor-pointer ${
                  quickFilter === 'new'
                    ? resolvedTheme.primaryBtn
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                }`}
              >
                جديد المعرض
              </button>
              <button
                type="button"
                onClick={() => setQuickFilter('offer')}
                className={`px-3 py-1.5 ${resolvedTheme.buttonRadius} text-xs font-semibold cursor-pointer ${
                  quickFilter === 'offer'
                    ? 'bg-[#d9273e] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                }`}
              >
                العروض (3 أيام)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="sort-filter"
                  className="text-xs text-[#69758d] dark:text-[#9aa8c7]"
                >
                  الترتيب:
                </label>
                <select
                  id="sort-filter"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as 'default' | 'mostRequested' | 'newest' | 'nameAsc')
                  }
                  className="rounded-xl border border-[#dbe3f1] dark:border-[#29365a] bg-[#f4f7fc] dark:bg-[#0d1424] px-3 py-1.5 text-xs font-medium text-[#17243e] dark:text-[#eaf0fd] focus:outline-none"
                >
                  <option value="default">الافتراضي</option>
                  <option value="mostRequested">الأكثر طلبًا</option>
                  <option value="newest">الأحدث إضافة</option>
                  <option value="nameAsc">أبجديًا (أ - ي)</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="availability-filter"
                  className="text-xs text-[#69758d] dark:text-[#9aa8c7]"
                >
                  التوفر:
                </label>
                <select
                  id="availability-filter"
                  value={availabilityFilter}
                  onChange={(e) =>
                    setAvailabilityFilter(e.target.value as 'all' | AvailabilityStatus)
                  }
                  className="rounded-xl border border-[#dbe3f1] dark:border-[#29365a] bg-[#f4f7fc] dark:bg-[#0d1424] px-3 py-1.5 text-xs font-medium text-[#17243e] dark:text-[#eaf0fd] focus:outline-none"
                >
                  <option value="all">جميع الحالات</option>
                  <option value="متوفر">متوفر</option>
                  <option value="كمية محدودة">كمية محدودة</option>
                  <option value="غير متوفر">غير متوفر</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Filtered Results OR 3 Agreed Homepage Sections */}
        {isFilteredView ? (
          <section className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3
                className={`text-xl font-extrabold text-[#17243e] dark:text-[#eaf0fd] border-r-[5px] ${resolvedTheme.sectionBorder} pr-3`}
              >
                المنتجات المطابقة ({filteredProducts.length})
              </h3>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategoryId('all');
                  setAvailabilityFilter('all');
                  setQuickFilter('all');
                  setSortBy('default');
                }}
                className="px-3.5 py-1.5 rounded-xl border border-[#dbe3f1] dark:border-[#29365a] bg-white dark:bg-[#16203a] text-xs font-semibold cursor-pointer"
              >
                إعادة ضبط الفلترة
              </button>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="space-y-6">
                <div
                  className={`${resolvedTheme.cardRadius} border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] p-8 sm:p-10 text-center space-y-3`}
                >
                  <div className="text-base font-bold">لا توجد منتجات مطابقة تمامًا لبحثك</div>
                  <p className="text-xs sm:text-sm text-[#69758d] dark:text-[#9aa8c7]">
                    {smartAlternatives.length > 0
                      ? 'رشّحنا لك أقرب البدائل المتوفرة بالأسفل — أو اطلب توفير المنتج مباشرة من إدارة معرض طابا.'
                      : 'جرّب البحث بكلمة أخرى أو اطلب توفير المنتج مباشرة من إدارة معرض طابا.'}
                  </p>
                  <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setMissingProductState({ open: true, query: searchQuery, mode: 'both' })
                      }
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#d9273e] hover:bg-[#b81f33] text-white text-xs sm:text-sm font-extrabold cursor-pointer"
                    >
                      <SearchX className="w-4 h-4" />
                      <span>مش لاقي المنتج؟ اطلبه أو اقترح إضافته الآن</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategoryId('all');
                        setAvailabilityFilter('all');
                        setQuickFilter('all');
                        setSortBy('default');
                      }}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
                    >
                      عرض كل التشكيلة
                    </button>
                  </div>
                </div>

                {smartAlternatives.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#1554b9] dark:text-blue-400" />
                      <h3 className="text-sm sm:text-base font-extrabold text-[#102042] dark:text-white">
                        بدائل متوفرة قريبة من بحثك
                      </h3>
                    </div>
                    <div className={`grid grid-cols-2 ${resolvedTheme.desktopGridCols} gap-3 sm:gap-4`}>
                      {smartAlternatives.map((alt) => (
                        <ProductCard
                          key={alt.id}
                          product={alt}
                          onOpenDetail={openFullProductPage}
                          onQuickView={setSelectedProduct}
                          onQuickAddFeedback={triggerAddToast}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className={`grid grid-cols-2 ${resolvedTheme.desktopGridCols} gap-3 sm:gap-4`}>
                {filteredProducts.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    onOpenDetail={openFullProductPage}
                    onQuickView={setSelectedProduct}
                    onQuickAddFeedback={triggerAddToast}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          settings.homeSectionOrder.map((sectionKey) => renderSectionByKey(sectionKey))
        )}

        {/* Delivery Information Section (Toggleable in Admin) */}
        {settings.theme.showDeliverySection && (
          <section className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-10">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3
                className={`text-xl font-extrabold text-[#17243e] dark:text-[#eaf0fd] border-r-[5px] ${resolvedTheme.sectionBorder} pr-3`}
              >
                {settings.copy.deliverySectionTitle}
              </h3>
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#69758d] dark:text-[#9aa8c7]">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className={`w-4 h-4 ${resolvedTheme.primaryText}`} />
                  <span>{settings.dailyOrderHours}</span>
                </span>
                {settings.socialLinks.googleMapsUrl && (
                  <a
                    href={settings.socialLinks.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-red-50 dark:bg-red-950/40 text-[#d9273e] font-bold hover:underline"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>موقع المعرض على الخريطة</span>
                  </a>
                )}
              </div>
            </div>

            <div className={`${resolvedTheme.cardRadius} border border-[#d6e2f5] dark:border-[#29365a] bg-gradient-to-l from-[#f5f8ff] via-white to-white dark:from-[#16203a] dark:to-[#121a30] p-5 sm:p-6 shadow-[0_6px_18px_rgba(20,45,90,0.045)]`}>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                <div className="md:col-span-7 space-y-2">
                  <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0b347e] dark:text-blue-300">
                    <Truck className="w-4 h-4 text-[#d9273e] shrink-0" />
                    <span>توصيل مرن وتنسيق مباشر قبل الإتمام</span>
                  </div>
                  <p className="text-sm sm:text-base font-bold text-[#17243e] dark:text-white leading-relaxed">
                    {CUSTOMER_DELIVERY_NOTICE_TEXT}
                  </p>
                </div>
                <div className="md:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#0d1424] p-3 space-y-1">
                    <div className="font-extrabold text-[#0b347e] dark:text-blue-300">عنوانك التفصيلي فقط</div>
                    <div className="text-[#69758d] dark:text-[#9aa8c7] leading-relaxed">
                      أدخل اسمك، رقم هاتفك، العنوان التفصيلي، والعلامة المميزة لتسهيل الوصول إليك.
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#0d1424] p-3 space-y-1">
                    <div className="font-extrabold text-[#0b347e] dark:text-blue-300">الدفع عند الاستلام</div>
                    <div className="text-[#69758d] dark:text-[#9aa8c7] leading-relaxed">
                      يتم إبلاغك بتكلفة التوصيل الفعلية هاتفيًا قبل إتمام عملية التوصيل.
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Verified Store Location & Embedded Google Map */}
            <div className={`mt-5 ${resolvedTheme.cardRadius} border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] overflow-hidden shadow-[0_6px_18px_rgba(20,45,90,0.045)] grid grid-cols-1 lg:grid-cols-12`}>
              <div className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-center gap-3">
                <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#d9273e]">
                  <MapPin className="w-4 h-4 shrink-0" />
                  <span>عنوان معرض طابا على الخريطة</span>
                </div>
                <h4 className="text-lg font-extrabold text-[#17243e] dark:text-white">
                  معرض طابا — {settings.storeLocation || STORE_CONFIRMED_ADDRESS}
                </h4>
                <p className="text-xs sm:text-sm text-[#69758d] dark:text-[#9aa8c7] leading-relaxed">
                  نسعد بزيارتكم في مقر المعرض في {STORE_CONFIRMED_ADDRESS}. مواعيد العمل والطلبات: {settings.dailyOrderHours}.
                </p>
                <div className="text-xs font-bold text-[#17243e] dark:text-slate-200 tabular-nums">
                  الهاتف والواتساب: {settings.whatsappNumber}
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <a
                    href={settings.socialLinks.googleMapsUrl || DEFAULT_GOOGLE_MAPS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#d9273e] hover:bg-[#b81f33] text-white text-xs sm:text-sm font-bold transition-colors"
                  >
                    <MapPin className="w-4 h-4" />
                    <span>فتح الاتجاهات على خرائط Google</span>
                  </a>
                  <a
                    href={`tel:${settings.whatsappNumber}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-[#29365a] text-[#0b347e] dark:text-blue-300 text-xs sm:text-sm font-bold hover:bg-slate-50 dark:hover:bg-[#1c2847]"
                  >
                    <Phone className="w-4 h-4" />
                    <span className="tabular-nums">اتصال: {settings.whatsappNumber}</span>
                  </a>
                </div>
              </div>
              <div className="lg:col-span-7 min-h-[240px] sm:min-h-[270px] bg-slate-100 dark:bg-[#0d1424]">
                <iframe
                  title="خريطة موقع معرض طابا القناطر الخيرية"
                  src={GOOGLE_MAPS_EMBED_URL}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  className="w-full h-full min-h-[240px] sm:min-h-[270px] border-0"
                  allowFullScreen
                />
              </div>
            </div>
          </section>
        )}

        {/* Customer Services & Help Hub (Toggleable in Admin) */}
        {settings.theme.showSupportHub && (
          <section className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-10">
            <h3
              className={`text-xl font-extrabold text-[#17243e] dark:text-[#eaf0fd] border-r-[5px] ${resolvedTheme.sectionBorder} pr-3 mb-4`}
            >
              {settings.copy.supportSectionTitle}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
              <button
                type="button"
                onClick={() => setInfoHubState({ open: true, tab: 'about' })}
                className={`${resolvedTheme.cardRadius} border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] p-4 text-right space-y-2 hover:-translate-y-0.5 transition-all shadow-[0_6px_18px_rgba(20,45,90,0.045)] cursor-pointer`}
              >
                <Info className={`w-6 h-6 ${resolvedTheme.primaryText}`} />
                <div className="text-xs sm:text-sm font-bold">من نحن</div>
                <p className="text-[11px] text-[#69758d] dark:text-[#9aa8c7]">
                  19 عامًا منذ 2007
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTrackingPrefill({ orderNumber: '', phone: '' });
                  setIsTrackingOpen(true);
                }}
                className={`${resolvedTheme.cardRadius} border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] p-4 text-right space-y-2 hover:-translate-y-0.5 transition-all shadow-[0_6px_18px_rgba(20,45,90,0.045)] cursor-pointer`}
              >
                <PackageSearch className={`w-6 h-6 ${resolvedTheme.primaryText}`} />
                <div className="text-xs sm:text-sm font-bold">متابعة وتعديل الطلب</div>
                <p className="text-[11px] text-[#69758d] dark:text-[#9aa8c7]">
                  تتبع بكود الطلب أو تعديله
                </p>
              </button>

              <button
                type="button"
                onClick={() => setInfoHubState({ open: true, tab: 'returns' })}
                className={`${resolvedTheme.cardRadius} border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] p-4 text-right space-y-2 hover:-translate-y-0.5 transition-all shadow-[0_6px_18px_rgba(20,45,90,0.045)] cursor-pointer`}
              >
                <RefreshCw className={`w-6 h-6 ${resolvedTheme.primaryText}`} />
                <div className="text-xs sm:text-sm font-bold">الاستبدال والاسترجاع</div>
                <p className="text-[11px] text-[#69758d] dark:text-[#9aa8c7]">
                  الشروط وتقديم طلب
                </p>
              </button>

              <button
                type="button"
                onClick={() => setInfoHubState({ open: true, tab: 'faq' })}
                className={`${resolvedTheme.cardRadius} border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] p-4 text-right space-y-2 hover:-translate-y-0.5 transition-all shadow-[0_6px_18px_rgba(20,45,90,0.045)] cursor-pointer`}
              >
                <HelpCircle className={`w-6 h-6 ${resolvedTheme.primaryText}`} />
                <div className="text-xs sm:text-sm font-bold">أبرز الأسئلة</div>
                <p className="text-[11px] text-[#69758d] dark:text-[#9aa8c7]">
                  الأسعار والتوصيل والدفع
                </p>
              </button>

              <button
                type="button"
                onClick={() => setInfoHubState({ open: true, tab: 'complaints' })}
                className={`${resolvedTheme.cardRadius} border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] p-4 text-right space-y-2 hover:-translate-y-0.5 transition-all shadow-[0_6px_18px_rgba(20,45,90,0.045)] cursor-pointer`}
              >
                <MessageSquareWarning className="w-6 h-6 text-[#d9273e]" />
                <div className="text-xs sm:text-sm font-bold">الشكاوى والمقترحات</div>
                <p className="text-[11px] text-[#69758d] dark:text-[#9aa8c7]">
                  أرسل ملاحظاتك للإدارة
                </p>
              </button>

              <button
                type="button"
                onClick={() => setInfoHubState({ open: true, tab: 'privacy' })}
                className={`${resolvedTheme.cardRadius} border border-[#e7ecf5] dark:border-[#29365a] bg-white dark:bg-[#16203a] p-4 text-right space-y-2 hover:-translate-y-0.5 transition-all shadow-[0_6px_18px_rgba(20,45,90,0.045)] cursor-pointer`}
              >
                <Shield className={`w-6 h-6 ${resolvedTheme.primaryText}`} />
                <div className="text-xs sm:text-sm font-bold">سياسة الخصوصية</div>
                <p className="text-[11px] text-[#69758d] dark:text-[#9aa8c7]">
                  حماية بيانات العميل
                </p>
              </button>

              <a
                href={buildGeneralWhatsAppUrl(
                  undefined,
                  settings.whatsappNumber,
                  settings.businessHours
                )}
                target="_blank"
                rel="noopener noreferrer"
                className={`${resolvedTheme.cardRadius} border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-right space-y-2 hover:-translate-y-0.5 transition-all shadow-[0_6px_18px_rgba(20,45,90,0.045)]`}
              >
                <MessageCircle className="w-6 h-6 text-[#168b53]" />
                <div className="text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-300">
                  واتساب طابا المباشر
                </div>
                <p className="text-[11px] text-emerald-800/80 dark:text-emerald-400 tabular-nums">
                  {settings.whatsappNumber}
                </p>
              </a>

              <a
                href={`tel:${settings.whatsappNumber}`}
                className={`${resolvedTheme.cardRadius} border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-4 text-right space-y-2 hover:-translate-y-0.5 transition-all shadow-[0_6px_18px_rgba(20,45,90,0.045)]`}
              >
                <Phone className="w-6 h-6 text-[#0b347e] dark:text-blue-300" />
                <div className="text-xs sm:text-sm font-bold text-[#0b347e] dark:text-blue-200">
                  اتصال هاتفي مباشر
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                  {settings.whatsappNumber}
                </p>
              </a>
            </div>
          </section>
        )}
          </>
        )}
      </main>

      <StoreFooter
        onOpenTracking={() => {
          setTrackingPrefill({ orderNumber: '', phone: '' });
          setIsTrackingOpen(true);
        }}
        onOpenInfoHub={(tab) => setInfoHubState({ open: true, tab })}
        onOpenOffersPage={() => setIsOffersOpen(true)}
        onOpenMissingProduct={() =>
          setMissingProductState({ open: true, query: '', mode: 'both' })
        }
        onOpenGuideVideo={() => setIsGuideVideoOpen(true)}
        onOpenSiteFeedback={() => setIsSiteFeedbackOpen(true)}
      />

      <Suspense fallback={null}>
        {selectedProduct && (
          <ProductDetailModal
            product={selectedProduct}
            onClose={() => setSelectedProduct(null)}
            onOpenCart={() => setIsCartOpen(true)}
            onOpenFullPage={openFullProductPage}
          />
        )}

        {isCartOpen && (
          <CartDrawer
            isOpen={isCartOpen}
            onClose={() => setIsCartOpen(false)}
            onOpenTrackingWithOrder={(orderNumber, phone, trackingSecret) => {
              setTrackingPrefill({ orderNumber, phone, trackingSecret });
              setIsTrackingOpen(true);
            }}
          />
        )}

        {isFavoritesOpen && (
          <FavoritesDrawer
            isOpen={isFavoritesOpen}
            onClose={() => setIsFavoritesOpen(false)}
            onSelectProduct={openFullProductPage}
          />
        )}

        {isTrackingOpen && (
          <OrderTrackingModal
            isOpen={isTrackingOpen}
            initialOrderNumber={trackingPrefill.orderNumber}
            initialPhone={trackingPrefill.phone}
            initialTrackingSecret={trackingPrefill.trackingSecret}
            onClose={() => setIsTrackingOpen(false)}
            onOpenCart={() => setIsCartOpen(true)}
            onOpenReturnForm={(ordNum, ph) =>
              setInfoHubState({ open: true, tab: 'returns', orderNum: ordNum, phone: ph })
            }
          />
        )}

        {infoHubState.open && (
          <InfoHubModal
            isOpen={infoHubState.open}
            initialTab={infoHubState.tab}
            prefillOrderNumber={infoHubState.orderNum}
            prefillPhone={infoHubState.phone}
            onClose={() => setInfoHubState((prev) => ({ ...prev, open: false }))}
          />
        )}

        {isOffersOpen && (
          <OffersModal
            isOpen={isOffersOpen}
            onClose={() => setIsOffersOpen(false)}
            onOpenProduct={openFullProductPage}
            onQuickAddFeedback={triggerAddToast}
          />
        )}

        {missingProductState.open && (
          <MissingProductModal
            isOpen={missingProductState.open}
            initialQuery={missingProductState.query}
            initialMode={missingProductState.mode}
            onClose={() => setMissingProductState((prev) => ({ ...prev, open: false }))}
          />
        )}

        {isGuideVideoOpen && (
          <GuideVideoModal
            isOpen={isGuideVideoOpen}
            onClose={() => setIsGuideVideoOpen(false)}
            onStartShopping={() => {
              catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            onOpenTracking={() => {
              setTrackingPrefill({ orderNumber: '', phone: '' });
              setIsTrackingOpen(true);
            }}
            onOpenMissingProduct={() =>
              setMissingProductState({ open: true, query: '', mode: 'both' })
            }
          />
        )}

        {isSiteFeedbackOpen && (
          <SiteFeedbackModal
            isOpen={isSiteFeedbackOpen}
            onClose={() => setIsSiteFeedbackOpen(false)}
          />
        )}
      </Suspense>

      {/* Live Toast Feedback when adding products to Cart */}
      <AnimatePresence>
        {toastProduct && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-4 z-40 max-w-xs sm:max-w-sm rounded-2xl bg-[#0b347e] text-white px-4 py-3 shadow-2xl border border-white/15 flex items-center justify-between gap-3 no-print"
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              <span className="text-xs font-semibold truncate">تمت إضافة «{toastProduct}» للسلة</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setToastProduct(null);
                setIsCartOpen(true);
              }}
              className="text-xs font-extrabold text-amber-300 hover:underline shrink-0 cursor-pointer"
            >
              عرض السلة
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Scroll-to-Top & Direct Quick WhatsApp Order Controls */}
      <div className="fixed bottom-5 left-4 z-40 flex flex-col items-end gap-2.5 no-print">
        {showScrollTop && (
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            aria-label="العودة لأعلى الصفحة"
            className="w-11 h-11 rounded-full bg-[#0b347e] hover:bg-[#1554b9] text-white shadow-lg border border-white/25 flex items-center justify-center transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer"
          >
            <ArrowUp className="w-5 h-5" />
          </button>
        )}

        <a
          href={buildGeneralWhatsAppUrl(
            'السلام عليكم، أرغب في عمل طلب سريع من معرض طابا.',
            settings.whatsappNumber,
            settings.businessHours
          )}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="الطلب السريع عبر واتساب"
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#168b53] hover:bg-[#137445] text-white shadow-xl border border-white/20 text-xs sm:text-sm font-extrabold transition-transform duration-200 hover:-translate-y-0.5"
        >
          <MessageCircle className="w-5 h-5 shrink-0" />
          <span className="hidden sm:inline">الطلب السريع واتساب</span>
        </a>
      </div>
    </div>
  );
};
