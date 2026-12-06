import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Card } from '@/components/ui/primitives';
import { fetchFaqs, fetchHospitalSettings } from '@/lib/bff-client';
import { buildFaqJsonLd, buildLocalizedMetadata, serializeSafeJsonLd } from '@/lib/seo';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const hospital = await fetchHospitalSettings(locale);
  return buildLocalizedMetadata({
    locale,
    path: '/privacy',
    title: `${dict.nav.privacy} | ${hospital.hospitalName}`,
    description: hospital.privacyPolicySummary,
  });
}

export default async function PrivacyPolicyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const [hospital, faqs] = await Promise.all([
    fetchHospitalSettings(locale),
    fetchFaqs(locale),
  ]);

  const faqJsonLd = buildFaqJsonLd(faqs);

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(faqJsonLd) }}
      />

      <Card>
        <h1 className="text-3xl font-bold text-slate-900">
          {dict.nav.privacy} (DPDP Act 2023)
        </h1>
        <p className="mt-2 text-xs text-slate-500">Policy Version: {hospital.privacyPolicyVersion}</p>
        <p className="mt-4 text-sm leading-relaxed text-slate-700">
          {hospital.privacyPolicySummary}
        </p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-slate-700">
          <li>Explicit purpose-bound consent is recorded prior to processing enquiries or bookings.</li>
          <li>Clinical data remains solely in the Hospital Management System and is never duplicated or exposed in URLs or analytics.</li>
          <li>Patients may request personal data export or erasure in accordance with Indian law.</li>
        </ul>
      </Card>

      <section>
        <h2 className="text-2xl font-bold text-slate-900">Frequently Asked Questions</h2>
        <div className="mt-4 space-y-4">
          {faqs.map((faq) => (
            <Card key={faq.id}>
              <h3 className="text-base font-bold text-slate-900">{faq.question}</h3>
              <p className="mt-2 text-sm text-slate-700">{faq.answer}</p>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
