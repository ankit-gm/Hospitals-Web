import { z } from 'zod';

export const HospitalPublicSettingsSchema = z.object({
  hospitalName: z.string(),
  tagline: z.string(),
  city: z.string(),
  emergencyHelpline: z.string(),
  ambulanceHelpline: z.string(),
  email: z.string(),
  address: z.string(),
  accreditationText: z.string().nullable().optional(),
  aboutSummary: z.string(),
  mission: z.string(),
  vision: z.string(),
  privacyPolicyVersion: z.string(),
  privacyPolicySummary: z.string(),
});

export type HospitalPublicSettings = z.infer<typeof HospitalPublicSettingsSchema>;

export interface PublicDepartmentDto {
  id: string;
  hmsDepartmentId: string;
  code: string;
  slug: string;
  name: string;
  summary: string;
  conditionsTreated?: string;
  isFeatured: boolean;
  displayOrder: number;
}

export interface PublicDoctorDto {
  id: string;
  hmsDoctorId: string;
  slug: string;
  fullName: string;
  designation: string;
  specialization: string;
  qualification: string;
  experienceYears: number;
  consultationFeeInr: number;
  languagesSpoken: string;
  timingsSummary: string;
  bioText: string;
  departmentId: string;
  departmentSlug: string;
  departmentName: string;
  isFeatured: boolean;
}

export interface PublicServiceDto {
  id: string;
  slug: string;
  title: string;
  category: string;
  summary: string;
  isEmergency: boolean;
  departmentSlug?: string;
}

export interface PublicHealthPackageDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  priceInr: number;
  discountedPriceInr?: number;
  testsIncluded: string;
  idealFor: string;
}

export interface PublicBlogDto {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  contentText: string;
  authorName: string;
  category: string;
  publishedAt: string;
}

export interface PublicFaqDto {
  id: string;
  question: string;
  answer: string;
  category: string;
  sortOrder: number;
}

export interface PublicCareerDto {
  id: string;
  slug: string;
  title: string;
  departmentName: string;
  location: string;
  employmentType: 'FULL_TIME' | 'PART_TIME' | 'CONSULTANT';
  experienceRequired: string;
  description: string;
}

export interface PublicGalleryItemDto {
  id: string;
  title: string;
  caption: string;
  category: string;
  imageUrl: string;
  sortOrder: number;
}

export interface PublicInsuranceTpaDto {
  id: string;
  name: string;
  tpaCode: string;
  partnerType: 'TPA' | 'INSURER' | 'CORPORATE' | 'GOVT';
  cashlessAvailable: boolean;
  helplinePhone?: string;
}

export interface PublicSearchResultDto {
  type: 'doctor' | 'department' | 'service' | 'package' | 'faq' | 'blog';
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  href: string;
}
