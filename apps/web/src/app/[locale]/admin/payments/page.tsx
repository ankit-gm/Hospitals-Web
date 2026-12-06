import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, isSupportedLocale } from '@hospital-website/shared';
import { AdminPaymentsClient } from '@/components/admin/AdminPaymentsClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Staff Payment Reconciliation | Hospital Portal',
  robots: { index: false, follow: false, nocache: true },
};

export default async function AdminPaymentsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <AdminPaymentsClient locale={locale} />
    </div>
  );
}
