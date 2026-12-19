import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTaba } from '../../context/TabaContext';
import { resolveSiteTheme } from '../../utils/themePresets';
import { BrandLogo } from '../BrandLogo';

export const SPLASH_SEEN_KEY = 'taba_splash_seen_v2';

interface BubbleSpec {
  id: number;
  left: string;
  size: number;
  duration: string;
  delay: string;
  sway: string;
  opacity: number;
  iridescent: boolean;
}

// Soap bubbles (detergents & cleanliness) — pure CSS gradients, interactive pop on tap
const SOAP_BUBBLES: BubbleSpec[] = [
  { id: 1, left: '5%', size: 52, duration: '14s', delay: '-2.2s', sway: '22px', opacity: 0.72, iridescent: true },
  { id: 2, left: '12%', size: 24, duration: '10.6s', delay: '-6.8s', sway: '-16px', opacity: 0.82, iridescent: false },
  { id: 3, left: '20%', size: 68, duration: '17.5s', delay: '-9.4s', sway: '28px', opacity: 0.56, iridescent: true },
  { id: 4, left: '30%', size: 30, duration: '12.2s', delay: '-4.1s', sway: '-18px', opacity: 0.78, iridescent: false },
  { id: 5, left: '42%', size: 18, duration: '9.6s', delay: '-7.6s', sway: '14px', opacity: 0.68, iridescent: true },
  { id: 6, left: '61%', size: 58, duration: '15.8s', delay: '-1.8s', sway: '-24px', opacity: 0.6, iridescent: true },
  { id: 7, left: '72%', size: 28, duration: '11.4s', delay: '-8.3s', sway: '20px', opacity: 0.8, iridescent: false },
  { id: 8, left: '81%', size: 74, duration: '19s', delay: '-5.2s', sway: '-26px', opacity: 0.52, iridescent: true },
  { id: 9, left: '89%', size: 34, duration: '12.9s', delay: '-10.4s', sway: '18px', opacity: 0.76, iridescent: true },
  { id: 10, left: '94%', size: 22, duration: '10.2s', delay: '-3.5s', sway: '-12px', opacity: 0.74, iridescent: false },
  { id: 11, left: '16%', size: 38, duration: '13.4s', delay: '-11.5s', sway: '20px', opacity: 0.62, iridescent: true },
  { id: 12, left: '85%', size: 42, duration: '14.8s', delay: '-0.8s', sway: '-20px', opacity: 0.64, iridescent: false },
];

// Cleanliness 4-point sparkles twinkling softly around the bubbles
const SHINE_SPARKLES = [
  { left: '13%', top: '26%', size: 16, duration: '3.6s', delay: '-0.8s' },
  { left: '24%', top: '58%', size: 12, duration: '4.2s', delay: '-2.1s' },
  { left: '76%', top: '22%', size: 18, duration: '3.9s', delay: '-1.4s' },
  { left: '86%', top: '52%', size: 14, duration: '4.5s', delay: '-3.0s' },
  { left: '33%', top: '19%', size: 11, duration: '3.4s', delay: '-2.6s' },
  { left: '67%', top: '68%', size: 13, duration: '4.1s', delay: '-0.3s' },
];

// Abstract fluttering silk wisps evoking soft tissues/paper goods (zero product images)
const TISSUE_WISPS = [
  { top: '16%', width: 120, duration: '19s', delay: '-3s', opacity: 0.22 },
  { top: '42%', width: 92, duration: '24s', delay: '-11s', opacity: 0.16 },
  { top: '66%', width: 136, duration: '21s', delay: '-7s', opacity: 0.19 },
];

// Minimal rounded geometric outlines evoking modern molded plastics/homeware organization
const HOMEWARE_SHAPES = [
  { left: '8%', top: '14%', size: 78, radius: '26px', duration: '13s', delay: '-2s', rotate: 12 },
  { left: '86%', top: '16%', size: 68, radius: '22px', duration: '15s', delay: '-6s', rotate: -18 },
  { left: '11%', top: '64%', size: 54, radius: '18px', duration: '11s', delay: '-4s', rotate: 24 },
  { left: '83%', top: '62%', size: 86, radius: '28px', duration: '16s', delay: '-9s', rotate: -10 },
];

// Seamless double-width cloud-soft horizon waves (period = 1440px, total viewBox = 2880px)
const WAVE_PATH_CLOUD =
  'M0,108 C140,62 280,62 400,104 C540,54 700,58 840,102 C980,60 1120,58 1260,104 C1330,80 1390,82 1440,108 C1580,62 1720,62 1840,104 C1980,54 2140,58 2280,102 C2420,60 2560,58 2700,104 C2770,80 2830,82 2880,108 L2880,220 L0,220 Z';
