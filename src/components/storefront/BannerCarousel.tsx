import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, ArrowLeft } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { BrandLogo } from '../BrandLogo';
import { useTaba } from '../../context/TabaContext';
import {
  Banner,
  BannerDesktopLayout,
  BannerImagePosition,
  BannerMobileImageRatio,
  BannerOverlayMode,
} from '../../types/taba';
import { clampBannerDurationSec } from '../../utils/productCategory';
import { isSafeBannerImageUrl } from '../../utils/imageProcessor';

interface BannerCarouselProps {
  onBannerAction: (banner: Banner) => void;
}

const OBJECT_POS_CLASS: Record<BannerImagePosition, string> = {
  left: 'object-left',
  center: 'object-center',
  right: 'object-right',
};

const MOBILE_RATIO_CLASS: Record<BannerMobileImageRatio, string> = {
  auto: '',
  '4/3': 'aspect-[4/3]',
  '1/1': 'aspect-square',
  '16/9': 'aspect-[16/9]',
};

const IMAGE_SURFACE_BY_TONE: Record<Banner['themeTone'], string> = {
  blue: 'bg-[#f3f6fc] dark:bg-[#0d1a36]',
  navy: 'bg-[#eef2f9] dark:bg-[#0a1428]',
  slate: 'bg-[#f4f7fb] dark:bg-[#0e1b33]',
  crimson: 'bg-[#fbf4f5] dark:bg-[#1f1218]',
};

const SCRIM_BY_OVERLAY: Record<Exclude<BannerOverlayMode, 'none'>, string> = {
  subtle: 'from-white/25 via-transparent to-transparent',
  medium: 'from-[#0b347e]/14 via-transparent to-transparent',
  strong: 'from-[#0b347e]/24 via-[#0b347e]/8 to-transparent',
};

