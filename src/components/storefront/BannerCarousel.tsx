import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { BrandLogo } from '../BrandLogo';
import { useTaba } from '../../context/TabaContext';
import { Banner } from '../../types/taba';
import { clampBannerDurationSec } from '../../utils/productCategory';

interface BannerCarouselProps {
  onBannerAction: (banner: Banner) => void;
}

const TONE_CLASSES: Record<Banner['themeTone'], string> = {
  blue: 'bg-gradient-to-l from-[#0b347e] via-[#1554b9] to-[#2563eb] text-white',
  navy: 'bg-gradient-to-l from-[#0f172a] via-[#0b347e] to-[#1554b9] text-white',
  slate: 'bg-gradient-to-l from-[#0e3a8a] via-[#1650b8] to-[#3a72d8] text-white',
  crimson: 'bg-gradient-to-l from-[#9d1b29] via-[#d9273e] to-[#1554b9] text-white',
};

export const BannerCarousel: React.FC<BannerCarouselProps> = ({ onBannerAction }) => {
  const { banners, settings, isBannersReady } = useTaba();
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedImageIds, setFailedImageIds] = useState<Record<string, boolean>>({});
  const touchStartXRef = useRef<number | null>(null);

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

  useEffect(() => {
    if (mainSlides.length <= 1 || !currentMain) return;
    const durationMs = clampBannerDurationSec(currentMain.slideDurationSec, 5) * 1000;
    const timer = window.setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % mainSlides.length);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [mainSlides.length, currentMain, safeIndex]);

  const markImageFailed = (bannerId: string) => {
    setFailedImageIds((prev) => (prev[bannerId] ? prev : { ...prev, [bannerId]: true }));
  };

  if (!isBannersReady) {
    return (
      <section aria-label="البانرات الإعلانية" className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-4">
        <div className="rounded-[22px] min-h-[240px] sm:min-h-[310px] bg-gradient-to-l from-[#0b347e]/15 via-[#1554b9]/10 to-[#2563eb]/15 animate-pulse border border-slate-200/60 dark:border-[#29365a]" />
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

  const showMainImg = Boolean(currentMain?.imageUrl && !failedImageIds[currentMain.id]);

  return (
    <section aria-label="البانرات الإعلانية" className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-4">
      {/* Main Wide Banner / Multi-page Flipping Carousel */}
      {currentMain && (
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative rounded-[22px] overflow-hidden shadow-[0_14px_36px_rgba(11,52,126,0.18)] border border-white/10 min-h-[250px] sm:min-h-[310px] md:min-h-[340px] flex items-center select-none"
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={currentMain.id}
              initial={{ opacity: 0.4, scale: 1.01 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.4 }}
              transition={{ duration: 0.28, ease: 'easeOut' }}
              className="relative w-full min-h-[250px] sm:min-h-[310px] md:min-h-[340px] flex flex-col justify-between"
            >
              {showMainImg ? (
                <>
                  <img
                    src={currentMain.imageUrl}
                    alt={`${currentMain.title} — معرض طابا`}
                    referrerPolicy="no-referrer"
                    onError={() => markImageFailed(currentMain.id)}
                    className="absolute inset-0 w-full h-full object-cover object-left md:object-center"
                  />
                  {/* Readability gradient overlay: stronger on mobile so text stays razor sharp while keeping product visual clear on desktop */}
                  <div
                    className={`absolute inset-0 ${
                      currentMain.themeTone === 'crimson'
                        ? 'bg-gradient-to-l from-[#7a1020]/95 via-[#9d1b29]/82 to-[#0b347e]/35 md:via-[#9d1b29]/60 md:to-transparent'
                        : currentMain.themeTone === 'navy'
                        ? 'bg-gradient-to-l from-[#081c45]/95 via-[#0b347e]/82 to-[#0b347e]/35 md:via-[#0b347e]/58 md:to-transparent'
                        : 'bg-gradient-to-l from-[#0b347e]/95 via-[#1554b9]/80 to-[#0b347e]/30 md:via-[#1554b9]/52 md:to-transparent'
                    }`}
                  />
                </>
              ) : (
                <div className={`absolute inset-0 ${TONE_CLASSES[currentMain.themeTone]}`}>
                  <div
                    aria-hidden="true"
                    className="w-64 h-64 rounded-full bg-white/10 absolute -top-20 -left-16 pointer-events-none"
                  />
                  <div
                    aria-hidden="true"
                    className="w-48 h-48 rounded-full bg-[#d9273e]/25 absolute -bottom-16 left-20 pointer-events-none"
                  />
                </div>
              )}

              {/* Brand Identity Strip — visible on ALL banners (mobile & desktop) */}
              <div className="relative z-10 flex items-center justify-between gap-3 px-5 sm:px-10 pt-4 sm:pt-5">
                <div className="inline-flex items-center gap-2 rounded-xl bg-white/95 px-2.5 py-1 shadow-md border border-white/60">
                  <BrandLogo
                    src={settings.brandLogoUrl}
                    alt="شعار معرض طابا"
                    className="h-7 sm:h-8 w-auto object-contain rounded-md"
                    priority="high"
                  />
                  <div className="leading-tight border-r border-slate-200 pr-2">
                    <div className="text-[11px] sm:text-xs font-extrabold text-[#0b347e]">
                      معرض طابا
                    </div>
                    <div className="text-[9px] sm:text-[10px] font-bold text-[#d9273e]">
                      TABA · منذ 2007
                    </div>
                  </div>
                </div>

                {currentMain.isOfferBanner && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400 text-[#0b235a] text-[11px] sm:text-xs font-extrabold shadow-md shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                    <span>العرض مستمر 3 أيام فقط</span>
                  </div>
                )}
              </div>

              {/* Main Banner Content */}
              <div className="relative z-10 w-full px-5 sm:px-10 pb-10 sm:pb-12 pt-3 flex flex-col sm:flex-row items-start sm:items-end justify-between gap-5 text-white">
                <div className="max-w-xl">
                  {currentMain.badgeText && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#d9273e] text-[11px] sm:text-xs font-extrabold text-white mb-2.5 shadow-sm">
                      <Sparkles className="w-3.5 h-3.5 text-amber-200" />
                      <span>{currentMain.badgeText}</span>
                      {currentMain.isOfferBanner && currentMain.offerExpiresAt && (
                        <span className="border-r border-white/35 pr-1.5 mr-0.5 tabular-nums">
                          حتى{' '}
                          {new Date(currentMain.offerExpiresAt).toLocaleDateString('ar-EG', {
                            day: 'numeric',
                            month: 'short',
                          })}
                        </span>
                      )}
                    </div>
                  )}
                  <h1 className="text-xl sm:text-3xl md:text-4xl font-extrabold leading-tight text-balance drop-shadow-sm">
                    {currentMain.title}
                  </h1>
                  <p className="mt-2 text-xs sm:text-sm md:text-base text-white/95 leading-relaxed max-w-lg drop-shadow-xs">
                    {currentMain.subtitle}
                  </p>
                  {currentMain.isOfferBanner && !currentMain.subtitle.includes('3 أيام') && (
                    <p className="mt-1.5 text-xs font-extrabold text-amber-200">
                      العروض سارية لمدة 3 أيام فقط من تاريخ بداية العرض.
                    </p>
                  )}
                  <div className="mt-4 sm:mt-5 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onBannerAction(currentMain)}
                      className="px-5 py-2.5 rounded-xl bg-[#0b347e] text-white hover:bg-[#08265d] border border-white/30 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap cursor-pointer shadow-[0_8px_20px_rgba(8,28,69,0.38)]"
                    >
                      {currentMain.ctaText}
                    </button>
                  </div>
                </div>

                {mainSlides.length > 1 && (
                  <div className="flex items-center gap-2 self-end">
                    <span className="px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-xs text-[11px] font-bold text-white/95 tabular-nums">
                      {safeIndex + 1} / {mainSlides.length}
                    </span>
                    <button
                      type="button"
                      onClick={goPrev}
                      aria-label="البانر السابق"
                      className="w-9 h-9 rounded-full bg-[#0b347e]/90 hover:bg-[#0b347e] border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={goNext}
                      aria-label="البانر التالي"
                      className="w-9 h-9 rounded-full bg-[#0b347e]/90 hover:bg-[#0b347e] border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>

          {mainSlides.length > 1 && (
            <div className="absolute bottom-3 inset-x-0 z-10 flex justify-center gap-1.5">
              {mainSlides.map((b, idx) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`صفحة بانر ${idx + 1}`}
                  className={`h-2.5 rounded-full transition-all cursor-pointer ${
                    idx === safeIndex
                      ? 'w-7 bg-[#d9273e]'
                      : 'w-2.5 bg-white/75 hover:bg-white'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Side-by-Side Promo Banners underneath (in three-blocks mode) */}
      {sideBanners.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
          {sideBanners.map((ban) => {
            const showSideImg = Boolean(ban.imageUrl && !failedImageIds[ban.id]);
            return (
              <div
                key={ban.id}
                onClick={() => onBannerAction(ban)}
                className="relative rounded-[18px] overflow-hidden min-h-[195px] sm:min-h-[225px] flex flex-col justify-between p-5 sm:p-6 text-white shadow-[0_10px_26px_rgba(20,45,90,0.12)] cursor-pointer group transition-transform duration-200 hover:-translate-y-0.5"
              >
                {showSideImg ? (
                  <>
                    <img
                      src={ban.imageUrl}
                      alt={`${ban.title} — معرض طابا`}
                      referrerPolicy="no-referrer"
                      onError={() => markImageFailed(ban.id)}
                      className="absolute inset-0 w-full h-full object-cover object-left md:object-center"
                    />
                    <div
                      className={`absolute inset-0 ${
                        ban.themeTone === 'crimson'
                          ? 'bg-gradient-to-l from-[#7a1020]/95 via-[#9d1b29]/80 to-[#0b347e]/30'
                          : 'bg-gradient-to-l from-[#0b347e]/95 via-[#1554b9]/80 to-transparent'
                      }`}
                    />
                  </>
                ) : (
                  <div className={`absolute inset-0 ${TONE_CLASSES[ban.themeTone]}`} />
                )}

                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-2 py-0.5 shadow-sm">
                    <BrandLogo
                      src={settings.brandLogoUrl}
                      alt="شعار معرض طابا"
                      className="h-5 w-auto object-contain rounded"
                    />
                    <span className="text-[10px] font-extrabold text-[#0b347e]">طابا</span>
                  </div>
                  {ban.isOfferBanner && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-[#0b235a] text-[10px] font-extrabold">
                      <Clock className="w-3 h-3" />
                      <span>3 أيام فقط</span>
                    </span>
                  )}
                </div>

                <div className="relative z-10 space-y-2 max-w-[85%] sm:max-w-[78%] pt-3">
                  {ban.badgeText && (
                    <div className="inline-block px-2.5 py-0.5 rounded-full bg-[#d9273e] text-[11px] font-bold text-white shadow-xs">
                      {ban.badgeText}
                      {ban.isOfferBanner && ban.offerExpiresAt && (
                        <span>
                          {' '}
                          · حتى{' '}
                          {new Date(ban.offerExpiresAt).toLocaleDateString('ar-EG', {
                            day: 'numeric',
                            month: 'short',
                          })}
                        </span>
                      )}
                    </div>
                  )}
                  <h2 className="text-lg sm:text-2xl font-extrabold leading-snug drop-shadow-sm">
                    {ban.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-white/95 leading-relaxed drop-shadow-xs">
                    {ban.subtitle}
                  </p>
                  <div className="pt-1">
                    <span className="inline-block px-4 py-1.5 rounded-lg bg-[#0b347e] text-white group-hover:bg-[#08265d] border border-white/30 text-xs font-extrabold transition-colors shadow-md">
                      {ban.ctaText}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
