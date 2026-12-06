import type { Metadata } from 'next';
import Link from 'next/link';
import {
  DEFAULT_LOCALE,
  SupportedLocale,
  formatInrFromPaise,
  getDictionary,
  isSupportedLocale,
} from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import {
  fetchBlogs,
  fetchDepartments,
  fetchDoctors,
  fetchHospitalSettings,
  fetchPackages,
} from '@/lib/bff-client';
import { buildHospitalJsonLd, buildLocalizedMetadata, serializeSafeJsonLd } from '@/lib/seo';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const hospital = await fetchHospitalSettings(locale);
  return buildLocalizedMetadata({
    locale,
    path: '/',
    title: `${hospital.hospitalName} | ${hospital.city}`,
    description: hospital.aboutSummary,
  });
}

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);

  const [hospital, departments, doctorsRes, packages, blogs] = await Promise.all([
    fetchHospitalSettings(locale),
    fetchDepartments(locale),
    fetchDoctors(locale),
    fetchPackages(locale),
    fetchBlogs(locale),
  ]);

  const jsonLd = buildHospitalJsonLd(hospital);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(jsonLd) }}
      />

      <section className="bg-gradient-to-br from-sky-900 via-sky-800 to-slate-900 px-4 py-16 text-white">
        <div className="mx-auto max-w-7xl">
          <p className="inline-block rounded-full bg-sky-700/70 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-sky-100">
            {hospital.city} · {dict.common.emergencyBanner}
          </p>
          <h1 className="mt-4 max-w-3xl text-3xl font-bold tracking-tight md:text-5xl">
            {dict.home.heroTitle}
          </h1>
          <p className="mt-4 max-w-2xl text-base text-sky-100 md:text-lg">
            {dict.home.heroSubtitle}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href={`/${locale}/doctors`}
              className="rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-sky-900 hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {dict.home.findDoctor}
            </Link>
            <Link
              href={`/${locale}/emergency`}
              className="rounded-md border border-sky-300 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {dict.home.emergencyCta}
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-bold text-slate-900">{dict.home.featuredDepartments}</h2>
          <Link href={`/${locale}/departments`} className="text-sm font-semibold text-sky-700 hover:underline">
            {dict.nav.departments} →
          </Link>
        </div>
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {departments.slice(0, 4).map((dept) => (
            <Card key={dept.id}>
              <Badge>{dept.code}</Badge>
              <h3 className="mt-3 text-lg font-bold text-slate-900">{dept.name}</h3>
              <p className="mt-2 text-sm text-slate-600">{dept.summary}</p>
              <Link
                href={`/${locale}/departments/${dept.slug}`}
                className="mt-4 inline-block text-sm font-semibold text-sky-700 hover:underline"
              >
                {dict.common.viewDepartment} →
              </Link>
            </Card>
          ))}
        </div>
      </section>

      <section className="bg-slate-50 px-4 py-12">
        <div className="mx-auto max-w-7xl">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold text-slate-900">{dict.home.featuredDoctors}</h2>
            <Link href={`/${locale}/doctors`} className="text-sm font-semibold text-sky-700 hover:underline">
              {dict.nav.doctors} →
            </Link>
          </div>
          <div className="mt-6 grid gap-6 md:grid-cols-3">
            {doctorsRes.items.slice(0, 3).map((doc) => (
              <Card key={doc.id}>
                <Badge>{doc.departmentName}</Badge>
                <h3 className="mt-3 text-lg font-bold text-slate-900">{doc.fullName}</h3>
                <p className="text-sm text-sky-800">{doc.specialization}</p>
                <p className="mt-1 text-xs text-slate-600">{doc.qualification}</p>
                <p className="mt-3 text-sm font-medium text-slate-800">
                  {dict.common.consultationFee}: {formatInrFromPaise(doc.consultationFeeInr * 100)}
                </p>
                <Link
                  href={`/${locale}/doctors/${doc.slug}`}
                  className="mt-4 inline-block text-sm font-semibold text-sky-700 hover:underline"
                >
                  {dict.common.viewProfile} →
                </Link>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">{dict.home.packagesTitle}</h2>
            <div className="mt-4 space-y-4">
              {packages.map((pkg) => (
                <Card key={pkg.id}>
                  <h3 className="text-lg font-bold text-slate-900">{pkg.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{pkg.description}</p>
                  <p className="mt-2 text-sm font-semibold text-sky-800">
                    {formatInrFromPaise((pkg.discountedPriceInr ?? pkg.priceInr) * 100)}
                  </p>
                </Card>
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-2xl font-bold text-slate-900">{dict.home.latestArticles}</h2>
            <div className="mt-4 space-y-4">
              {blogs.map((blog) => (
                <Card key={blog.id}>
                  <Badge>{blog.category}</Badge>
                  <h3 className="mt-2 text-lg font-bold text-slate-900">{blog.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{blog.excerpt}</p>
                  <Link
                    href={`/${locale}/blog/${blog.slug}`}
                    className="mt-3 inline-block text-sm font-semibold text-sky-700 hover:underline"
                  >
                    Read article →
                  </Link>
                </Card>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
