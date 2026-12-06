import type { Metadata } from 'next';
import {
  HospitalPublicSettings,
  PublicDoctorDto,
  PublicFaqDto,
  SUPPORTED_LOCALES,
  SupportedLocale,
} from '@hospital-website/shared';

function getSiteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3100';
}

export function buildLocalizedMetadata(params: {
  locale: SupportedLocale;
  path: string;
  title: string;
  description: string;
}): Metadata {
  const baseUrl = getSiteUrl();
  const cleanPath = params.path.startsWith('/') ? params.path : `/${params.path}`;
  const suffix = cleanPath === '/' ? '' : cleanPath;

  const languages: Record<string, string> = {};
  for (const loc of SUPPORTED_LOCALES) {
    languages[loc] = `${baseUrl}/${loc}${suffix}`;
  }
  languages['x-default'] = `${baseUrl}/en${suffix}`;

  const canonical = `${baseUrl}/${params.locale}${suffix}`;

  return {
    title: params.title,
    description: params.description,
    alternates: {
      canonical,
      languages,
    },
    openGraph: {
      title: params.title,
      description: params.description,
      url: canonical,
      locale: params.locale === 'hi' ? 'hi_IN' : 'en_IN',
      type: 'website',
    },
  };
}

export function buildHospitalJsonLd(hospital: HospitalPublicSettings) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Hospital',
    name: hospital.hospitalName,
    description: hospital.aboutSummary,
    url: getSiteUrl(),
    telephone: hospital.emergencyHelpline,
    email: hospital.email,
    address: {
      '@type': 'PostalAddress',
      streetAddress: hospital.address,
      addressLocality: hospital.city,
      addressCountry: 'IN',
    },
  };
}

export function buildPhysicianJsonLd(doctor: PublicDoctorDto, hospitalName: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Physician',
    name: doctor.fullName,
    medicalSpecialty: doctor.specialization,
    description: doctor.bioText || doctor.designation,
    worksFor: {
      '@type': 'Hospital',
      name: hospitalName,
    },
  };
}

export function serializeSafeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildFaqJsonLd(faqs: PublicFaqDto[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };
}
