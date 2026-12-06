import type { Metadata } from 'next';
import Image from 'next/image';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchGallery, fetchHospitalSettings } from '@/lib/bff-client';
import { buildLocalizedMetadata } from '@/lib/seo';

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
    path: '/gallery',
    title: `${dict.nav.gallery} | ${hospital.hospitalName}`,
    description: hospital.aboutSummary,
  });
}

export default async function GalleryPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const items = await fetchGallery(locale);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">{dict.nav.gallery}</h1>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        {items.map((item) => (
          <Card key={item.id} className="overflow-hidden p-0">
            <Image
              src={item.imageUrl}
              alt={item.title}
              width={800}
              height={480}
              className="h-56 w-full object-cover"
            />
            <div className="p-5">
              <Badge>{item.category}</Badge>
              <h2 className="mt-2 text-lg font-bold text-slate-900">{item.title}</h2>
              <p className="mt-1 text-sm text-slate-600">{item.caption}</p>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
