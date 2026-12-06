'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { PhoneCall, Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  HospitalPublicSettings,
  LOCALE_METADATA,
  SUPPORTED_LOCALES,
  SupportedLocale,
  getDictionary,
} from '@hospital-website/shared';

export function SiteHeader({
  locale,
  hospital,
}: {
  locale: SupportedLocale;
  hospital: HospitalPublicSettings;
}) {
  const dict = getDictionary(locale);
  const pathname = usePathname() || `/${locale}`;
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');

  const buildLocaleHref = (targetLocale: SupportedLocale) => {
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length === 0) return `/${targetLocale}`;
    if (SUPPORTED_LOCALES.includes(segments[0] as SupportedLocale)) {
      segments[0] = targetLocale;
      return `/${segments.join('/')}`;
    }
    return `/${targetLocale}/${segments.join('/')}`;
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    router.push(`/${locale}/search?q=${encodeURIComponent(q)}`);
  };

  const navLinks = [
    { href: `/${locale}`, label: dict.nav.home },
    { href: `/${locale}/about`, label: dict.nav.about },
    { href: `/${locale}/departments`, label: dict.nav.departments },
    { href: `/${locale}/doctors`, label: dict.nav.doctors },
    { href: `/${locale}/services`, label: dict.nav.services },
    { href: `/${locale}/packages`, label: dict.nav.packages },
    { href: `/${locale}/blog`, label: dict.nav.blog },
    { href: `/${locale}/emergency`, label: dict.nav.emergency },
    { href: `/${locale}/insurance`, label: dict.nav.insurance },
    { href: `/${locale}/contact`, label: dict.nav.contact },
  ];

  return (
    <header className="border-b border-slate-200 bg-white">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-sky-800 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {dict.common.skipToContent}
      </a>

      <div className="bg-slate-900 px-4 py-2 text-xs text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-semibold text-red-300">
              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
              {dict.common.emergencyBanner}: {hospital.emergencyHelpline}
            </span>
            <span>
              {dict.common.ambulanceLabel}: <strong>{hospital.ambulanceHelpline}</strong>
            </span>
          </div>
          <nav aria-label={dict.common.languageSwitcher} className="flex items-center gap-2">
            <span className="text-slate-300">{dict.common.languageSwitcher}:</span>
            {SUPPORTED_LOCALES.map((code) => (
              <Link
                key={code}
                href={buildLocaleHref(code)}
                data-testid={`lang-switch-${code}`}
                aria-current={code === locale ? 'true' : undefined}
                className={`rounded px-2 py-0.5 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  code === locale
                    ? 'bg-white text-slate-900'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {LOCALE_METADATA[code].nativeLabel}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4">
        <Link
          href={`/${locale}`}
          className="text-lg font-bold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          {hospital.hospitalName}
          <span className="block text-xs font-normal text-slate-600">{hospital.tagline}</span>
        </Link>

        <form onSubmit={handleSearch} role="search" className="flex w-full max-w-md items-center gap-2">
          <label htmlFor="site-search-input" className="sr-only">
            {dict.common.searchPlaceholder}
          </label>
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500"
              aria-hidden="true"
            />
            <input
              id="site-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={dict.common.searchPlaceholder}
              className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
            />
          </div>
          <button
            type="submit"
            className="rounded-md bg-sky-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            {dict.common.searchButton}
          </button>
        </form>

        <div className="flex items-center gap-2">
          <Link
            href={`/${locale}/portal`}
            className="rounded-md border border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            {dict.common.patientPortal}
          </Link>
          <Link
            href={`/${locale}/book`}
            className="rounded-md bg-sky-800 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            {dict.common.bookAppointment}
          </Link>
        </div>
      </div>

      <nav aria-label="Primary" className="border-t border-slate-100 bg-slate-50">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-1 px-4 py-2">
          {navLinks.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                  active
                    ? 'bg-sky-700 text-white'
                    : 'text-slate-700 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
