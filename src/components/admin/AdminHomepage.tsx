import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  FileText,
  ImagePlus,
  Layout,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Sliders,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useTaba } from '../../context/TabaContext';
import { INITIAL_BANNERS, INITIAL_SETTINGS } from '../../data/tabaSeed';
import {
  Banner,
  BannerDesktopLayout,
  BannerDisplayMode,
  BannerImagePosition,
  BannerMobileImageRatio,
  BannerOverlayMode,
  SiteThemePreset,
} from '../../types/taba';
import {
  formatBytes,
  isSafeBannerImageUrl,
  uploadImageWithFallback,
  validateBannerMediaSize,
} from '../../utils/imageProcessor';
import {
  clampBannerDurationSec,
  MAX_BANNER_DURATION_SEC,
  MIN_BANNER_DURATION_SEC,
} from '../../utils/productCategory';
import { BrandLogo } from '../BrandLogo';
import { SPLASH_SEEN_KEY } from '../storefront/SplashOverlay';

const COLOR_PRESETS: Array<{
  id: SiteThemePreset;
  label: string;
  desc: string;
  primarySwatch: string;
  accentSwatch: string;
}> = [
  {
    id: 'royal-blue',
    label: 'أزرق طابا الملكي',
    desc: 'الهوية الرسمية: أزرق ملكي + أبيض + أحمر مساعد',
    primarySwatch: 'bg-[#0b347e]',
    accentSwatch: 'bg-[#d9273e]',
  },
  {
    id: 'deep-navy',
    label: 'كحلي داكن فاخر',
    desc: 'أزرق ليلي عميق بلمسة عصرية هادئة',
    primarySwatch: 'bg-[#081c45]',
    accentSwatch: 'bg-[#1554b9]',
  },
  {
    id: 'ocean-blue',
    label: 'أزرق سماوي مشرق',
    desc: 'درجات أزرق زاهية وخلفية ناصعة خفيفة',
    primarySwatch: 'bg-[#1554b9]',
    accentSwatch: 'bg-[#2563eb]',
  },
  {
    id: 'crimson-blue',
    label: 'طابا أزرق وقرمزي',
    desc: 'إبراز العروض باللون الأحمر القرمزي مع الأزرق',
    primarySwatch: 'bg-[#0b347e]',
    accentSwatch: 'bg-[#b81f33]',
  },
  {
    id: 'black-white',
    label: 'أبيض وأسود كلاسيك',
    desc: 'تصميم هادئ وعصري بالأسود والأبيض فقط',
    primarySwatch: 'bg-neutral-950',
    accentSwatch: 'bg-white border border-slate-300',
  },
];