const WAVE_PATH_SILK =
  'M0,136 C240,78 480,186 720,132 C960,78 1200,186 1440,136 C1680,78 1920,186 2160,132 C2400,78 2640,186 2880,136 L2880,220 L0,220 Z';
const WAVE_PATH_CREST =
  'M0,160 C260,198 460,114 720,158 C980,202 1180,114 1440,160 C1700,198 1900,114 2160,158 C2420,202 2620,114 2880,160 L2880,220 L0,220 Z';

export const SplashOverlay: React.FC = () => {
  const { settings } = useTaba();
  const resolved = resolveSiteTheme(settings.theme);
  const isMono = settings.theme.colorPreset === 'black-white';

  const [visible, setVisible] = useState<boolean>(() => {
    if (!settings.splashEnabled) return false;
    try {
      return sessionStorage.getItem(SPLASH_SEEN_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [exiting, setExiting] = useState(false);
  const [poppedBubbles, setPoppedBubbles] = useState<number[]>([]);

  const exitTimerRef = useRef<number | null>(null);
  const popTimersRef = useRef<number[]>([]);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const parallaxRafRef = useRef<number | null>(null);

  const clearExitTimer = () => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!settings.splashEnabled) {
      clearExitTimer();
      setExiting(false);
      setVisible(false);
    }
  }, [settings.splashEnabled]);

  useEffect(() => {
    const handleForceOpen = () => {
      clearExitTimer();
      try {
        sessionStorage.removeItem(SPLASH_SEEN_KEY);
      } catch {
        // Ignore storage errors
      }
      setPoppedBubbles([]);
      setExiting(false);
      setVisible(true);
    };
    window.addEventListener('taba-open-splash', handleForceOpen);
    return () => {
      window.removeEventListener('taba-open-splash', handleForceOpen);
      clearExitTimer();
      popTimersRef.current.forEach((id) => window.clearTimeout(id));
      popTimersRef.current = [];
    };
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!rootRef.current || e.pointerType === 'touch') return;
    const x = (e.clientX / window.innerWidth - 0.5) * 2;
    const y = (e.clientY / window.innerHeight - 0.5) * 2;
    if (parallaxRafRef.current !== null) {
      window.cancelAnimationFrame(parallaxRafRef.current);
    }
    parallaxRafRef.current = window.requestAnimationFrame(() => {
      if (!rootRef.current) return;
      rootRef.current.style.setProperty('--splash-px', `${x.toFixed(3)}`);
      rootRef.current.style.setProperty('--splash-py', `${y.toFixed(3)}`);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (parallaxRafRef.current !== null) {
        window.cancelAnimationFrame(parallaxRafRef.current);
      }
    };
  }, []);

  const dismiss = useCallback(() => {
    if (exiting) return;
    try {
      sessionStorage.setItem(SPLASH_SEEN_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setExiting(true);
    clearExitTimer();
    exitTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      setExiting(false);
      exitTimerRef.current = null;
    }, 400);
  }, [exiting]);

  const handleBubblePop = (e: React.MouseEvent<HTMLButtonElement>, id: number) => {
    e.stopPropagation();
    if (poppedBubbles.includes(id)) return;
    setPoppedBubbles((prev) => [...prev, id]);
    const t = window.setTimeout(() => {
      setPoppedBubbles((prev) => prev.filter((item) => item !== id));
    }, 2200);
    popTimersRef.current.push(t);
  };

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        dismiss();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, dismiss]);

  if (!visible) return null;

  const ctaClasses = isMono
    ? 'bg-white text-neutral-950 hover:bg-neutral-100 shadow-[0_16px_38px_rgba(0,0,0,0.45)]'
    : 'bg-[#d9273e] text-white hover:bg-[#c02035] shadow-[0_16px_38px_rgba(217,39,62,0.42)]';

  const auroraTop = isMono
    ? 'radial-gradient(circle, rgba(255,255,255,0.20) 0%, rgba(212,212,216,0.06) 44%, transparent 72%)'
    : 'radial-gradient(circle, rgba(125,211,252,0.36) 0%, rgba(255,255,255,0.14) 38%, transparent 70%)';

  const auroraBottom = isMono
    ? 'radial-gradient(circle, rgba(161,161,170,0.18) 0%, rgba(82,82,91,0.08) 45%, transparent 74%)'
    : 'radial-gradient(circle, rgba(217,39,62,0.34) 0%, rgba(251,191,36,0.10) 44%, transparent 72%)';

  const beamGradient = isMono
    ? 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.16) 50%, transparent 100%)'
    : 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.22) 45%, rgba(186,230,253,0.14) 55%, transparent 100%)';

  const getBubbleStyle = (iridescent: boolean): string => {
    if (isMono) {
      return 'radial-gradient(circle at 30% 26%, rgba(255,255,255,0.88) 0%, rgba(255,255,255,0.16) 30%, rgba(255,255,255,0.04) 68%, rgba(255,255,255,0.32) 100%)';
    }
    return iridescent
      ? 'radial-gradient(circle at 30% 26%, rgba(255,255,255,0.92) 0%, rgba(186,230,253,0.28) 28%, rgba(244,114,182,0.12) 60%, rgba(167,243,208,0.18) 80%, rgba(255,255,255,0.38) 100%)'
      : 'radial-gradient(circle at 30% 26%, rgba(255,255,255,0.90) 0%, rgba(186,230,253,0.22) 34%, rgba(255,255,255,0.04) 68%, rgba(255,255,255,0.34) 100%)';
  };

  const rippleBorder = isMono ? 'border-white/30' : 'border-sky-200/45';
  const cloudFill = isMono ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.12)';
  const silkFill = isMono ? 'rgba(255,255,255,0.12)' : 'rgba(186,230,253,0.13)';
  const crestFill = isMono ? 'rgba(255,255,255,0.17)' : 'rgba(255,255,255,0.18)';
  const geoBorder = isMono ? 'border-white/15' : 'border-sky-100/20';

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="ترحيب معرض طابا"
      onClick={dismiss}
      onPointerMove={handlePointerMove}
      style={{ '--splash-px': '0', '--splash-py': '0' } as React.CSSProperties}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center p-6 overflow-hidden text-white select-none cursor-pointer ${resolved.splashGradient} ${
        exiting ? 'taba-splash-out pointer-events-none' : 'taba-splash-in'
      }`}
    >
      {/* 1. Living Aurora Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          transform:
            'translate3d(calc(var(--splash-px) * -14px), calc(var(--splash-py) * -10px), 0)',
          transition: 'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <div
          className="taba-splash-aurora absolute -top-[22vh] -right-[14vw] w-[68vmax] h-[68vmax] rounded-full"
          style={{ background: auroraTop }}
        />
        <div
          className="taba-splash-aurora-rev absolute -bottom-[20vh] -left-[16vw] w-[70vmax] h-[70vmax] rounded-full"
          style={{ background: auroraBottom }}
        />
      </div>

      {/* 2. Sweeping Clean Sunlight Beam */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="taba-splash-beam absolute -top-[20%] left-0 h-[140%] w-[34vw] min-w-[240px]"
          style={{ background: beamGradient }}
        />
      </div>

      {/* 3. Subtle Geometric Molded Outlines (abstract nod to organized plastics/homeware — no products) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          transform:
            'translate3d(calc(var(--splash-px) * -9px), calc(var(--splash-py) * -7px), 0)',
          transition: 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {HOMEWARE_SHAPES.map((s, idx) => (
          <span
            key={idx}
            className={`taba-splash-geo absolute border ${geoBorder} bg-white/[0.03]`}
            style={{
              left: s.left,
              top: s.top,
              width: `${s.size}px`,
              height: `${s.size}px`,
              borderRadius: s.radius,
              animationDuration: s.duration,
              animationDelay: s.delay,
              rotate: `${s.rotate}deg`,
            }}
          />
        ))}
      </div>

      {/* 4. Floating Silky Tissue Wisps (abstract nod to tissues & paper softness — no products) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {TISSUE_WISPS.map((w, idx) => (
          <svg
            key={idx}
            viewBox="0 0 140 36"
            className="taba-splash-tissue absolute left-0"
            style={
              {
                top: w.top,
                width: `${w.width}px`,
                height: 'auto',
                animationDuration: w.duration,
                animationDelay: w.delay,
                '--wisp-opacity': String(w.opacity),
              } as React.CSSProperties
            }
            fill="none"
          >
            <path
              d="M4,24 C28,4 58,34 88,12 C108,2 124,18 136,10"
              stroke="rgba(255,255,255,0.85)"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M14,29 C38,12 64,36 94,18 C110,9 124,22 134,16"
              stroke="rgba(255,255,255,0.45)"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
        ))}
      </div>

      {/* 5. Twinkling Cleanliness Sparkles */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {SHINE_SPARKLES.map((sp, idx) => (
          <svg
            key={idx}
            viewBox="0 0 24 24"
            className="taba-splash-sparkle absolute"
            style={{
              left: sp.left,
              top: sp.top,
              width: `${sp.size}px`,
              height: `${sp.size}px`,
              animationDuration: sp.duration,
              animationDelay: sp.delay,
            }}
            fill={isMono ? 'rgba(255,255,255,0.88)' : 'rgba(254,243,199,0.92)'}
          >
            <path d="M12 0 L14.4 9.6 L24 12 L14.4 14.4 L12 24 L9.6 14.4 L0 12 L9.6 9.6 Z" />
          </svg>
        ))}
      </div>

      {/* 6. Soft Iridescent Soap Bubbles (detergents & freshness — interactive pop!) */}
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none"
        style={{
          transform:
            'translate3d(calc(var(--splash-px) * 18px), calc(var(--splash-py) * 12px), 0)',
          transition: 'transform 0.45s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {SOAP_BUBBLES.map((b) => {
          const isPopped = poppedBubbles.includes(b.id);
          return (
            <div
              key={b.id}
              className="taba-splash-bubble absolute bottom-0"
              style={
                {
                  left: b.left,
                  width: `${b.size}px`,
                  height: `${b.size}px`,
                  animationDuration: b.duration,
                  animationDelay: b.delay,
                  '--bubble-sway': b.sway,
                  '--bubble-opacity': String(b.opacity),
                } as React.CSSProperties
              }
            >
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                onClick={(e) => handleBubblePop(e, b.id)}
                className={`pointer-events-auto relative w-full h-full rounded-full border border-white/40 cursor-pointer focus:outline-none transition-transform duration-150 hover:scale-110 ${
                  isPopped ? 'taba-splash-bubble-pop' : ''
                }`}
                style={{
                  background: getBubbleStyle(b.iridescent),
                  boxShadow:
                    'inset 0 2px 8px rgba(255,255,255,0.58), inset 0 -3px 10px rgba(255,255,255,0.16)',
                }}
              >
                {/* Crisp Soap-Bubble Specular Glint */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-[18%] left-[22%] w-[26%] h-[18%] rounded-full bg-white/85 -rotate-35"
                />
              </button>
            </div>
          );
        })}
      </div>

      {/* 7. Soft Baby-Care Cloud Horizon + Flowing Silk Waves */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[30vh] min-h-[170px] max-h-[270px] overflow-hidden"
      >
        {/* Billowy Soft Clouds (abstract nod to diapers/baby-care softness) */}
        <svg
          viewBox="0 0 2880 220"
          preserveAspectRatio="none"
          className="taba-splash-wave-3 absolute bottom-0 left-0 h-full w-[200%]"
        >
          <path d={WAVE_PATH_CLOUD} fill={cloudFill} />
        </svg>
        {/* Flowing Silk Wave */}
        <svg
          viewBox="0 0 2880 220"
          preserveAspectRatio="none"
          className="taba-splash-wave-2 absolute bottom-0 left-0 h-[88%] w-[200%]"
        >
          <path d={WAVE_PATH_SILK} fill={silkFill} />
        </svg>
        {/* Crisp Forefront Crest */}
        <svg
          viewBox="0 0 2880 220"
          preserveAspectRatio="none"
          className="taba-splash-wave-1 absolute bottom-0 left-0 h-[78%] w-[200%]"
        >
          <path d={WAVE_PATH_CREST} fill={crestFill} />
        </svg>
      </div>

      {/* Quiet Top Corner Skip Control */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          dismiss();
        }}
        className="absolute top-5 left-5 z-20 px-4 py-2 text-xs sm:text-sm font-semibold text-white/85 hover:text-white transition-colors duration-150 cursor-pointer whitespace-nowrap"
      >
        تخطي
      </button>

      {/* Main Centered Editorial Showcase */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 flex flex-col items-center text-center gap-5 max-w-xl cursor-default -mt-6 sm:-mt-8"
      >
        {/* Clean Unboxed Heritage Line */}
        <div className="taba-splash-rise-1 flex items-center gap-3 text-xs sm:text-sm font-bold tracking-wide">
          <span
            aria-hidden="true"
            className={`taba-splash-rule h-px w-8 sm:w-14 origin-left ${
              isMono ? 'bg-white/50' : 'bg-amber-200/80'
            }`}
          />
          <span className={isMono ? 'text-neutral-100' : 'text-amber-100'}>
            <span className="tabular-nums">2007</span>
            <span className="mx-1.5 opacity-60">—</span>
            <span className="tabular-nums">2026</span>
            <span className="mx-2 opacity-50">·</span>
            19 عامًا من الثقة
          </span>
          <span
            aria-hidden="true"
            className={`taba-splash-rule h-px w-8 sm:w-14 origin-right ${
              isMono ? 'bg-white/50' : 'bg-amber-200/80'
            }`}
          />
        </div>

        {/* Logo Plinth with Clean Water-Ripple Pulse & Glossy Sheen */}
        <div
          className="relative flex items-center justify-center my-1"
          style={{
            transform:
              'translate3d(calc(var(--splash-px) * -6px), calc(var(--splash-py) * -5px), 0)',
            transition: 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <span
            aria-hidden="true"
            className={`taba-splash-ripple-1 pointer-events-none absolute top-1/2 left-1/2 w-[230px] h-[230px] sm:w-[270px] sm:h-[270px] rounded-full border ${rippleBorder}`}
          />
          <span
            aria-hidden="true"
            className={`taba-splash-ripple-2 pointer-events-none absolute top-1/2 left-1/2 w-[230px] h-[230px] sm:w-[270px] sm:h-[270px] rounded-full border ${rippleBorder}`}
          />

          <span
            aria-hidden="true"
            className="taba-splash-halo pointer-events-none absolute -inset-4 rounded-[38px]"
            style={{
              background: isMono
                ? 'radial-gradient(circle, rgba(255,255,255,0.22) 0%, transparent 72%)'
                : 'radial-gradient(circle, rgba(255,255,255,0.34) 0%, rgba(186,230,253,0.14) 45%, transparent 74%)',
            }}
          />

          <div
            className={`taba-splash-logo-in relative overflow-hidden bg-white/95 rounded-[30px] px-9 sm:px-12 py-5 sm:py-6 shadow-[0_26px_65px_rgba(0,0,0,0.36)] ${
              isMono ? 'ring-1 ring-white/50' : 'ring-4 ring-white/35'
            }`}
          >
            <span
              aria-hidden="true"
              className="taba-splash-sheen pointer-events-none absolute inset-y-0 -left-12 w-20 bg-gradient-to-r from-transparent via-white/80 to-transparent"
            />
            <BrandLogo
              src={settings.brandLogoUrl}
              alt="شعار معرض طابا"
              priority="high"
              className="relative z-10 h-24 sm:h-32 w-auto object-contain block"
            />
          </div>
        </div>

        {/* Display Headline */}
        <h1 className="taba-splash-rise-2 mt-1 text-3xl sm:text-5xl font-extrabold tracking-tight text-balance drop-shadow-[0_6px_22px_rgba(0,0,0,0.26)]">
          {settings.splashTitle || 'شكرًا لثقتكم بنا'}
        </h1>

        {/* Supporting Brand Promise */}
        <p className="taba-splash-rise-3 text-base sm:text-xl text-white/92 max-w-lg leading-relaxed text-balance">
          {settings.splashSubtitle ||
            'على مدار 19 عامًا منذ 2007 من الثقة.. ونعدكم دائمًا بالأفضل. طابا الأقرب ليك.'}
        </p>

        {/* Primary CTA */}
        <button
          type="button"
          onClick={dismiss}
          className={`taba-splash-rise-4 group relative overflow-hidden mt-2 inline-flex items-center gap-2.5 px-11 py-3.5 rounded-full text-lg font-extrabold transition-transform duration-150 hover:scale-[1.035] active:scale-[0.97] cursor-pointer whitespace-nowrap ${ctaClasses}`}
        >
          <span
            aria-hidden="true"
            className="taba-splash-btn-shimmer pointer-events-none absolute inset-y-0 -left-10 w-14 bg-gradient-to-r from-transparent via-white/40 to-transparent"
          />
          <span className="relative z-10">{settings.splashButtonText || 'أكمل التسوق'}</span>
          <ArrowLeft className="relative z-10 w-5 h-5 transition-transform duration-150 group-hover:-translate-x-1" />
        </button>

        {/* Quiet Helper Hint */}
        <button
          type="button"
          onClick={dismiss}
          className="taba-splash-rise-4 text-xs text-white/70 hover:text-white transition-colors duration-150 cursor-pointer"
        >
          اضغط في أي مكان للدخول إلى المتجر
        </button>
      </div>
    </div>
  );
};
