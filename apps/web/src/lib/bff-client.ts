import {
  DEFAULT_LOCALE,
  HospitalPublicSettings,
  PublicBlogDto,
  PublicCareerDto,
  PublicDepartmentDto,
  PublicDoctorDto,
  PublicFaqDto,
  PublicGalleryItemDto,
  PublicHealthPackageDto,
  PublicInsuranceTpaDto,
  PublicSearchResultDto,
  PublicServiceDto,
  SupportedLocale,
  getDefaultCatalog,
} from '@hospital-website/shared';

function getBffBaseUrl(): string {
  return (
    process.env.BFF_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_BFF_URL ||
    'http://localhost:4100/api/v1'
  );
}

async function fetchPublic<T>(path: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(`${getBffBaseUrl()}${path}`, {
      next: { revalidate: 300, tags: ['cms-public'] },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

export async function fetchHospitalSettings(
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<HospitalPublicSettings> {
  return fetchPublic(`/public/hospital?locale=${locale}`, getDefaultCatalog(locale).hospital);
}

export async function fetchDepartments(
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicDepartmentDto[]> {
  return fetchPublic(`/public/departments?locale=${locale}`, getDefaultCatalog(locale).departments);
}

export async function fetchDepartmentDetail(
  slug: string,
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<{ department: PublicDepartmentDto; doctors: PublicDoctorDto[] } | null> {
  const cat = getDefaultCatalog(locale);
  const dept = cat.departments.find((d) => d.slug === slug);
  const fallback = dept
    ? { department: dept, doctors: cat.doctors.filter((doc) => doc.departmentSlug === slug) }
    : null;
  return fetchPublic(`/public/departments/${encodeURIComponent(slug)}?locale=${locale}`, fallback);
}

export async function fetchDoctors(
  locale: SupportedLocale = DEFAULT_LOCALE,
  department?: string,
  q?: string,
): Promise<{ items: PublicDoctorDto[]; total: number }> {
  const params = new URLSearchParams({ locale });
  if (department) params.set('department', department);
  if (q) params.set('q', q);
  const items = getDefaultCatalog(locale).doctors;
  return fetchPublic(`/public/doctors?${params.toString()}`, { items, total: items.length });
}

export async function fetchDoctorDetail(
  slug: string,
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicDoctorDto | null> {
  const fallback = getDefaultCatalog(locale).doctors.find((d) => d.slug === slug) ?? null;
  return fetchPublic(`/public/doctors/${encodeURIComponent(slug)}?locale=${locale}`, fallback);
}

export async function fetchServices(
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicServiceDto[]> {
  return fetchPublic(`/public/services?locale=${locale}`, getDefaultCatalog(locale).services);
}

export async function fetchPackages(
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicHealthPackageDto[]> {
  return fetchPublic(`/public/packages?locale=${locale}`, getDefaultCatalog(locale).packages);
}

export async function fetchBlogs(
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicBlogDto[]> {
  return fetchPublic(`/public/blogs?locale=${locale}`, getDefaultCatalog(locale).blogs);
}

export async function fetchBlogDetail(
  slug: string,
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicBlogDto | null> {
  const fallback = getDefaultCatalog(locale).blogs.find((b) => b.slug === slug) ?? null;
  return fetchPublic(`/public/blogs/${encodeURIComponent(slug)}?locale=${locale}`, fallback);
}

export async function fetchFaqs(
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicFaqDto[]> {
  return fetchPublic(`/public/faqs?locale=${locale}`, getDefaultCatalog(locale).faqs);
}

export async function fetchCareers(
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicCareerDto[]> {
  return fetchPublic(`/public/careers?locale=${locale}`, getDefaultCatalog(locale).careers);
}

export async function fetchGallery(
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicGalleryItemDto[]> {
  return fetchPublic(`/public/gallery?locale=${locale}`, getDefaultCatalog(locale).gallery);
}

export async function fetchInsuranceTpas(
  locale: SupportedLocale = DEFAULT_LOCALE,
): Promise<PublicInsuranceTpaDto[]> {
  return fetchPublic(
    `/public/insurance-tpa?locale=${locale}`,
    getDefaultCatalog(locale).insuranceTpas,
  );
}

export async function fetchSearchResults(
  q: string,
  locale: SupportedLocale = DEFAULT_LOCALE,
  type = 'all',
): Promise<{ mode: string; results: PublicSearchResultDto[] }> {
  if (!q.trim()) return { mode: 'memory', results: [] };
  const params = new URLSearchParams({ q, locale, type });
  return fetchPublic(`/public/search?${params.toString()}`, { mode: 'memory', results: [] });
}
