import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  DEFAULT_LOCALE,
  SupportedLocale,
  formatInrFromPaise,
  getDictionary,
  isSupportedLocale,
} from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchDoctorDetail, fetchHospitalSettings } from '@/lib/bff-client';
import { buildLocalizedMetadata, buildPhysicianJsonLd, serializeSafeJsonLd } from '@/lib/seo';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const doctor = await fetchDoctorDetail(slug, locale);
  const hospital = await fetchHospitalSettings(locale);
  return buildLocalizedMetadata({
    locale,
    path: `/doctors/${slug}`,
    title: `${doctor?.fullName ?? slug} | ${hospital.hospitalName}`,
    description: doctor?.specialization ?? hospital.aboutSummary,
  });
}

export default async function DoctorDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: raw, slug } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const [doctor, hospital] = await Promise.all([
    fetchDoctorDetail(slug, locale),
    fetchHospitalSettings(locale),
  ]);

  if (!doctor) {
    notFound();
  }

  const jsonLd = buildPhysicianJsonLd(doctor, hospital.hospitalName);

  return (
    <div className="mx-auto max-w-4xl px-4 py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(jsonLd) }}
      />

      <Card>
        <Badge>{doctor.departmentName}</Badge>
        <h1 className="mt-3 text-3xl font-bold text-slate-900">{doctor.fullName}</h1>
        <p className="mt-1 text-lg font-medium text-sky-800">{doctor.designation}</p>
        <p className="mt-1 text-sm text-slate-600">{doctor.qualification}</p>

        <dl className="mt-6 grid gap-4 rounded-md bg-slate-50 p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-slate-900">{dict.common.experience}</dt>
            <dd className="text-slate-700">{doctor.experienceYears}+ years</dd>
          </div>
          <div>
            <dt className="font-semibold text-slate-900">{dict.common.consultationFee}</dt>
            <dd className="text-slate-700">{formatInrFromPaise(doctor.consultationFeeInr * 100)}</dd>
          </div>
          <div>
            <dt className="font-semibold text-slate-900">{dict.common.timings}</dt>
            <dd className="text-slate-700">{doctor.timingsSummary}</dd>
          </div>
          <div>
            <dt className="font-semibold text-slate-900">{dict.common.languages}</dt>
            <dd className="text-slate-700">{doctor.languagesSpoken}</dd>
          </div>
        </dl>

        <div className="mt-6">
          <h2 className="text-lg font-bold text-slate-900">Clinical Profile</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-700">{doctor.bioText}</p>
        </div>

        <div className="mt-6">
          <Link
            href={`/${locale}/book?doctor=${doctor.slug}`}
            className="inline-flex items-center justify-center rounded-md bg-sky-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            {dict.common.bookAppointment}
          </Link>
        </div>
      </Card>
    </div>
  );
}