export const BannerCarousel: React.FC<BannerCarouselProps> = ({ onBannerAction }) => {
  const { banners, settings, isBannersReady } = useTaba();
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedImageKeys, setFailedImageKeys] = useState<Record<string, boolean>>({});
  const touchStartXRef = useRef<number | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const displayMode = settings.theme.bannerDisplayMode ?? 'carousel-only';

  const { mainSlides, sideBanners } = useMemo(() => {
    const now = Date.now();
    const active = [...banners]
      .filter((b) => {
        if (!b.isActive) return false;
        if (b.isOfferBanner) {
          if (b.offerStartsAt && new Date(b.offerStartsAt).getTime() > now) return false;
          if (b.offerExpiresAt && new Date(b.offerExpiresAt).getTime() <= now) return false;
        }
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);

    if (displayMode === 'single-banner') {
      return { mainSlides: active.slice(0, 1), sideBanners: [] as Banner[] };
    }

    if (displayMode === 'carousel-only' || active.length <= 2) {
      return { mainSlides: active, sideBanners: [] as Banner[] };
    }

    const side = active.slice(-2);
    const main = active.slice(0, active.length - 2);
    return { mainSlides: main, sideBanners: side };
  }, [banners, displayMode]);

  const safeIndex = mainSlides.length > 0 ? activeIndex % mainSlides.length : 0;
  const currentMain = mainSlides[safeIndex];
  const currentDurationSec = currentMain
    ? clampBannerDurationSec(currentMain.slideDurationSec, 5)
    : 5;

  useEffect(() => {
    if (mainSlides.length <= 1 || !currentMain) return;
    const durationMs = clampBannerDurationSec(currentMain.slideDurationSec, 5) * 1000;
    const timer = window.setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % mainSlides.length);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [mainSlides.length, currentMain, safeIndex]);

  const markImageFailed = (key: string) => {
    setFailedImageKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  if (!isBannersReady) {
    return (
      <section
        aria-label="البانرات الإعلانية"
        className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-3 sm:pt-4"
      >
        <div className="rounded-[20px] p-2.5 sm:p-3 bg-white dark:bg-[#111c36] border border-slate-200/80 dark:border-[#233252] shadow-[0_10px_30px_-10px_rgba(11,52,126,0.1)]">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
            <div className="md:col-span-4 h-[120px] md:h-[310px] rounded-[14px] bg-slate-100 dark:bg-[#182544] animate-pulse" />
            <div className="md:col-span-8 h-[200px] md:h-[310px] rounded-[14px] bg-slate-100/80 dark:bg-[#16223e] animate-pulse" />
          </div>
        </div>
      </section>
    );
  }

  if (!currentMain && sideBanners.length === 0) return null;

  const goPrev = () => {
    if (mainSlides.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + mainSlides.length) % mainSlides.length);
  };

  const goNext = () => {
    if (mainSlides.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % mainSlides.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || mainSlides.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX;
    if (endX === undefined) return;
    const deltaX = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(deltaX) < 35) return;
    if (deltaX > 0) {
      goNext();
    } else {
      goPrev();
    }
  };

  const resolveBannerMedia = (ban: Banner) => {
    const desktopKey = `${ban.id}:desktop`;
    const mobileKey = `${ban.id}:mobile`;
    const hasDesktop = Boolean(
      ban.imageUrl && isSafeBannerImageUrl(ban.imageUrl) && !failedImageKeys[desktopKey]
    );
    const hasMobile = Boolean(
      ban.mobileImageUrl &&
        isSafeBannerImageUrl(ban.mobileImageUrl) &&
        !failedImageKeys[mobileKey]
    );
    const desktopSrc = hasDesktop ? ban.imageUrl! : hasMobile ? ban.mobileImageUrl! : undefined;
    const mobileSrc = hasMobile ? ban.mobileImageUrl! : hasDesktop ? ban.imageUrl! : undefined;
    const hasAnyImg = Boolean(desktopSrc || mobileSrc);
    const imgKeyFailed = hasDesktop ? desktopKey : mobileKey;
    return { desktopSrc, mobileSrc, hasAnyImg, imgKeyFailed };
  };

  const renderBrandBadge = () => (
    <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#f4f7fc] dark:bg-[#192848] border border-slate-200/80 dark:border-[#2a3c63] px-2 py-1">
      <BrandLogo
        src={settings.brandLogoUrl}
        alt="شعار معرض طابا"
        className="h-5 w-auto object-contain rounded"
        priority="high"
      />
      <div className="leading-none border-r border-slate-200 dark:border-[#2d4069] pr-1.5">
        <span className="text-[11px] font-extrabold text-[#0b347e] dark:text-white">
          معرض طابا
        </span>
      </div>
    </div>
  );

  const renderPicture = (
    ban: Banner,
    desktopSrc: string,
    mobileSrc: string,
    imgKeyFailed: string,
    imgClassName: string
  ) => (
    <picture className="contents">
      <source media="(max-width: 767px)" srcSet={mobileSrc} />
      <img
        src={desktopSrc}
        alt={`${ban.title} — معرض طابا`}
        referrerPolicy="no-referrer"
        onError={() => markImageFailed(imgKeyFailed)}
        className={imgClassName}
      />
    </picture>
  );

  // Quiet unboxed kicker line with small crimson accent dash (zero noisy pill clutter)
  const renderKicker = (ban: Banner, compact = false) => {
    const label = ban.badgeText || (ban.isOfferBanner ? 'عرض خاص' : '');
    if (!label && !ban.isOfferBanner) return null;

    return (
      <div
        className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#0b347e]/80 dark:text-blue-200/90 ${
          compact ? 'text-[10.5px]' : 'text-[11px]'
        } font-bold`}
      >
        <span
          aria-hidden="true"
          className="inline-block w-4 h-[2px] rounded-full bg-[#d9273e] shrink-0"
        />
        {label && <span>{label}</span>}
        {ban.isOfferBanner && (
          <>
            {label && (
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[#d9273e] dark:text-rose-400">
              <Clock className="w-3 h-3 shrink-0" />
              <span>3 أيام فقط</span>
            </span>
          </>
        )}
        {!compact && ban.isOfferBanner && ban.offerExpiresAt && (
          <>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
              ·
            </span>
            <span className="text-slate-500 dark:text-slate-400 font-semibold tabular-nums">
              حتى{' '}
              {new Date(ban.offerExpiresAt).toLocaleDateString('ar-EG', {
                day: 'numeric',
                month: 'short',
              })}
            </span>
          </>
        )}
      </div>
    );
  };

  // Circular arrow buttons styled natively for the white luxury card
  const renderArrows = (compact = false) => {
    if (mainSlides.length <= 1) return null;
    const btnCls = `${
      compact ? 'w-9 h-9' : 'w-10 h-10'
    } rounded-full border border-slate-200 dark:border-[#2a3c63] bg-white dark:bg-[#172442] text-[#0b347e] dark:text-slate-100 hover:bg-[#0b347e] hover:border-[#0b347e] hover:text-white dark:hover:bg-blue-600 flex items-center justify-center transition-colors cursor-pointer`;
    return (
      <div className="flex items-center gap-2 shrink-0">
        <button type="button" onClick={goPrev} aria-label="البانر السابق" className={btnCls}>
          <ChevronRight className={compact ? 'w-[18px] h-[18px]' : 'w-5 h-5'} />
        </button>
        <button type="button" onClick={goNext} aria-label="البانر التالي" className={btnCls}>
          <ChevronLeft className={compact ? 'w-[18px] h-[18px]' : 'w-5 h-5'} />
        </button>
      </div>
    );
  };

  // Thin story-style horizontal segmented progress bars (Concept C)
  const renderStoryProgress = () => {
    if (mainSlides.length <= 1) return null;
    return (
      <div
        role="tablist"
        aria-label="التنقل بين البنرات"
        className="flex items-center gap-1.5 w-full"
      >
        {mainSlides.map((b, idx) => {
          const isActive = idx === safeIndex;
          const isPast = idx < safeIndex;
          return (
            <button
              key={b.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`صفحة بانر ${idx + 1}: ${b.title}`}
              onClick={() => setActiveIndex(idx)}
              className="group flex-1 py-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b347e]/40 rounded-sm"
            >
              <div className="relative h-[3px] w-full rounded-full bg-slate-200/90 dark:bg-[#243456] overflow-hidden">
                {isPast && (
                  <div className="absolute inset-0 bg-[#0b347e]/70 dark:bg-blue-400/70 rounded-full" />
                )}
                {isActive &&
                  (prefersReducedMotion ? (
                    <div className="absolute inset-0 bg-gradient-to-l from-[#0b347e] to-[#d9273e] rounded-full" />
                  ) : (
                    <motion.div
                      key={`${b.id}-${safeIndex}`}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: currentDurationSec, ease: 'linear' }}
                      style={{ transformOrigin: 'right center' }}
                      className="absolute inset-0 bg-gradient-to-l from-[#0b347e] via-[#0b347e] to-[#d9273e] rounded-full"
                    />
                  ))}
                {!isActive && !isPast && (
                  <div className="absolute inset-0 bg-[#0b347e]/0 group-hover:bg-[#0b347e]/25 transition-colors rounded-full" />
                )}
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  // Vertical slim editorial slide tabs with animated progress line (Desktop Concept C rail)
  const renderDesktopSlideTabs = () => {
    if (mainSlides.length <= 1) return null;
    return (
      <div className="pt-3 mt-auto border-t border-slate-100 dark:border-[#223254] space-y-2">
        <div
          role="tablist"
          aria-label="اختيار البانر"
          className="space-y-1"
        >
          {mainSlides.map((b, idx) => {
            const isActive = idx === safeIndex;
            return (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveIndex(idx)}
                className={`group relative w-full text-right rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#f4f7fc] dark:bg-[#192848] text-[#0b347e] dark:text-white'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-[#16223e] hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <div className="flex items-start gap-2 text-[11.5px] leading-snug">
                  <span
                    className={`tabular-nums text-[10.5px] font-bold shrink-0 mt-[1px] ${
                      isActive ? 'text-[#d9273e]' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className={`break-words ${isActive ? 'font-extrabold' : 'font-semibold'}`}>
                    {b.title}
                  </span>
                </div>
                {isActive && (
                  <div className="relative h-[2px] w-full rounded-full bg-slate-200/80 dark:bg-[#2a3c63] mt-1.5 overflow-hidden">
                    {prefersReducedMotion ? (
                      <div className="absolute inset-0 bg-gradient-to-l from-[#0b347e] to-[#d9273e]" />
                    ) : (
                      <motion.div
                        key={`rail-${b.id}-${safeIndex}`}
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: currentDurationSec, ease: 'linear' }}
                        style={{ transformOrigin: 'right center' }}
                        className="absolute inset-0 bg-gradient-to-l from-[#0b347e] via-[#0b347e] to-[#d9273e]"
                      />
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-0.5 px-1">
          <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 tabular-nums">
            {String(safeIndex + 1).padStart(2, '0')} / {String(mainSlides.length).padStart(2, '0')}
          </span>
          {renderArrows(false)}
        </div>
      </div>
    );
  };

  const renderImageFrame = (
    ban: Banner,
    desktopSrc: string,
    mobileSrc: string,
    imgKeyFailed: string,
    extraContainerCls: string,
    extraImgCls: string
  ) => {
    const overlayMode: BannerOverlayMode = ban.overlayMode ?? 'none';
    const imagePosition: BannerImagePosition = ban.imagePosition ?? 'center';
    const objPosCls = OBJECT_POS_CLASS[imagePosition];
    const surfaceCls = IMAGE_SURFACE_BY_TONE[ban.themeTone];
    const scrimCls = overlayMode !== 'none' ? SCRIM_BY_OVERLAY[overlayMode] : '';

    return (
      <div
        className={`relative overflow-hidden flex items-center justify-center ${surfaceCls} ${extraContainerCls}`}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={`${ban.id}-img`}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0.4, scale: 1.012 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0.4 }}
            transition={{ duration: 0.32, ease: 'easeOut' }}
            className="w-full h-full flex items-center justify-center"
          >
            {renderPicture(
              ban,
              desktopSrc,
              mobileSrc,
              imgKeyFailed,
              `${extraImgCls} ${objPosCls} block select-none`
            )}
          </motion.div>
        </AnimatePresence>

        {/* Optional subtle edge tint strictly when Admin chooses overlayMode !== 'none' */}
        {scrimCls && (
          <div
            aria-hidden="true"
            className={`hidden md:block absolute inset-y-0 right-0 w-24 pointer-events-none bg-gradient-to-l ${scrimCls}`}
          />
        )}
      </div>
    );
  };

  const renderEditorialText = (ban: Banner, showBadge: boolean, isMobile = false) => (
    <AnimatePresence mode="wait">
      <motion.div
        key={`${ban.id}-txt-${isMobile ? 'm' : 'd'}`}
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
        transition={{ duration: 0.26, ease: 'easeOut' }}
        className="flex flex-col items-start text-right min-w-0"
      >
        {showBadge && <div className={isMobile ? 'mb-1.5' : 'mb-2.5'}>{renderBrandBadge()}</div>}

        {renderKicker(ban, isMobile)}

        <h1
          className={`${
            isMobile
              ? 'mt-1 text-[16px] sm:text-lg leading-snug'
              : 'mt-2 text-xl lg:text-[24px] xl:text-[26px] leading-[1.35]'
          } font-extrabold text-[#0b347e] dark:text-white text-balance break-words`}
        >
          {ban.title}
        </h1>

        {ban.subtitle && (
          <p
            className={`${
              isMobile
                ? 'mt-1 text-[12.5px] leading-relaxed'
                : 'mt-2 text-[13px] lg:text-[13.5px] leading-relaxed'
            } text-slate-600 dark:text-slate-300 break-words whitespace-pre-line`}
          >
            {ban.subtitle}
          </p>
        )}

        {!isMobile && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => onBannerAction(ban)}
              className="group inline-flex items-center gap-2.5 px-7 py-3 rounded-xl bg-[#0b347e] hover:bg-[#08265d] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm lg:text-[15px] font-extrabold transition-all whitespace-nowrap cursor-pointer shadow-[0_6px_18px_-4px_rgba(11,52,126,0.38)]"
            >
              <span>{ban.ctaText}</span>
              <ArrowLeft className="w-[18px] h-[18px] transition-transform group-hover:-translate-x-0.5" />
            </button>
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );

  const renderMainSlide = (ban: Banner) => {
    const { desktopSrc, mobileSrc, hasAnyImg, imgKeyFailed } = resolveBannerMedia(ban);
    const desktopLayout: BannerDesktopLayout = ban.desktopLayout ?? 'overlay-right';
    const mobileRatio: BannerMobileImageRatio = ban.mobileImageRatio ?? 'auto';
    const mobileRatioClass = MOBILE_RATIO_CLASS[mobileRatio];
    // Never duplicate logo on images by default; show brand badge on no-image banners unless explicitly disabled
    const showBrandBadge = hasAnyImg ? Boolean(ban.showBrandBadge) : ban.showBrandBadge !== false;

    // Pure white editorial fallback when a banner has no image
    if (!hasAnyImg || !desktopSrc || !mobileSrc) {
      return (
        <div className="p-5 sm:p-7 md:p-8 flex flex-col justify-between min-h-[210px] md:min-h-[270px] bg-gradient-to-bl from-[#f4f8ff] via-white to-white dark:from-[#162444] dark:via-[#111c36] dark:to-[#111c36]">
          <div className="max-w-xl">
            <div className="md:hidden">{renderEditorialText(ban, showBrandBadge, true)}</div>
            <div className="hidden md:block">{renderEditorialText(ban, showBrandBadge, false)}</div>
          </div>

          {/* Mobile action row + thin story bar */}
          <div className="mt-4 md:hidden space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onBannerAction(ban)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0b347e] hover:bg-[#08265d] text-white text-[13.5px] font-extrabold cursor-pointer shadow-sm"
              >
                <span>{ban.ctaText}</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
              {renderArrows(true)}
            </div>
            {renderStoryProgress()}
          </div>

          {/* Desktop bottom story bar + arrows */}
          {mainSlides.length > 1 && (
            <div className="hidden md:flex items-center gap-4 mt-6 pt-3 border-t border-slate-100 dark:border-[#223254]">
              <div className="flex-1">{renderStoryProgress()}</div>
              <span className="text-[11px] font-bold text-slate-400 tabular-nums shrink-0">
                {String(safeIndex + 1).padStart(2, '0')} /{' '}
                {String(mainSlides.length).padStart(2, '0')}
              </span>
              {renderArrows(false)}
            </div>
          )}
        </div>
      );
    }

    // IMAGE-ONLY MODE — pure framed image inside the white luxury card + slim story progress strip underneath
    if (desktopLayout === 'image-only') {
      return (
        <div className="p-2.5 sm:p-3 space-y-2">
          <button
            type="button"
            onClick={() => onBannerAction(ban)}
            aria-label={ban.title}
            className="block w-full rounded-[14px] overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b347e]/40"
          >
            {renderImageFrame(
              ban,
              desktopSrc,
              mobileSrc,
              imgKeyFailed,
              mobileRatioClass
                ? `${mobileRatioClass} max-h-[220px] md:max-h-none md:aspect-auto md:h-[320px] lg:h-[360px]`
                : 'max-h-[220px] md:max-h-none md:h-[320px] lg:h-[360px]',
              mobileRatioClass
                ? 'w-full h-full object-contain'
                : 'w-full h-auto max-h-[220px] md:max-h-none md:h-full object-contain'
            )}
          </button>

          {mainSlides.length > 1 && (
            <div className="flex items-center gap-3 px-1">
              <div className="flex-1">{renderStoryProgress()}</div>
              <span className="text-[11px] font-bold text-slate-400 tabular-nums shrink-0">
                {String(safeIndex + 1).padStart(2, '0')} /{' '}
                {String(mainSlides.length).padStart(2, '0')}
              </span>
              {renderArrows(true)}
            </div>
          )}
        </div>
      );
    }

    // BELOW MODE — Full uncropped image on top + clean white editorial footer bar with thin story bar
    if (desktopLayout === 'below') {
      return (
        <div className="p-2.5 sm:p-3 space-y-2.5">
          {renderImageFrame(
            ban,
            desktopSrc,
            mobileSrc,
            imgKeyFailed,
            `rounded-[14px] ${
              mobileRatioClass
                ? `${mobileRatioClass} max-h-[210px] md:max-h-none md:aspect-auto md:h-[260px] lg:h-[300px]`
                : 'max-h-[210px] md:max-h-none md:h-[260px] lg:h-[300px]'
            }`,
            mobileRatioClass
              ? 'w-full h-full object-contain'
              : 'w-full h-auto max-h-[210px] md:max-h-none md:h-full object-contain'
          )}

          {/* Mobile content */}
          <div className="md:hidden px-1.5 pb-1 space-y-2.5">
            {renderEditorialText(ban, showBrandBadge, true)}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onBannerAction(ban)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0b347e] hover:bg-[#08265d] text-white text-[13.5px] font-extrabold whitespace-nowrap cursor-pointer shadow-sm"
              >
                <span>{ban.ctaText}</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
              {renderArrows(true)}
            </div>
            {renderStoryProgress()}
          </div>

          {/* Desktop slim footer row */}
          <div className="hidden md:block px-2 pb-1 space-y-2">
            <div className="flex items-center justify-between gap-6">
              <div className="min-w-0 flex-1">
                {renderKicker(ban, true)}
                <div className="mt-0.5 space-y-0.5 min-w-0">
                  <h1 className="text-lg lg:text-xl font-extrabold text-[#0b347e] dark:text-white break-words">
                    {ban.title}
                  </h1>
                  {ban.subtitle && (
                    <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed break-words whitespace-pre-line">
                      {ban.subtitle}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onBannerAction(ban)}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#0b347e] hover:bg-[#08265d] text-white text-[13.5px] font-extrabold whitespace-nowrap cursor-pointer shadow-sm"
                >
                  <span>{ban.ctaText}</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
                {renderArrows(false)}
              </div>
            </div>
            {renderStoryProgress()}
          </div>
        </div>
      );
    }

    // DEFAULT HYBRID (CONCEPT A + C):
    // Luxury White Card framing a pure uncropped image (ZERO overlay/cover) + side white editorial rail
    // Desktop (`overlay-right` & `split-right`): Right editorial rail (31%-34%) with quick clickable slide switcher & progress bar + Left pure image (66%-69%)
    // Mobile: Pure uncropped image FIRST on top, crisp white editorial caption + single action row, then thin horizontal story progress bars underneath
    const isBalancedSplit = desktopLayout === 'split-right';
    return (
      <div className="p-2.5 sm:p-3">
        <div className="flex flex-col md:flex-row md:items-stretch gap-3">
          {/* Pure uncropped image frame — Top on mobile, LEFT on desktop (order-2 in RTL places it on the left) */}
          <div
            className={`order-1 md:order-2 min-w-0 ${
              isBalancedSplit ? 'md:w-[58%] lg:w-[60%]' : 'md:w-[65%] lg:w-[68%]'
            }`}
          >
            <button
              type="button"
              onClick={() => onBannerAction(ban)}
              aria-label={`فتح عرض: ${ban.title}`}
              className="block w-full h-full rounded-[14px] overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b347e]/40"
            >
              {renderImageFrame(
                ban,
                desktopSrc,
                mobileSrc,
                imgKeyFailed,
                `rounded-[14px] w-full ${
                  mobileRatioClass
                    ? `${mobileRatioClass} max-h-[215px] sm:max-h-[250px] md:max-h-none md:aspect-auto md:h-full md:min-h-[300px] lg:min-h-[345px]`
                    : 'max-h-[215px] sm:max-h-[250px] md:max-h-none md:h-full md:min-h-[300px] lg:min-h-[345px]'
                }`,
                mobileRatioClass
                  ? 'w-full h-full object-contain'
                  : 'w-full h-auto max-h-[215px] sm:max-h-[250px] md:max-h-none md:h-full object-contain'
              )}
            </button>
          </div>

          {/* Crisp white/ice-blue editorial panel — Below image on mobile, RIGHT rail on desktop (order-1 in RTL places it on the right) */}
          <div
            className={`order-2 md:order-1 min-w-0 flex flex-col justify-between ${
              isBalancedSplit ? 'md:w-[42%] lg:w-[40%]' : 'md:w-[35%] lg:w-[32%]'
            } md:rounded-[14px] md:bg-gradient-to-b md:from-[#f7faff] md:to-white dark:md:from-[#162340] dark:md:to-[#111c36] md:border md:border-slate-100 dark:md:border-[#223254] px-1.5 pt-0.5 pb-1 md:px-5 md:py-4`}
          >
            {/* Mobile-only layout: compact title, 1-line subtitle, action row + thin story bar */}
            <div className="md:hidden space-y-2.5">
              {renderEditorialText(ban, showBrandBadge, true)}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => onBannerAction(ban)}
                  className="group inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0b347e] hover:bg-[#08265d] dark:bg-blue-600 text-white text-[13.5px] font-extrabold whitespace-nowrap cursor-pointer shadow-[0_6px_14px_-4px_rgba(11,52,126,0.35)]"
                >
                  <span>{ban.ctaText}</span>
                  <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  {mainSlides.length > 1 && (
                    <span className="text-[10.5px] font-bold text-slate-400 tabular-nums">
                      {safeIndex + 1}/{mainSlides.length}
                    </span>
                  )}
                  {renderArrows(true)}
                </div>
              </div>
              {renderStoryProgress()}
            </div>

            {/* Desktop-only layout: airy editorial copy + vertical clickable slide tabs with animated progress */}
            <div className="hidden md:flex md:flex-col md:justify-between md:h-full md:gap-4">
              <div className="flex-1 flex flex-col justify-center">
                {renderEditorialText(ban, showBrandBadge, false)}
              </div>
              {renderDesktopSlideTabs()}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <section
      aria-label="البانرات الإعلانية"
      className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-3 sm:pt-4"
    >
      {/* Unified Luxury White Card Carousel (Concept A + Concept C Hybrid) */}
      {currentMain && (
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative rounded-[20px] overflow-hidden bg-white dark:bg-[#111c36] border border-slate-200/85 dark:border-[#233252] shadow-[0_12px_36px_-12px_rgba(11,52,126,0.14)] select-none"
        >
          {/* Delicate top royal-blue to crimson hairline brand accent */}
          <div
            aria-hidden="true"
            className="h-[2px] w-full bg-gradient-to-l from-[#0b347e] via-[#1d5bd6] to-[#d9273e]/80"
          />
          {renderMainSlide(currentMain)}
        </div>
      )}

      {/* Side-by-Side Promo Banners underneath (matching white luxury gallery aesthetic in three-blocks mode) */}
      {sideBanners.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
          {sideBanners.map((ban) => {
            const { desktopSrc, mobileSrc, hasAnyImg, imgKeyFailed } = resolveBannerMedia(ban);
            const showSideBadge = hasAnyImg
              ? Boolean(ban.showBrandBadge)
              : ban.showBrandBadge !== false;
            const sidePosition: BannerImagePosition = ban.imagePosition ?? 'center';
            const sideRatioClass = MOBILE_RATIO_CLASS[ban.mobileImageRatio ?? 'auto'];

            return (
              <div
                key={ban.id}
                onClick={() => onBannerAction(ban)}
                className="relative rounded-[18px] p-2 bg-white dark:bg-[#111c36] border border-slate-200/85 dark:border-[#233252] shadow-[0_8px_24px_-10px_rgba(11,52,126,0.12)] hover:shadow-[0_12px_28px_-10px_rgba(11,52,126,0.18)] flex flex-col sm:flex-row gap-2.5 cursor-pointer group transition-all duration-200 hover:-translate-y-0.5"
              >
                {hasAnyImg && desktopSrc && mobileSrc ? (
                  <>
                    <div
                      className={`relative w-full sm:w-[48%] sm:order-2 rounded-[12px] overflow-hidden flex items-center justify-center shrink-0 ${IMAGE_SURFACE_BY_TONE[ban.themeTone]} ${
                        sideRatioClass
                          ? `${sideRatioClass} max-h-[155px] sm:aspect-auto sm:h-[140px]`
                          : 'max-h-[155px] sm:h-[140px]'
                      }`}
                    >
                      {renderPicture(
                        ban,
                        desktopSrc,
                        mobileSrc,
                        imgKeyFailed,
                        `w-full ${
                          sideRatioClass
                            ? 'h-full object-contain'
                            : 'h-auto max-h-[155px] sm:max-h-[140px] sm:h-full object-contain'
                        } ${OBJECT_POS_CLASS[sidePosition]} block`
                      )}
                    </div>

                    <div className="sm:w-[52%] sm:order-1 px-1.5 py-1 sm:px-3 sm:py-2 flex flex-col justify-between gap-2 min-w-0">
                      <div className="space-y-1">
                        {showSideBadge && <div className="mb-1">{renderBrandBadge()}</div>}
                        {renderKicker(ban, true)}
                        <h2 className="text-[15px] sm:text-base font-extrabold text-[#0b347e] dark:text-white leading-snug break-words">
                          {ban.title}
                        </h2>
                        {ban.subtitle && (
                          <p className="text-[12px] text-slate-600 dark:text-slate-300 leading-relaxed break-words whitespace-pre-line">
                            {ban.subtitle}
                          </p>
                        )}
                      </div>
                      <div className="pt-0.5">
                        <span className="inline-flex items-center gap-2 px-4.5 py-2 rounded-lg bg-[#0b347e] text-white group-hover:bg-[#08265d] dark:bg-blue-600 text-xs sm:text-[12.5px] font-extrabold transition-colors">
                          <span>{ban.ctaText}</span>
                          <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="w-full px-3.5 py-3 flex flex-col justify-between gap-2 rounded-[12px] bg-gradient-to-bl from-[#f4f8ff] to-white dark:from-[#162340] dark:to-[#111c36]">
                    <div className="space-y-1">
                      {showSideBadge && <div className="mb-1">{renderBrandBadge()}</div>}
                      {renderKicker(ban, true)}
                      <h2 className="text-base font-extrabold text-[#0b347e] dark:text-white leading-snug break-words">
                        {ban.title}
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words whitespace-pre-line">
                        {ban.subtitle}
                      </p>
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-2 px-4.5 py-2 rounded-lg bg-[#0b347e] text-white group-hover:bg-[#08265d] text-xs sm:text-[12.5px] font-extrabold transition-colors">
                        <span>{ban.ctaText}</span>
                        <ArrowLeft className="w-4 h-4" />
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
