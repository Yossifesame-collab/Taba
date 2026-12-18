import React, { Suspense, useEffect } from 'react';
import { StorefrontPage } from './components/storefront/StorefrontPage';
import { TabaProvider, useTaba } from './context/TabaContext';

const AdminDashboard = React.lazy(() =>
  import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

function setOrUpdateMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setOrUpdateCanonical(href: string): void {
  if (typeof document === 'undefined' || !href) return;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

const OFFICIAL_SITE_ORIGIN = 'https://taba-store.com';
const DEFAULT_SEO_DESCRIPTION =
  'معرض طابا — كل احتياجات بيتك في مكان واحد منذ 2008. ورقيات، منظفات ومساحيق، بلاستيك، أدوات منزلية، وعناية شخصية مع توصيل سريع ودفع عند الاستلام.';

function resolveConfiguredSiteOrigin(): string {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SITE_URL
      ? String(import.meta.env.VITE_SITE_URL).trim()
      : '';
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  return OFFICIAL_SITE_ORIGIN;
}

const TabaRouter: React.FC = () => {
  const { currentView, settings } = useTaba();

  useEffect(() => {
    if (currentView === 'admin') {
      document.documentElement.classList.remove('dark');
    }
  }, [currentView]);

  useEffect(() => {
    const isAdmin = currentView === 'admin';
    const configuredUrl = settings.socialLinks?.websiteUrl?.trim();
    const baseOrigin =
      configuredUrl && /^https?:\/\//i.test(configuredUrl)
        ? configuredUrl.replace(/\/+$/, '')
        : resolveConfiguredSiteOrigin();

    const canonicalUrl = isAdmin ? `${baseOrigin}/#/admin` : `${baseOrigin}/`;

    const storeTitle = 'TABA | معرض طابا — كل احتياجات بيتك في مكان واحد';
    const adminTitle = 'لوحة إدارة معرض طابا | TABA';
    const rawTagline = settings.storeTagline?.trim() || '';
    const storeDesc = rawTagline.length >= 110 ? rawTagline : DEFAULT_SEO_DESCRIPTION;

    document.title = isAdmin ? adminTitle : storeTitle;
    setOrUpdateMetaTag(
      'name',
      'robots',
      isAdmin ? 'noindex, nofollow, noarchive' : 'index, follow, max-image-preview:large'
    );
    setOrUpdateMetaTag('name', 'description', storeDesc);
    setOrUpdateMetaTag('property', 'og:title', isAdmin ? adminTitle : storeTitle);
    setOrUpdateMetaTag('property', 'og:description', storeDesc);
    setOrUpdateMetaTag('name', 'twitter:title', isAdmin ? adminTitle : storeTitle);
    setOrUpdateMetaTag('name', 'twitter:description', storeDesc);

    if (canonicalUrl) {
      setOrUpdateCanonical(canonicalUrl);
      setOrUpdateMetaTag('property', 'og:url', canonicalUrl);
    }

    const logoCandidate = settings.brandLogoUrl?.trim();
    if (logoCandidate && !logoCandidate.startsWith('data:')) {
      const resolvedLogo = /^https?:\/\//i.test(logoCandidate)
        ? logoCandidate
        : baseOrigin
          ? `${baseOrigin}${logoCandidate.startsWith('/') ? '' : '/'}${logoCandidate}`
          : logoCandidate;
      setOrUpdateMetaTag('property', 'og:image', resolvedLogo);
      setOrUpdateMetaTag('name', 'twitter:image', resolvedLogo);
    }
  }, [currentView, settings.brandLogoUrl, settings.socialLinks?.websiteUrl, settings.storeTagline]);

  if (currentView === 'admin') {
    return (
      <Suspense
        fallback={
          <div
            dir="rtl"
            className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-50 text-slate-800 px-4"
          >
            <div className="w-10 h-10 rounded-full border-4 border-[#1554b9] border-t-transparent animate-spin" />
            <p className="text-sm font-bold text-[#0b347e]">جاري تحميل لوحة إدارة معرض طابا...</p>
          </div>
        }
      >
        <AdminDashboard />
      </Suspense>
    );
  }

  return <StorefrontPage />;
};

export default function App() {
  return (
    <TabaProvider>
      <TabaRouter />
    </TabaProvider>
  );
}
