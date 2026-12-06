import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { PrivacyCenterClient } from '@/components/portal/PrivacyCenterClient';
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
    path: '/privacy-center',
    title: dict.portal.privacyCenterTitle,
    description: dict.portal.privacyCenterSubtitle,
  });
}

export default async function PrivacyCenterPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <PrivacyCenterClient locale={locale} />
    </div>
  );
}
