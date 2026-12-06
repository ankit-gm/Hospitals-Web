import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { PortalLoginClient } from '@/components/portal/PortalLoginClient';
import { buildLocalizedMetadata } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  return buildLocalizedMetadata({
    locale,
    path: '/portal/login',
    title: dict.portal.otpLoginTitle,
    description: dict.portal.otpLoginSubtitle,
  });
}

export default async function PortalLoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ expired?: string }>;
}) {
  const { locale: raw } = await params;
  const { expired } = await searchParams;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;

  return (
    <div className="mx-auto max-w-4xl px-4 py-12">
      <PortalLoginClient locale={locale} expiredNotice={expired === '1'} />
    </div>
  );
}
