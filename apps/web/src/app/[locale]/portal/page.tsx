import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { PortalDashboardClient } from '@/components/portal/PortalDashboardClient';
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
    path: '/portal',
    title: dict.common.patientPortal,
    description: dict.portal.otpLoginSubtitle,
  });
}

export default async function PortalPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <PortalDashboardClient locale={locale} />
    </div>
  );
}
