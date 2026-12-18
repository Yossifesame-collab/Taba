import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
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
  const touchStartXRef = useRef<number | null>(null);

  const displayMode = settings.theme.bannerDisplayMode ?? 'carousel-only';

  // Arrange active non-expired banners based on admin-selected displayMode:
  // - 'single-banner': show ONLY the first active banner (no flipping, no side cards)
  // - 'carousel-only': ALL active banners go into main flippable carousel (users flip through all pages)
  // - 'three-blocks': wide carousel on top + last 2 active banners side-by-side underneath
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

  if (!isBannersReady) {
    return (
      <section aria-label="البانرات الإعلانية" className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-4">
        <div className="rounded-[22px] min-h-[225px] sm:min-h-[285px] bg-gradient-to-l from-[#0b347e]/15 via-[#1554b9]/10 to-[#2563eb]/15 animate-pulse border border-slate-200/60 dark:border-[#29365a]" />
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

  return (
    <section aria-label="البانرات الإعلانية" className="mx-auto max-w-[1240px] px-3 sm:px-5 pt-4">
      {/* Main Wide Banner / Multi-page Flipping Carousel */}
      {currentMain && (
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative rounded-[22px] overflow-hidden shadow-[0_12px_32px_rgba(20,45,90,0.12)] min-h-[225px] sm:min-h-[285px] flex items-center select-none"
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={currentMain.id}
              initial={{ opacity: 0.35, scale: 1.01 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.35 }}
              transition={{ duration: 0.28, ease: 'easeOut' }}
              className="relative w-full min-h-[225px] sm:min-h-[285px] flex items-center"
            >
              {currentMain.imageUrl ? (
                <>
                  <img
                    src={currentMain.imageUrl}
                    alt={currentMain.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover object-left"
                  />
                  <div
                    className={`absolute inset-0 ${
                      currentMain.themeTone === 'crimson'
                        ? 'bg-gradient-to-l from-[#9d1b29]/95 via-[#d9273e]/72 to-transparent'
                        : 'bg-gradient-to-l from-[#0b347e]/95 via-[#1554b9]/72 to-transparent'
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

              <div className="relative z-10 w-full px-6 sm:px-12 py-8 sm:py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-white">
                <div className="max-w-xl">
                  {currentMain.badgeText && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#d9273e] text-xs font-extrabold text-white mb-2.5 shadow-sm">
                      <Sparkles className="w-3.5 h-3.5 text-amber-200" />
                      <span>{currentMain.badgeText}</span>
                    </div>
                  )}
                  <h1 className="text-2xl sm:text-4xl font-extrabold leading-tight text-balance drop-shadow-sm">
                    {currentMain.title}
                  </h1>
                  <p className="mt-2.5 text-sm sm:text-base text-white/95 leading-relaxed max-w-lg drop-shadow-xs">
                    {currentMain.subtitle}
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => onBannerAction(currentMain)}
                      className="px-5 py-2.5 rounded-xl bg-white text-[#0b347e] hover:bg-slate-100 text-sm font-extrabold transition-colors whitespace-nowrap cursor-pointer shadow-md"
                    >
                      {currentMain.ctaText}
                    </button>
                  </div>
                </div>

                {mainSlides.length > 1 && (
                  <div className="flex items-center gap-2 self-end sm:self-center">
                    <span className="px-2.5 py-1 rounded-full bg-black/30 backdrop-blur-xs text-[11px] font-bold text-white/90 tabular-nums">
                      {safeIndex + 1} / {mainSlides.length}
                    </span>
                    <button
                      type="button"
                      onClick={goPrev}
                      aria-label="البانر السابق"
                      className="w-9 h-9 rounded-full bg-[#0e3a8a]/85 hover:bg-[#0e3a8a] text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={goNext}
                      aria-label="البانر التالي"
                      className="w-9 h-9 rounded-full bg-[#0e3a8a]/85 hover:bg-[#0e3a8a] text-white flex items-center justify-center transition-colors cursor-pointer"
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
                      : 'w-2.5 bg-white/70 hover:bg-white'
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
          {sideBanners.map((ban) => (
            <div
              key={ban.id}
              onClick={() => onBannerAction(ban)}
              className="relative rounded-[18px] overflow-hidden min-h-[180px] sm:min-h-[210px] flex items-center p-6 sm:p-7 text-white shadow-[0_10px_26px_rgba(20,45,90,0.1)] cursor-pointer group transition-transform duration-200 hover:-translate-y-0.5"
            >
              {ban.imageUrl ? (
                <>
                  <img
                    src={ban.imageUrl}
                    alt={ban.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover object-left"
                  />
                  <div
                    className={`absolute inset-0 ${
                      ban.themeTone === 'crimson'
                        ? 'bg-gradient-to-l from-[#9d1b29]/95 via-[#d9273e]/75 to-transparent'
                        : 'bg-gradient-to-l from-[#0b347e]/95 via-[#1554b9]/78 to-transparent'
                    }`}
                  />
                </>
              ) : (
                <div className={`absolute inset-0 ${TONE_CLASSES[ban.themeTone]}`} />
              )}

              <div className="relative z-10 space-y-2 max-w-[75%] sm:max-w-[72%]">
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
                <h2 className="text-xl sm:text-2xl font-extrabold leading-snug drop-shadow-sm">
                  {ban.title}
                </h2>
                <p className="text-xs sm:text-sm text-white/95 leading-relaxed drop-shadow-xs">
                  {ban.subtitle}
                </p>
                <div className="pt-1">
                  <span className="inline-block px-4 py-1.5 rounded-lg bg-white text-[#0b347e] group-hover:bg-slate-100 text-xs font-extrabold transition-colors shadow-sm">
                    {ban.ctaText}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