export const AdminHomepage: React.FC = () => {
  const {
    banners,
    categories,
    products,
    settings,
    saveBanner,
    addBanner,
    deleteBanner,
    moveBanner,
    renewBannerOfferThreeDays,
    moveCategory,
    saveProduct,
    updateSettings,
    setCurrentView,
  } = useTaba();

  const [subTab, setSubTab] = useState<'theme' | 'copy' | 'banners' | 'layout'>('theme');

  const sortedBanners = [...banners].sort((a, b) => a.sortOrder - b.sortOrder);
  const sortedCategories = [...categories].sort((a, b) => a.sortOrder - b.sortOrder);
  const [editingBanner, setEditingBanner] = useState<Banner | null>(null);
  const [showNewBannerForm, setShowNewBannerForm] = useState(false);
  const [durationDrafts, setDurationDrafts] = useState<Record<string, number>>({});
  const [busyBannerId, setBusyBannerId] = useState<string | null>(null);
  const [uploadingBannerSlot, setUploadingBannerSlot] = useState<'desktop' | 'mobile' | null>(null);
  const [confirmDeleteBannerId, setConfirmDeleteBannerId] = useState<string | null>(null);
  const [bannerFeedback, setBannerFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // New Banner Form state
  const [newTitle, setNewTitle] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newBadge, setNewBadge] = useState('');
  const [newCta, setNewCta] = useState('تسوق الآن');
  const [newDuration, setNewDuration] = useState(5);
  const [newTone, setNewTone] = useState<Banner['themeTone']>('blue');
  const [newTargetCat, setNewTargetCat] = useState('');
  const [newIsOffer, setNewIsOffer] = useState(false);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await uploadImageWithFallback(file, 'branding');
    updateSettings({ brandLogoUrl: res.url });
  };

  const handleBannerImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingBanner) return;
    setUploadingBannerSlot('desktop');
    setBannerFeedback(null);
    try {
      const res = await uploadImageWithFallback(file, 'banners', { variant: 'desktop' });
      setEditingBanner((prev) => (prev ? { ...prev, imageUrl: res.url } : prev));
      setBannerFeedback({
        ok: true,
        text: `تم تجهيز صورة الكمبيوتر (${formatBytes(res.url.length)}) — اضغط «حفظ التعديلات» لتطبيقها.`,
      });
    } catch {
      setBannerFeedback({ ok: false, text: 'تعذر معالجة صورة الكمبيوتر. جرّب ملفًا آخر.' });
    } finally {
      setUploadingBannerSlot(null);
      e.target.value = '';
    }
  };

  const handleBannerMobileImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingBanner) return;
    setUploadingBannerSlot('mobile');
    setBannerFeedback(null);
    try {
      const res = await uploadImageWithFallback(file, 'banners', { variant: 'mobile' });
      setEditingBanner((prev) => (prev ? { ...prev, mobileImageUrl: res.url } : prev));
      setBannerFeedback({
        ok: true,
        text: `تم تجهيز صورة الموبايل (${formatBytes(res.url.length)}) — اضغط «حفظ التعديلات» لتطبيقها.`,
      });
    } catch {
      setBannerFeedback({ ok: false, text: 'تعذر معالجة صورة الموبايل. جرّب ملفًا آخر.' });
    } finally {
      setUploadingBannerSlot(null);
      e.target.value = '';
    }
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBanner) return;
    const sizeCheck = validateBannerMediaSize(editingBanner.imageUrl, editingBanner.mobileImageUrl);
    if (!sizeCheck.ok) {
      setBannerFeedback({
        ok: false,
        text: sizeCheck.error ?? 'حجم صور البانر يتجاوز الحد الآمن للحفظ.',
      });
      return;
    }
    setBusyBannerId(editingBanner.id);
    setBannerFeedback(null);
    const safeBanner: Banner = {
      ...editingBanner,
      slideDurationSec: clampBannerDurationSec(editingBanner.slideDurationSec, 5),
    };
    try {
      const res = await saveBanner(safeBanner);
      if (!res.ok) {
        setBannerFeedback({ ok: false, text: res.error ?? 'تعذر حفظ تعديلات البانر.' });
        return;
      }
      setDurationDrafts((prev) => ({ ...prev, [safeBanner.id]: safeBanner.slideDurationSec }));
      setBannerFeedback({
        ok: true,
        text: `تم حفظ البانر «${safeBanner.title}» بمدة ظهور ${safeBanner.slideDurationSec} ثانية.`,
      });
      setEditingBanner(null);
    } finally {
      setBusyBannerId(null);
    }
  };

  const handleQuickDurationSave = async (banner: Banner) => {
    const nextSec = clampBannerDurationSec(
      durationDrafts[banner.id] ?? banner.slideDurationSec,
      5
    );
    setBusyBannerId(banner.id);
    setBannerFeedback(null);
    try {
      const res = await saveBanner({ ...banner, slideDurationSec: nextSec });
      if (!res.ok) {
        setBannerFeedback({ ok: false, text: res.error ?? 'تعذر تحديث مدة البانر.' });
        return;
      }
      setDurationDrafts((prev) => ({ ...prev, [banner.id]: nextSec }));
      setBannerFeedback({
        ok: true,
        text: `تم تحديث مدة ظهور بانر «${banner.title}» إلى ${nextSec} ثوانٍ بنجاح.`,
      });
    } finally {
      setBusyBannerId(null);
    }
  };

  const handleAddBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setBannerFeedback(null);
    const nowIso = new Date().toISOString();
    const expiryIso = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const safeDuration = clampBannerDurationSec(newDuration, 5);
    const res = await addBanner({
      title: newTitle.trim(),
      subtitle: newSubtitle.trim(),
      badgeText: newBadge.trim() || undefined,
      ctaText: newCta.trim() || 'تسوق الآن',
      targetCategoryId: newTargetCat || undefined,
      slideDurationSec: safeDuration,
      isOfferBanner: newIsOffer,
      offerStartsAt: newIsOffer ? nowIso : undefined,
      offerExpiresAt: newIsOffer ? expiryIso : undefined,
      isActive: true,
      themeTone: newTone,
      showBrandBadge: false,
      overlayMode: 'none',
      desktopLayout: 'overlay-right',
      imagePosition: 'left',
      mobileImageRatio: 'auto',
    });
    if (!res.ok) {
      setBannerFeedback({ ok: false, text: res.error ?? 'تعذر إضافة البانر.' });
      return;
    }
    setBannerFeedback({
      ok: true,
      text: `تمت إضافة البانر «${newTitle.trim()}» بمدة ظهور ${safeDuration} ثوانٍ.`,
    });
    setNewTitle('');
    setNewSubtitle('');
    setNewBadge('');
    setNewDuration(5);
    setShowNewBannerForm(false);
  };

  const moveHomeSection = (index: number, dir: -1 | 1) => {
    const next = [...settings.homeSectionOrder];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    const tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    updateSettings({ homeSectionOrder: next });
  };

  const handlePreviewSplashOnStore = () => {
    try {
      sessionStorage.removeItem(SPLASH_SEEN_KEY);
    } catch {
      // Ignore storage errors
    }
    setCurrentView('store');
    window.setTimeout(() => {
      window.dispatchEvent(new Event('taba-open-splash'));
    }, 80);
  };

  const sectionLabels: Record<'newest' | 'mostRequested' | 'featured', string> = {
    newest: 'أحدث المنتجات',
    mostRequested: 'الأكثر طلبًا',
    featured: 'ترشيحات طابا',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            تخصيص شكل الموقع والصفحة الرئيسية والبانرات
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            تحكم كامل في ألوان المتجر، شكل الهيدر والكروت، شاشة الترحيب الأنيميشن، نصوص «من نحن»، البانرات، وترتيب الأقسام.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCurrentView('store')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:border-[#1D4ED8] text-xs sm:text-sm font-bold text-slate-800 cursor-pointer"
        >
          <Eye className="w-4 h-4 text-[#1D4ED8]" />
          <span>معاينة المتجر الآن</span>
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('theme')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
            subTab === 'theme'
              ? 'bg-[#1D4ED8] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Palette className="w-4 h-4" />
          <span>الشكل واللوجو وإظهار العناصر</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('copy')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
            subTab === 'copy'
              ? 'bg-[#1D4ED8] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>كل نصوص الموقع والروابط</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('banners')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
            subTab === 'banners'
              ? 'bg-[#1D4ED8] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <ImagePlus className="w-4 h-4" />
          <span>البانرات الإعلانية ({banners.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('layout')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
            subTab === 'layout'
              ? 'bg-[#1D4ED8] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Layout className="w-4 h-4" />
          <span>ترتيب الأقسام والترشيحات</span>
        </button>
      </div>

      {/* TAB 1: SITE THEME, LOGO, VISIBILITY & STORE RULES */}
      {subTab === 'theme' && (
        <div className="space-y-6">
          {/* 1. Colors Palette & Logo */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">1. ألوان الموقع واللوجو الرسمي</h3>
              <button
                type="button"
                onClick={() =>
                  updateSettings({
                    theme: INITIAL_SETTINGS.theme,
                    brandLogoUrl: INITIAL_SETTINGS.brandLogoUrl,
                  })
                }
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#1D4ED8] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة الشكل واللوجو الافتراضي</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {COLOR_PRESETS.map((preset) => {
                const active = settings.theme.colorPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      updateSettings({
                        theme: { ...settings.theme, colorPreset: preset.id },
                      })
                    }
                    className={`rounded-xl border p-3.5 text-right space-y-2 transition-all cursor-pointer ${
                      active
                        ? 'border-[#1D4ED8] bg-blue-50/70 ring-1 ring-[#1D4ED8]'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`w-6 h-6 rounded-md ${preset.primarySwatch}`} />
                      <span className={`w-6 h-6 rounded-md ${preset.accentSwatch}`} />
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-slate-900">
                      {preset.label}
                    </div>
                    <div className="text-[11px] text-slate-500 leading-relaxed">{preset.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Brand Logo Manager */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
                  <BrandLogo
                    src={settings.brandLogoUrl || INITIAL_SETTINGS.brandLogoUrl}
                    alt="لوجو معرض طابا"
                    className="h-12 w-auto object-contain"
                  />
                </div>
                <div>
                  <div className="text-xs sm:text-sm font-bold text-slate-900">
                    شعار الموقع (اللوجو)
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    يظهر في شاشة الترحيب والهيدر والفوتر ولوحة الإدارة. يمكنك رفعه بصيغة WebP أو استعادة شعار طابا الأصلي.
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:border-[#1D4ED8] text-xs font-bold text-slate-800 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  <span>تغيير اللوجو (رفع صورة)</span>
                  <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                </label>
                {settings.brandLogoUrl !== INITIAL_SETTINGS.brandLogoUrl && (
                  <button
                    type="button"
                    onClick={() => updateSettings({ brandLogoUrl: INITIAL_SETTINGS.brandLogoUrl })}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:text-[#1D4ED8] cursor-pointer"
                  >
                    استعادة اللوجو الرسمي لطابا
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 2. Header, Corners & Product Grid */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              2. شكل الهيدر وحواف الكروت وتوزيع المنتجات
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  تصميم الهيدر واللوجو
                </label>
                <select
                  value={settings.theme.headerStyle}
                  onChange={(e) =>
                    updateSettings({
                      theme: {
                        ...settings.theme,
                        headerStyle: e.target.value as 'curved-arch' | 'compact-bar',
                      },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="curved-arch">لوجو مقوّس متدلٍ بالمنتصف (الكلاسيكي)</option>
                  <option value="compact-bar">إطار مدمج أنيق بالمنتصف</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  انحناء حواف الكروت والأزرار
                </label>
                <select
                  value={settings.theme.cardRadius}
                  onChange={(e) =>
                    updateSettings({
                      theme: {
                        ...settings.theme,
                        cardRadius: e.target.value as 'soft' | 'rounded' | 'sharp',
                      },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="soft">حواف ناعمة متوازنة (افتراضي)</option>
                  <option value="rounded">حواف دائرية عصرية</option>
                  <option value="sharp">حواف كلاسيكية حادة</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  عدد المنتجات في الصف (كمبيوتر)
                </label>
                <select
                  value={settings.theme.desktopColumns}
                  onChange={(e) =>
                    updateSettings({
                      theme: {
                        ...settings.theme,
                        desktopColumns: Number(e.target.value) as 3 | 4 | 5,
                      },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums"
                >
                  <option value={3}>3 منتجات في الصف (كبير وواضح)</option>
                  <option value={4}>4 منتجات في الصف (متوازن - افتراضي)</option>
                  <option value={5}>5 منتجات في الصف (مكثف)</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                نظام عرض صفحات البانرات الإعلانية في الصفحة الرئيسية
              </label>
              <select
                value={settings.theme.bannerDisplayMode ?? 'carousel-only'}
                onChange={(e) =>
                  updateSettings({
                    theme: {
                      ...settings.theme,
                      bannerDisplayMode: e.target.value as BannerDisplayMode,
                    },
                  })
                }
                className="w-full md:max-w-md rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="carousel-only">صفحة متقلبة واحدة (تقليب بين كل البانرات المفعّلة بالأسهم والسحب)</option>
                <option value="single-banner">بنر واحد ثابت بدون تقليب (أول بنر مفعّل فقط)</option>
                <option value="three-blocks">البانر الرئيسي + بنرين جانبيين أسفله (3 بلوكات)</option>
              </select>
            </div>
          </div>

          {/* 3. Full Element & Section Visibility Matrix */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#1D4ED8]" />
              <span>3. إظهار أو إخفاء كل أجزاء وأزرار الموقع</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                { key: 'showTopNoticeBar' as const, label: 'الشريط العلوي الإعلاني' },
                { key: 'showHeaderSocials' as const, label: 'شريط السوشيال والموقع أعلى الهيدر' },
                { key: 'showSearchBar' as const, label: 'شريط البحث في الهيدر' },
                { key: 'showBanners' as const, label: 'قسم البانرات الإعلانية' },
                { key: 'showCategoriesStrip' as const, label: 'شريط كروت الأقسام بالرئيسية' },
                { key: 'showSpecialOffersTile' as const, label: 'مربع «عروض خاصة» بالأقسام' },
                { key: 'showNewestSection' as const, label: 'قسم «أحدث المنتجات»' },
                { key: 'showMostRequestedSection' as const, label: 'قسم «الأكثر طلبًا»' },
                { key: 'showFeaturedSection' as const, label: 'قسم «ترشيحات طابا»' },
                { key: 'showDeliverySection' as const, label: 'قسم «معلومات التوصيل والمناطق»' },
                { key: 'showSupportHub' as const, label: 'بطاقات «خدمات العملاء» أسفل الموقع' },
                { key: 'showFavoritesButton' as const, label: 'زر «المفضلة» في الهيدر' },
                { key: 'showCartButton' as const, label: 'زر «السلة» في الهيدر' },
                { key: 'showDarkModeToggle' as const, label: 'خيار التبديل بين الوضع المسائي والصباحي' },
                { key: 'showAdminLinkToCustomers' as const, label: 'رابط «لوحة الإدارة» في الواجهة للعملاء' },
                { key: 'showPricesOnStore' as const, label: 'إظهار أسعار المنتجات وحساب التوتال للعملاء' },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2.5 rounded-lg border border-slate-200 p-3 text-xs font-semibold text-slate-800 cursor-pointer hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={settings.theme[item.key]}
                    onChange={(e) =>
                      updateSettings({
                        theme: { ...settings.theme, [item.key]: e.target.checked },
                      })
                    }
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* 4. Storefront Customer Permissions & Rules */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              4. صلاحيات وقواعد تفاعل العملاء على الموقع
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.allowCustomerOrderEdit}
                  onChange={(e) => updateSettings({ allowCustomerOrderEdit: e.target.checked })}
                  className="mt-0.5"
                />
                <span>السماح للعميل بتعديل الطلب قبل التجهيز</span>
              </label>

              <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.allowCustomerOrderCancel}
                  onChange={(e) => updateSettings({ allowCustomerOrderCancel: e.target.checked })}
                  className="mt-0.5"
                />
                <span>السماح للعميل بإلغاء الطلب قبل التجهيز</span>
              </label>

              <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.allowProductReviews}
                  onChange={(e) => updateSettings({ allowProductReviews: e.target.checked })}
                  className="mt-0.5"
                />
                <span>تفعيل تقييمات العملاء على المنتجات</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ALL SITE COPY, SPLASH, ABOUT & LINKS */}
      {subTab === 'copy' && (
        <div className="space-y-6">
          {/* 1. Storefront Copy Texts A-Z */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                1. تحرير كل نصوص وعناوين واجهة المتجر
              </h3>
              <button
                type="button"
                onClick={() =>
                  updateSettings({
                    copy: INITIAL_SETTINGS.copy,
                    storeTagline: INITIAL_SETTINGS.storeTagline,
                    storeLocation: INITIAL_SETTINGS.storeLocation,
                    splashTitle: INITIAL_SETTINGS.splashTitle,
                    splashSubtitle: INITIAL_SETTINGS.splashSubtitle,
                    splashButtonText: INITIAL_SETTINGS.splashButtonText,
                  })
                }
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#1D4ED8] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة النصوص الافتراضية</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  نص الشريط العلوي الإعلاني
                </label>
                <input
                  type="text"
                  value={settings.theme.topNoticeText}
                  onChange={(e) =>
                    updateSettings({
                      theme: { ...settings.theme, topNoticeText: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  شعار الهيدر (مثال: طابا ... دايمًا الأقرب ليك)
                </label>
                <input
                  type="text"
                  value={settings.copy.headerMotto}
                  onChange={(e) =>
                    updateSettings({ copy: { ...settings.copy, headerMotto: e.target.value } })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  مقر المعرض (مثال: القناطر الخيرية)
                </label>
                <input
                  type="text"
                  value={settings.storeLocation}
                  onChange={(e) => updateSettings({ storeLocation: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الجملة التعريفية الرئيسية أسفل البانرات
                </label>
                <input
                  type="text"
                  value={settings.storeTagline}
                  onChange={(e) => updateSettings({ storeTagline: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  نص مربع البحث (Placeholder)
                </label>
                <input
                  type="text"
                  value={settings.copy.searchPlaceholder}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, searchPlaceholder: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عنوان قسم الأقسام
                </label>
                <input
                  type="text"
                  value={settings.copy.categoriesSectionTitle}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, categoriesSectionTitle: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تسمية زر «الكل»
                </label>
                <input
                  type="text"
                  value={settings.copy.allCategoryLabel}
                  onChange={(e) =>
                    updateSettings({ copy: { ...settings.copy, allCategoryLabel: e.target.value } })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تسمية مربع «عروض خاصة»
                </label>
                <input
                  type="text"
                  value={settings.copy.specialOffersTileLabel}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, specialOffersTileLabel: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عنوان قسم «أحدث المنتجات»
                </label>
                <input
                  type="text"
                  value={settings.copy.newestSectionTitle}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, newestSectionTitle: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عنوان قسم «الأكثر طلبًا»
                </label>
                <input
                  type="text"
                  value={settings.copy.mostRequestedSectionTitle}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, mostRequestedSectionTitle: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عنوان قسم «ترشيحات طابا»
                </label>
                <input
                  type="text"
                  value={settings.copy.featuredSectionTitle}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, featuredSectionTitle: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عنوان قسم «معلومات التوصيل»
                </label>
                <input
                  type="text"
                  value={settings.copy.deliverySectionTitle}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, deliverySectionTitle: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عنوان قسم «خدمات العملاء»
                </label>
                <input
                  type="text"
                  value={settings.copy.supportSectionTitle}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, supportSectionTitle: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  شعار الفوتر (مثال: طابا ... دايمًا معاك)
                </label>
                <input
                  type="text"
                  value={settings.copy.footerMotto}
                  onChange={(e) =>
                    updateSettings({ copy: { ...settings.copy, footerMotto: e.target.value } })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div className="md:col-span-2 lg:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  نص حقوق الملكية بالفوتر
                </label>
                <input
                  type="text"
                  value={settings.copy.copyrightText}
                  onChange={(e) =>
                    updateSettings({ copy: { ...settings.copy, copyrightText: e.target.value } })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div className="md:col-span-2 lg:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رسالة التنبيه داخل السلة (إخفاء الأسعار والمراجعة بالواتساب)
                </label>
                <input
                  type="text"
                  value={settings.copy.cartNoticeText}
                  onChange={(e) =>
                    updateSettings({ copy: { ...settings.copy, cartNoticeText: e.target.value } })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عنوان رسالة تأكيد استلام الطلب
                </label>
                <input
                  type="text"
                  value={settings.copy.orderSuccessTitle}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, orderSuccessTitle: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  نص زر واتساب للاستفسار عن توتال الطلب
                </label>
                <input
                  type="text"
                  value={settings.copy.orderWhatsappCtaText}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, orderWhatsappCtaText: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رسالة التحقق والاتصال بالعميل بعد الطلب
                </label>
                <input
                  type="text"
                  value={settings.copy.orderSuccessSubtitle}
                  onChange={(e) =>
                    updateSettings({
                      copy: { ...settings.copy, orderSuccessSubtitle: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                />
              </div>
            </div>
          </div>

          {/* 2. Animated Splash Screen Customization */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <h3 className="text-sm font-bold text-slate-900">
                  2. شاشة الترحيب الأنيميشن عند الدخول (19 سنة)
                </h3>
              </div>
              <button
                type="button"
                onClick={handlePreviewSplashOnStore}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0b347e] text-white text-xs font-bold cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>معاينة شاشة الترحيب الآن</span>
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.splashEnabled}
                onChange={(e) => updateSettings({ splashEnabled: e.target.checked })}
              />
              <span>تفعيل شاشة الترحيب باللوجو في المنتصف والأنيميشن عند فتح الموقع</span>
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  كلمة الشكر الرئيسية
                </label>
                <input
                  type="text"
                  value={settings.splashTitle}
                  onChange={(e) => updateSettings({ splashTitle: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  نص زر الدخول للموقع
                </label>
                <input
                  type="text"
                  value={settings.splashButtonText}
                  onChange={(e) => updateSettings({ splashButtonText: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الرسالة الترحيبية (الذكرى الـ 19 منذ 2007)
                </label>
                <input
                  type="text"
                  value={settings.splashSubtitle}
                  onChange={(e) => updateSettings({ splashSubtitle: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* 3. About Us & Links */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              3. محتوى «من نحن» ورابط الموقع والسوشيال في قائمة التلات شرط
            </h3>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                نص «من نحن» (كل سطر فقرة)
              </label>
              <textarea
                rows={4}
                value={settings.aboutUsText}
                onChange={(e) => updateSettings({ aboutUsText: e.target.value })}
                className="w-full rounded-lg border border-slate-200 p-3 text-xs leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رابط موقعنا الرسمي (اتركه فارغًا لاستخدام الرابط الحالي)
                </label>
                <input
                  type="url"
                  value={settings.socialLinks.websiteUrl}
                  onChange={(e) =>
                    updateSettings({
                      socialLinks: { ...settings.socialLinks, websiteUrl: e.target.value },
                    })
                  }
                  placeholder="https://taba-store.com"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رابط فيسبوك</label>
                <input
                  type="url"
                  value={settings.socialLinks.facebookUrl}
                  onChange={(e) =>
                    updateSettings({
                      socialLinks: { ...settings.socialLinks, facebookUrl: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رابط إنستجرام</label>
                <input
                  type="url"
                  value={settings.socialLinks.instagramUrl}
                  onChange={(e) =>
                    updateSettings({
                      socialLinks: { ...settings.socialLinks, instagramUrl: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رابط تيك توك</label>
                <input
                  type="url"
                  value={settings.socialLinks.tiktokUrl}
                  onChange={(e) =>
                    updateSettings({
                      socialLinks: { ...settings.socialLinks, tiktokUrl: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رابط الموقع الجغرافي (خرائط جوجل)
                </label>
                <input
                  type="url"
                  value={settings.socialLinks.googleMapsUrl}
                  onChange={(e) =>
                    updateSettings({
                      socialLinks: { ...settings.socialLinks, googleMapsUrl: e.target.value },
                    })
                  }
                  placeholder="https://maps.app.goo.gl/..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BANNERS MANAGEMENT */}
      {subTab === 'banners' && (
        <div className="space-y-4">
          {/* Banner Display Mode Controller */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  طريقة عرض صفحات البانرات للزوار
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  اختر بين عرض عدة صفحات بانر يتنقل العميل بينها، أو صفحة بانر واحدة ثابتة، أو النظام الثلاثي الكلاسيكي.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-white border border-blue-200 text-[11px] font-bold text-[#1D4ED8] tabular-nums">
                المفعّل حاليًا: {sortedBanners.filter((b) => b.isActive).length} بانر
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    id: 'carousel-only' as const,
                    title: 'صفحات متقلبة (عدة صفحات)',
                    desc: 'يظهر بانر رئيسي واحد كبير يقلّب الزائر فيه بين كل البانرات المفعّلة بالأسهم والنقاط والسحب.',
                  },
                  {
                    id: 'single-banner' as const,
                    title: 'صفحة بانر واحدة فقط',
                    desc: 'يعرض أول بانر مفعّل فقط بشكل ثابت ومرتب دون تقليب أو بانرات إضافية.',
                  },
                  {
                    id: 'three-blocks' as const,
                    title: 'بانر رئيسي + بانرين أسفله',
                    desc: 'شريحة علوية متقلبة + آخر بانرين مفعّلين جنبًا إلى جنب أسفلها (3 بلوكات).',
                  },
                ] as const
              ).map((opt) => {
                const currentMode = settings.theme.bannerDisplayMode ?? 'carousel-only';
                const selected = currentMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateSettings({
                        theme: {
                          ...settings.theme,
                          bannerDisplayMode: opt.id,
                        },
                      })
                    }
                    className={`rounded-xl border p-3 text-right transition-all cursor-pointer ${
                      selected
                        ? 'border-[#1D4ED8] bg-white ring-2 ring-[#1D4ED8]/30 shadow-xs'
                        : 'border-slate-200 bg-white/70 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                        {opt.title}
                      </span>
                      <span
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          selected ? 'border-[#1D4ED8] bg-[#1D4ED8]' : 'border-slate-300'
                        }`}
                      >
                        {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              يمكنك إضافة أي عدد من البانرات وترتيبها بالأسهم أو إيقاف وتفعيل أي بانر في أي وقت.
            </p>
            <button
              type="button"
              onClick={() => setShowNewBannerForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة بانر جديد</span>
            </button>
          </div>

          {showNewBannerForm && (
            <form
              onSubmit={handleAddBanner}
              className="rounded-xl border border-blue-200 bg-blue-50/40 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">إنشاء بانر إعلاني جديد</h3>
                <button
                  type="button"
                  onClick={() => setShowNewBannerForm(false)}
                  className="text-xs text-slate-600 hover:underline cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="العنوان الرئيسي للبانر *"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  value={newBadge}
                  onChange={(e) => setNewBadge(e.target.value)}
                  placeholder="شارة صغيرة أعلى العنوان (اختياري)"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  value={newSubtitle}
                  onChange={(e) => setNewSubtitle(e.target.value)}
                  placeholder="النص التوضيحي الفرعي"
                  className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  value={newCta}
                  onChange={(e) => setNewCta(e.target.value)}
                  placeholder="نص زر الإجراء"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                />
                <select
                  value={newTone}
                  onChange={(e) => setNewTone(e.target.value as Banner['themeTone'])}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="blue">لون أزرق طابا</option>
                  <option value="navy">لون كحلي داكن</option>
                  <option value="slate">لون أزرق فاتح</option>
                  <option value="crimson">لون أحمر عروض</option>
                </select>
                <select
                  value={newTargetCat}
                  onChange={(e) => setNewTargetCat(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="">توجيه إلى: كل المنتجات</option>
                  {sortedCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      توجيه إلى قسم: {c.name}
                    </option>
                  ))}
                </select>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    مدة ظهور البانر (بالثواني: {MIN_BANNER_DURATION_SEC}–{MAX_BANNER_DURATION_SEC})
                  </label>
                  <input
                    type="number"
                    min={MIN_BANNER_DURATION_SEC}
                    max={MAX_BANNER_DURATION_SEC}
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                    placeholder="مثال: 5"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsOffer}
                  onChange={(e) => setNewIsOffer(e.target.checked)}
                />
                <span>بانر عرض مؤقت ينتهي تلقائيًا بعد 3 أيام</span>
              </label>
              <div>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  حفظ وإضافة البانر
                </button>
              </div>
            </form>
          )}

          {bannerFeedback && (
            <div
              role="status"
              className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                bannerFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-[#DC2626]'
              }`}
            >
              {bannerFeedback.text}
            </div>
          )}

          <div className="space-y-3">
            {sortedBanners.map((b, idx) => (
              <div
                key={b.id}
                className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 max-w-xl">
                  {b.imageUrl && (
                    <img
                      src={b.imageUrl}
                      alt={b.title}
                      className="w-24 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-bold text-slate-900 tabular-nums">#{idx + 1}</span>
                      <span>·</span>
                      <span>مدة الظهور: {b.slideDurationSec} ثوانٍ</span>
                      <span>·</span>
                      <span>{b.isActive ? 'مفعل' : 'متوقف'}</span>
                      <span>·</span>
                      <span className={b.mobileImageUrl ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                        {b.mobileImageUrl ? 'صورة موبايل مستقلة' : 'موبايل: نفس صورة الكمبيوتر'}
                      </span>
                      {b.isOfferBanner && (
                        <>
                          <span>·</span>
                          <span className="text-[#DC2626] font-semibold">
                            عرض 3 أيام (ينتهي{' '}
                            {b.offerExpiresAt
                              ? new Date(b.offerExpiresAt).toLocaleDateString('ar-EG')
                              : '—'}
                            )
                          </span>
                        </>
                      )}
                    </div>
                    <div className="text-sm font-bold text-slate-900">{b.title}</div>
                    <div className="text-xs text-slate-600">{b.subtitle}</div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                      <span>
                        التخطيط:{' '}
                        {b.desktopLayout === 'split-right'
                          ? 'مقسوم (نص يمين + صورة يسار)'
                          : b.desktopLayout === 'below'
                            ? 'النص أسفل الصورة'
                            : b.desktopLayout === 'image-only'
                              ? 'صورة فقط'
                              : 'نص في المساحة اليمنى'}
                      </span>
                      <span>·</span>
                      <span>
                        الطبقة خلف النص:{' '}
                        {b.overlayMode === 'subtle'
                          ? 'خفيفة'
                          : b.overlayMode === 'medium'
                            ? 'متوسطة'
                            : b.overlayMode === 'strong'
                              ? 'قوية'
                              : 'بدون'}
                      </span>
                      <span>·</span>
                      <span>الشعار: {b.showBrandBadge ? 'ظاهر' : 'مخفي'}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Inline quick duration edit (1..60 seconds) */}
                  <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                    <label
                      htmlFor={`dur-${b.id}`}
                      className="text-[11px] font-semibold text-slate-600 whitespace-nowrap"
                    >
                      المدة:
                    </label>
                    <input
                      id={`dur-${b.id}`}
                      type="number"
                      min={MIN_BANNER_DURATION_SEC}
                      max={MAX_BANNER_DURATION_SEC}
                      value={durationDrafts[b.id] ?? b.slideDurationSec}
                      onChange={(e) =>
                        setDurationDrafts((prev) => ({
                          ...prev,
                          [b.id]: Number(e.target.value),
                        }))
                      }
                      aria-label={`مدة ظهور بانر ${b.title} بالثواني`}
                      className="w-12 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs tabular-nums text-center"
                    />
                    <span className="text-[11px] text-slate-500">ث</span>
                    <button
                      type="button"
                      disabled={busyBannerId === b.id}
                      onClick={() => void handleQuickDurationSave(b)}
                      className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer"
                    >
                      حفظ
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => moveBanner(b.id, 'up')}
                    disabled={idx === 0}
                    aria-label="تحريك لأعلى"
                    className="p-2 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveBanner(b.id, 'down')}
                    disabled={idx === sortedBanners.length - 1}
                    aria-label="تحريك لأسفل"
                    className="p-2 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  {b.isOfferBanner && (
                    <button
                      type="button"
                      onClick={() => renewBannerOfferThreeDays(b.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>تجديد 3 أيام</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditingBanner(b)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                  >
                    تعديل
                  </button>
                  {sortedBanners.length > 1 &&
                    (confirmDeleteBannerId === b.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyBannerId === b.id}
                          onClick={async () => {
                            setBusyBannerId(b.id);
                            try {
                              const res = await deleteBanner(b.id);
                              if (!res.ok) {
                                setBannerFeedback({
                                  ok: false,
                                  text: res.error ?? 'تعذر حذف البانر.',
                                });
                              } else {
                                setBannerFeedback({
                                  ok: true,
                                  text: `تم حذف البانر «${b.title}».`,
                                });
                              }
                            } finally {
                              setBusyBannerId(null);
                              setConfirmDeleteBannerId(null);
                            }
                          }}
                          className="px-2 py-1 rounded bg-[#DC2626] text-white text-[11px] font-bold cursor-pointer"
                        >
                          تأكيد
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteBannerId(null)}
                          className="px-2 py-1 rounded border border-slate-200 text-slate-600 text-[11px] cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteBannerId(b.id)}
                        aria-label="حذف البانر"
                        className="p-2 rounded-lg border border-slate-200 text-slate-400 hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>

          {editingBanner && (
            <form
              onSubmit={handleSaveBanner}
              className="rounded-xl border border-blue-200 bg-blue-50/40 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">تعديل: {editingBanner.title}</h3>
                <button
                  type="button"
                  onClick={() => setEditingBanner(null)}
                  className="text-xs text-slate-600 hover:underline cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    العنوان الرئيسي
                  </label>
                  <input
                    type="text"
                    required
                    value={editingBanner.title}
                    onChange={(e) => setEditingBanner({ ...editingBanner, title: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الشارة أعلى العنوان
                  </label>
                  <input
                    type="text"
                    value={editingBanner.badgeText || ''}
                    onChange={(e) =>
                      setEditingBanner({ ...editingBanner, badgeText: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">النص الفرعي</label>
                  <input
                    type="text"
                    value={editingBanner.subtitle}
                    onChange={(e) =>
                      setEditingBanner({ ...editingBanner, subtitle: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">نص الزر</label>
                  <input
                    type="text"
                    required
                    value={editingBanner.ctaText}
                    onChange={(e) =>
                      setEditingBanner({ ...editingBanner, ctaText: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    توجيه الزر لقسم
                  </label>
                  <select
                    value={editingBanner.targetCategoryId || ''}
                    onChange={(e) =>
                      setEditingBanner({
                        ...editingBanner,
                        targetCategoryId: e.target.value || undefined,
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">كل المنتجات</option>
                    {sortedCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    مدة ظهور الشريحة (بالثواني: {MIN_BANNER_DURATION_SEC}–{MAX_BANNER_DURATION_SEC})
                  </label>
                  <input
                    type="number"
                    min={MIN_BANNER_DURATION_SEC}
                    max={MAX_BANNER_DURATION_SEC}
                    value={editingBanner.slideDurationSec}
                    onChange={(e) =>
                      setEditingBanner({
                        ...editingBanner,
                        slideDurationSec: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    لون الخلفية الافتراضي
                  </label>
                  <select
                    value={editingBanner.themeTone}
                    onChange={(e) =>
                      setEditingBanner({
                        ...editingBanner,
                        themeTone: e.target.value as Banner['themeTone'],
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="blue">أزرق طابا</option>
                    <option value="navy">كحلي داكن</option>
                    <option value="slate">أزرق فاتح</option>
                    <option value="crimson">أحمر عروض</option>
                  </select>
                </div>
                {/* Desktop & Mobile Independent Images */}
                {(() => {
                  const mediaStatus = validateBannerMediaSize(
                    editingBanner.imageUrl,
                    editingBanner.mobileImageUrl
                  );
                  const desktopSize = editingBanner.imageUrl?.length ?? 0;
                  const mobileSize = editingBanner.mobileImageUrl?.length ?? 0;
                  const defaultDesktop = INITIAL_BANNERS.find(
                    (sb) => sb.id === editingBanner.id
                  )?.imageUrl;
                  const ratioPct = Math.min(100, Math.round((mediaStatus.totalChars / 850_000) * 100));
                  const previewToneBg =
                    editingBanner.themeTone === 'navy'
                      ? 'bg-[#081c45]'
                      : editingBanner.themeTone === 'slate'
                        ? 'bg-[#0e3a8a]'
                        : editingBanner.themeTone === 'crimson'
                          ? 'bg-[#7a1020]'
                          : 'bg-[#0b347e]';
                  const previewScrim =
                    editingBanner.overlayMode === 'subtle'
                      ? 'bg-gradient-to-l from-[#081c45]/60 via-[#0b347e]/25 to-transparent'
                      : editingBanner.overlayMode === 'medium'
                        ? 'bg-gradient-to-l from-[#081c45]/78 via-[#0b347e]/42 to-transparent'
                        : editingBanner.overlayMode === 'strong'
                          ? 'bg-gradient-to-l from-[#081c45]/92 via-[#0b347e]/68 to-transparent'
                          : '';
                  const previewObjPos =
                    editingBanner.imagePosition === 'center'
                      ? 'object-center'
                      : editingBanner.imagePosition === 'right'
                        ? 'object-right'
                        : 'object-left';
                  const previewDesktopImg =
                    editingBanner.imageUrl && isSafeBannerImageUrl(editingBanner.imageUrl)
                      ? editingBanner.imageUrl
                      : editingBanner.mobileImageUrl && isSafeBannerImageUrl(editingBanner.mobileImageUrl)
                        ? editingBanner.mobileImageUrl
                        : undefined;
                  const previewMobileImg =
                    editingBanner.mobileImageUrl && isSafeBannerImageUrl(editingBanner.mobileImageUrl)
                      ? editingBanner.mobileImageUrl
                      : previewDesktopImg;
                  const previewShowBadge = previewDesktopImg
                    ? Boolean(editingBanner.showBrandBadge)
                    : editingBanner.showBrandBadge !== false;
                  const previewLayout = editingBanner.desktopLayout ?? 'overlay-right';
                  const previewMobileRatioClass =
                    editingBanner.mobileImageRatio === '4/3'
                      ? 'aspect-[4/3]'
                      : editingBanner.mobileImageRatio === '1/1'
                        ? 'aspect-square'
                        : editingBanner.mobileImageRatio === '16/9'
                          ? 'aspect-[16/9]'
                          : '';

                  return (
                    <>
                      <div className="sm:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-3">
                        {/* Desktop image card */}
                        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                              <Monitor className="w-4 h-4 text-[#1D4ED8]" />
                              <span>صورة الكمبيوتر</span>
                            </span>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {desktopSize > 0 ? formatBytes(desktopSize) : 'غير مرفوعة'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            المقاس الموصى به: <strong dir="ltr">1672×941</strong> (نسبة <span dir="ltr">16:9</span>) — تُعرض كاملة دون قص.
                          </p>
                          {editingBanner.imageUrl && (
                            <img
                              src={editingBanner.imageUrl}
                              alt={`معاينة كمبيوتر: ${editingBanner.title}`}
                              className="w-full aspect-[16/9] rounded-md object-contain bg-[#0b347e] border border-slate-200"
                            />
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold cursor-pointer">
                              <ImagePlus className="w-3.5 h-3.5 text-[#1D4ED8]" />
                              <span>
                                {uploadingBannerSlot === 'desktop'
                                  ? 'جارٍ المعالجة...'
                                  : 'رفع صورة كمبيوتر'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                disabled={uploadingBannerSlot !== null}
                                onChange={handleBannerImage}
                                className="hidden"
                              />
                            </label>
                            {defaultDesktop && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingBanner((prev) =>
                                    prev ? { ...prev, imageUrl: defaultDesktop } : prev
                                  )
                                }
                                className="text-[11px] text-[#1D4ED8] underline cursor-pointer"
                              >
                                استعادة الافتراضية
                              </button>
                            )}
                            {editingBanner.imageUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingBanner((prev) =>
                                    prev ? { ...prev, imageUrl: undefined } : prev
                                  )
                                }
                                className="text-[11px] text-[#DC2626] underline cursor-pointer"
                              >
                                إزالة
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Mobile image card */}
                        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                              <Smartphone className="w-4 h-4 text-[#1D4ED8]" />
                              <span>صورة الموبايل (اختيارية مستقلة)</span>
                            </span>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {mobileSize > 0 ? formatBytes(mobileSize) : 'تستخدم صورة الكمبيوتر'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            المقاس الموصى به: <strong dir="ltr">1080×810</strong> (<span dir="ltr">4:3</span>) أو <strong dir="ltr">1080×1080</strong> (<span dir="ltr">1:1</span>) — تُعرض كاملة أعلى النص.
                          </p>
                          {editingBanner.mobileImageUrl && (
                            <img
                              src={editingBanner.mobileImageUrl}
                              alt={`معاينة موبايل: ${editingBanner.title}`}
                              className="w-full max-h-40 rounded-md object-contain bg-[#0b347e] border border-slate-200"
                            />
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold cursor-pointer">
                              <ImagePlus className="w-3.5 h-3.5 text-[#1D4ED8]" />
                              <span>
                                {uploadingBannerSlot === 'mobile'
                                  ? 'جارٍ المعالجة...'
                                  : 'رفع صورة موبايل'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                disabled={uploadingBannerSlot !== null}
                                onChange={handleBannerMobileImage}
                                className="hidden"
                              />
                            </label>
                            {editingBanner.mobileImageUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingBanner((prev) =>
                                    prev ? { ...prev, mobileImageUrl: undefined } : prev
                                  )
                                }
                                className="text-[11px] text-[#DC2626] underline cursor-pointer"
                              >
                                إزالة صورة الموبايل
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Combined media size meter */}
                      <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-3 py-2 space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-semibold">
                          <span className={mediaStatus.ok ? 'text-slate-700' : 'text-[#DC2626]'}>
                            الحجم الإجمالي لصورتي البانر داخل Firestore
                          </span>
                          <span className={`tabular-nums ${mediaStatus.ok ? 'text-slate-600' : 'text-[#DC2626]'}`}>
                            {formatBytes(mediaStatus.totalChars)} / {formatBytes(850_000)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              !mediaStatus.ok
                                ? 'bg-[#DC2626]'
                                : ratioPct >= 80
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-600'
                            }`}
                            style={{ width: `${ratioPct}%` }}
                          />
                        </div>
                        {!mediaStatus.ok && mediaStatus.error && (
                          <p className="text-[11px] text-[#DC2626] font-semibold">{mediaStatus.error}</p>
                        )}
                      </div>

                      {/* Independent per-banner display settings */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          تخطيط الكمبيوتر
                        </label>
                        <select
                          value={editingBanner.desktopLayout ?? 'overlay-right'}
                          onChange={(e) =>
                            setEditingBanner((prev) =>
                              prev
                                ? { ...prev, desktopLayout: e.target.value as BannerDesktopLayout }
                                : prev
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                        >
                          <option value="overlay-right">
                            صورة كاملة والنص في المساحة اليمنى (موصى به)
                          </option>
                          <option value="split-right">مقسوم: نص يمين وصورة يسار</option>
                          <option value="below">صورة كاملة بالأعلى والنص أسفلها</option>
                          <option value="image-only">صورة فقط بدون نص إضافي</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          تدرّج خلف النص فقط (لا يغطي المنتجات)
                        </label>
                        <select
                          value={editingBanner.overlayMode ?? 'none'}
                          onChange={(e) =>
                            setEditingBanner((prev) =>
                              prev
                                ? { ...prev, overlayMode: e.target.value as BannerOverlayMode }
                                : prev
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                        >
                          <option value="none">بدون طبقة زرقاء (صورة صافية 100%)</option>
                          <option value="subtle">تدرّج خفيف خلف النص فقط</option>
                          <option value="medium">تدرّج متوسط خلف النص فقط</option>
                          <option value="strong">تدرّج قوي خلف النص فقط</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          محاذاة الصورة
                        </label>
                        <select
                          value={editingBanner.imagePosition ?? 'left'}
                          onChange={(e) =>
                            setEditingBanner((prev) =>
                              prev
                                ? { ...prev, imagePosition: e.target.value as BannerImagePosition }
                                : prev
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                        >
                          <option value="left">يسار (المنتجات على اليسار والنص يمينًا)</option>
                          <option value="center">منتصف</option>
                          <option value="right">يمين</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          نسبة عرض الصورة على الموبايل
                        </label>
                        <select
                          value={editingBanner.mobileImageRatio ?? 'auto'}
                          onChange={(e) =>
                            setEditingBanner((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    mobileImageRatio: e.target.value as BannerMobileImageRatio,
                                  }
                                : prev
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                        >
                          <option value="auto">تلقائي حسب أبعاد الصورة الأصلية (بدون قص)</option>
                          <option value="4/3">4:3 (متوازن للموبايل)</option>
                          <option value="1/1">1:1 (مربع)</option>
                          <option value="16/9">16:9 (عريض)</option>
                        </select>
                      </div>

                      <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingBanner.showBrandBadge)}
                            onChange={(e) =>
                              setEditingBanner((prev) =>
                                prev ? { ...prev, showBrandBadge: e.target.checked } : prev
                              )
                            }
                          />
                          <span>إظهار شارة شعار طابا داخل البانر (يُفضّل إيقافها إذا كان الشعار داخل الصورة)</span>
                        </label>

                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingBanner.isActive}
                            onChange={(e) =>
                              setEditingBanner((prev) =>
                                prev ? { ...prev, isActive: e.target.checked } : prev
                              )
                            }
                          />
                          <span>تفعيل ظهور البانر على الموقع</span>
                        </label>
                      </div>

                      {/* Live Desktop & Mobile Preview */}
                      <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                        <div className="text-xs font-bold text-slate-900">
                          معاينة فورية (الكمبيوتر والموبايل)
                        </div>
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                          {/* Desktop Preview */}
                          <div className="lg:col-span-8 space-y-1.5">
                            <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                              <Monitor className="w-3.5 h-3.5" />
                              <span>معاينة الكمبيوتر (مقاس مدمج مريح للعرض)</span>
                            </div>
                            <div className={`rounded-xl overflow-hidden border border-slate-200 ${previewToneBg}`}>
                              {previewDesktopImg ? (
                                previewLayout === 'split-right' ? (
                                  <div className="grid grid-cols-12 items-stretch">
                                    <div className="col-span-5 p-3 flex flex-col justify-center text-white text-right">
                                      {previewShowBadge && (
                                        <span className="inline-block w-fit px-1.5 py-0.5 mb-1 rounded bg-white text-[#0b347e] text-[9px] font-bold">
                                          معرض طابا
                                        </span>
                                      )}
                                      <div className="text-xs font-extrabold leading-snug line-clamp-2">
                                        {editingBanner.title}
                                      </div>
                                      <div className="text-[10px] text-white/90 mt-1 line-clamp-2">
                                        {editingBanner.subtitle}
                                      </div>
                                      <span className="mt-2 inline-block w-fit px-2 py-1 rounded bg-[#08265d] border border-white/25 text-[9px] font-bold">
                                        {editingBanner.ctaText}
                                      </span>
                                    </div>
                                    <div className="col-span-7 h-[155px] flex items-center justify-center overflow-hidden">
                                      <img
                                        src={previewDesktopImg}
                                        alt=""
                                        className={`w-full h-full object-contain ${previewObjPos}`}
                                      />
                                    </div>
                                  </div>
                                ) : previewLayout === 'below' ? (
                                  <div>
                                    <div className="h-[135px] w-full overflow-hidden flex items-center justify-center">
                                      <img
                                        src={previewDesktopImg}
                                        alt=""
                                        className={`w-full h-full object-contain ${previewObjPos}`}
                                      />
                                    </div>
                                    <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-white">
                                      <div className="min-w-0">
                                        <div className="text-xs font-extrabold truncate">{editingBanner.title}</div>
                                        <div className="text-[10px] text-white/85 truncate">{editingBanner.subtitle}</div>
                                      </div>
                                      <span className="shrink-0 px-2 py-1 rounded bg-[#08265d] border border-white/25 text-[9px] font-bold">
                                        {editingBanner.ctaText}
                                      </span>
                                    </div>
                                  </div>
                                ) : previewLayout === 'image-only' ? (
                                  <div className="h-[165px] w-full overflow-hidden flex items-center justify-center">
                                    <img
                                      src={previewDesktopImg}
                                      alt=""
                                      className={`w-full h-full object-contain ${previewObjPos}`}
                                    />
                                  </div>
                                ) : (
                                  <div className="relative h-[165px] w-full overflow-hidden flex items-center justify-center">
                                    <img
                                      src={previewDesktopImg}
                                      alt=""
                                      className={`w-full h-full object-contain ${previewObjPos}`}
                                    />
                                    {previewScrim && (
                                      <div
                                        aria-hidden="true"
                                        className={`absolute inset-y-0 right-0 w-[50%] pointer-events-none ${previewScrim}`}
                                      />
                                    )}
                                    <div className="absolute inset-y-0 right-0 w-[44%] flex flex-col justify-center pr-3 pl-2 text-white text-right">
                                      {previewShowBadge && (
                                        <span className="inline-block w-fit px-1.5 py-0.5 mb-1 rounded bg-white text-[#0b347e] text-[9px] font-bold">
                                          معرض طابا
                                        </span>
                                      )}
                                      <div className="text-xs font-extrabold leading-snug line-clamp-2 drop-shadow-sm">
                                        {editingBanner.title}
                                      </div>
                                      <div className="text-[10px] text-white/90 mt-1 line-clamp-2">
                                        {editingBanner.subtitle}
                                      </div>
                                      <span className="mt-2 inline-block w-fit px-2 py-1 rounded bg-[#0b347e] border border-white/30 text-[9px] font-bold">
                                        {editingBanner.ctaText}
                                      </span>
                                    </div>
                                  </div>
                                )
                              ) : (
                                <div className="p-4 text-white text-xs font-bold">
                                  {editingBanner.title}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Mobile Preview */}
                          <div className="lg:col-span-4 space-y-1.5">
                            <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                              <Smartphone className="w-3.5 h-3.5" />
                              <span>معاينة الموبايل (صورة ثم صف مدمج)</span>
                            </div>
                            <div className={`max-w-[240px] rounded-xl overflow-hidden border border-slate-200 ${previewToneBg}`}>
                              {previewMobileImg && (
                                <div className={`w-full overflow-hidden max-h-[120px] flex items-center justify-center ${previewMobileRatioClass}`}>
                                  <img
                                    src={previewMobileImg}
                                    alt=""
                                    className={`w-full ${
                                      previewMobileRatioClass
                                        ? 'h-full object-contain'
                                        : 'h-auto max-h-[120px] object-contain'
                                    } block`}
                                  />
                                </div>
                              )}
                              {previewLayout !== 'image-only' && (
                                <div className="px-2.5 py-2 text-white text-right space-y-1">
                                  {previewShowBadge && (
                                    <span className="inline-block px-1.5 py-0.5 rounded bg-white text-[#0b347e] text-[9px] font-bold">
                                      معرض طابا
                                    </span>
                                  )}
                                  <div className="text-[11px] font-extrabold leading-snug line-clamp-2">
                                    {editingBanner.title}
                                  </div>
                                  {editingBanner.subtitle && (
                                    <div className="text-[9px] text-white/90 line-clamp-1">
                                      {editingBanner.subtitle}
                                    </div>
                                  )}
                                  <div className="pt-0.5 flex items-center justify-between gap-1.5">
                                    <span className="inline-block px-2 py-0.5 rounded bg-[#08265d] border border-white/25 text-[9px] font-bold">
                                      {editingBanner.ctaText}
                                    </span>
                                    <span className="text-[8px] text-white/75 tabular-nums">● ○ · 1/4 ‹ ›</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div>
                <button
                  type="submit"
                  disabled={busyBannerId === editingBanner.id || uploadingBannerSlot !== null}
                  className="px-5 py-2 rounded-lg bg-[#1D4ED8] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  {busyBannerId === editingBanner.id ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* TAB 3: LAYOUT ORDER & FEATURED PICKS */}
      {subTab === 'layout' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">ترتيب أقسام الصفحة الرئيسية</h3>
              <div className="space-y-2">
                {settings.homeSectionOrder.map((sec, idx) => (
                  <div
                    key={sec}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <span className="font-semibold text-slate-800">
                      {idx + 1}. {sectionLabels[sec]}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveHomeSection(idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded border border-slate-200 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveHomeSection(idx, 1)}
                        disabled={idx === settings.homeSectionOrder.length - 1}
                        className="p-1.5 rounded border border-slate-200 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">
                ترتيب أقسام المنتجات على الرئيسية
              </h3>
              <div className="space-y-2">
                {sortedCategories.map((cat, idx) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <span className="font-semibold text-slate-800">
                      {idx + 1}. {cat.name}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveCategory(cat.id, 'up')}
                        disabled={idx === 0}
                        className="p-1.5 rounded border border-slate-200 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveCategory(cat.id, 'down')}
                        disabled={idx === sortedCategories.length - 1}
                        className="p-1.5 rounded border border-slate-200 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Star className="w-4 h-4 text-amber-500" />
              <span>اختيار منتجات «ترشيحات طابا»</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {products.map((p) => (
                <label
                  key={p.id}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                    p.isFeaturedPick
                      ? 'border-[#1D4ED8] bg-blue-50 text-[#0B3B91]'
                      : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={p.isFeaturedPick}
                    onChange={(e) => saveProduct({ ...p, isFeaturedPick: e.target.checked })}
                  />
                  <span className="truncate">{p.name}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
