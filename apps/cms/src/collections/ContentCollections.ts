import type { CollectionConfig } from 'payload';
import { isAdmin, isAdminOrEditor, publicReadPublished } from '../access/roles';
import { createCollectionDeleteHook, createCollectionSyncHook } from '../hooks/revalidate';

const draftConfig = {
  drafts: true,
};

export const Departments: CollectionConfig = {
  slug: 'departments',
  admin: { useAsTitle: 'name' },
  versions: draftConfig,
  access: {
    read: publicReadPublished,
    create: isAdminOrEditor,
    update: isAdminOrEditor,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [createCollectionSyncHook('departments')],
    afterDelete: [createCollectionDeleteHook('departments')],
  },
  fields: [
    { name: 'hmsDepartmentId', type: 'text', required: true, unique: true },
    { name: 'code', type: 'text', required: true, unique: true },
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'name', type: 'text', required: true, localized: true },
    { name: 'summary', type: 'textarea', localized: true },
    { name: 'conditionsTreated', type: 'textarea', localized: true },
    { name: 'heroImage', type: 'upload', relationTo: 'media' },
    { name: 'isFeatured', type: 'checkbox', defaultValue: false },
    { name: 'displayOrder', type: 'number', defaultValue: 0 },
  ],
};

export const Doctors: CollectionConfig = {
  slug: 'doctors',
  admin: { useAsTitle: 'fullName' },
  versions: draftConfig,
  access: {
    read: publicReadPublished,
    create: isAdminOrEditor,
    update: isAdminOrEditor,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [createCollectionSyncHook('doctors')],
    afterDelete: [createCollectionDeleteHook('doctors')],
  },
  fields: [
    { name: 'hmsDoctorId', type: 'text', required: true, unique: true },
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'fullName', type: 'text', required: true, localized: true },
    { name: 'designation', type: 'text', localized: true },
    { name: 'specialization', type: 'text', required: true, localized: true },
    { name: 'qualification', type: 'text', required: true },
    { name: 'experienceYears', type: 'number', min: 0, defaultValue: 10 },
    { name: 'consultationFeeInr', type: 'number', min: 0, defaultValue: 800 },
    { name: 'languagesSpoken', type: 'text', localized: true },
    { name: 'timingsSummary', type: 'text', localized: true },
    { name: 'bio', type: 'richText', localized: true },
    { name: 'photo', type: 'upload', relationTo: 'media' },
    { name: 'department', type: 'relationship', relationTo: 'departments', required: true },
    { name: 'isFeatured', type: 'checkbox', defaultValue: false },
  ],
};

export const Services: CollectionConfig = {
  slug: 'services',
  admin: { useAsTitle: 'title' },
  versions: draftConfig,
  access: {
    read: publicReadPublished,
    create: isAdminOrEditor,
    update: isAdminOrEditor,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [createCollectionSyncHook('services')],
    afterDelete: [createCollectionDeleteHook('services')],
  },
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'category', type: 'text', required: true, localized: true },
    { name: 'summary', type: 'textarea', required: true, localized: true },
    { name: 'isEmergency', type: 'checkbox', defaultValue: false },
    { name: 'department', type: 'relationship', relationTo: 'departments' },
  ],
};

export const HealthPackages: CollectionConfig = {
  slug: 'health-packages',
  admin: { useAsTitle: 'title' },
  versions: draftConfig,
  access: {
    read: publicReadPublished,
    create: isAdminOrEditor,
    update: isAdminOrEditor,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [createCollectionSyncHook('health-packages')],
    afterDelete: [createCollectionDeleteHook('health-packages')],
  },
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'description', type: 'textarea', localized: true },
    { name: 'priceInr', type: 'number', required: true, min: 0 },
    { name: 'discountedPriceInr', type: 'number', min: 0 },
    { name: 'testsIncluded', type: 'textarea', localized: true },
    { name: 'idealFor', type: 'text', localized: true },
    { name: 'isActive', type: 'checkbox', defaultValue: true },
  ],
};

export const Blogs: CollectionConfig = {
  slug: 'blogs',
  admin: { useAsTitle: 'title' },
  versions: draftConfig,
  access: {
    read: publicReadPublished,
    create: isAdminOrEditor,
    update: isAdminOrEditor,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [createCollectionSyncHook('blogs')],
    afterDelete: [createCollectionDeleteHook('blogs')],
  },
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'excerpt', type: 'textarea', localized: true },
    { name: 'content', type: 'richText', localized: true },
    { name: 'authorName', type: 'text', defaultValue: 'Apollo Memorial Editorial Team' },
    { name: 'category', type: 'text', localized: true },
    { name: 'coverImage', type: 'upload', relationTo: 'media' },
    { name: 'publishedAt', type: 'date' },
  ],
};

export const Faqs: CollectionConfig = {
  slug: 'faqs',
  admin: { useAsTitle: 'question' },
  versions: draftConfig,
  access: {
    read: publicReadPublished,
    create: isAdminOrEditor,
    update: isAdminOrEditor,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [createCollectionSyncHook('faqs')],
    afterDelete: [createCollectionDeleteHook('faqs')],
  },
  fields: [
    { name: 'question', type: 'text', required: true, localized: true },
    { name: 'answer', type: 'textarea', required: true, localized: true },
    { name: 'category', type: 'text', defaultValue: 'General', localized: true },
    { name: 'sortOrder', type: 'number', defaultValue: 0 },
  ],
};

export const Careers: CollectionConfig = {
  slug: 'careers',
  admin: { useAsTitle: 'title' },
  versions: draftConfig,
  access: {
    read: publicReadPublished,
    create: isAdminOrEditor,
    update: isAdminOrEditor,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [createCollectionSyncHook('careers')],
    afterDelete: [createCollectionDeleteHook('careers')],
  },
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'departmentName', type: 'text', required: true, localized: true },
    { name: 'location', type: 'text', defaultValue: 'Bandra West, Mumbai', localized: true },
    {
      name: 'employmentType',
      type: 'select',
      defaultValue: 'FULL_TIME',
      options: [
        { label: 'Full Time', value: 'FULL_TIME' },
        { label: 'Part Time', value: 'PART_TIME' },
        { label: 'Consultant', value: 'CONSULTANT' },
      ],
    },
    { name: 'experienceRequired', type: 'text', localized: true },
    { name: 'description', type: 'textarea', required: true, localized: true },
    { name: 'isActive', type: 'checkbox', defaultValue: true },
  ],
};

export const GalleryItems: CollectionConfig = {
  slug: 'gallery-items',
  admin: { useAsTitle: 'title' },
  versions: draftConfig,
  access: {
    read: publicReadPublished,
    create: isAdminOrEditor,
    update: isAdminOrEditor,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [createCollectionSyncHook('gallery-items')],
    afterDelete: [createCollectionDeleteHook('gallery-items')],
  },
  fields: [
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'caption', type: 'textarea', localized: true },
    { name: 'category', type: 'text', defaultValue: 'Campus', localized: true },
    { name: 'imageUrl', type: 'text', required: true },
    { name: 'image', type: 'upload', relationTo: 'media' },
    { name: 'sortOrder', type: 'number', defaultValue: 0 },
  ],
};

export const InsuranceTpas: CollectionConfig = {
  slug: 'insurance-tpas',
  admin: { useAsTitle: 'name' },
  versions: draftConfig,
  access: {
    read: publicReadPublished,
    create: isAdminOrEditor,
    update: isAdminOrEditor,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [createCollectionSyncHook('insurance-tpas')],
    afterDelete: [createCollectionDeleteHook('insurance-tpas')],
  },
  fields: [
    { name: 'name', type: 'text', required: true, localized: true },
    { name: 'tpaCode', type: 'text', required: true, unique: true },
    {
      name: 'partnerType',
      type: 'select',
      required: true,
      defaultValue: 'TPA',
      options: [
        { label: 'TPA', value: 'TPA' },
        { label: 'Private Insurer', value: 'INSURER' },
        { label: 'Corporate', value: 'CORPORATE' },
        { label: 'Government Scheme', value: 'GOVT' },
      ],
    },
    { name: 'cashlessAvailable', type: 'checkbox', defaultValue: true },
    { name: 'helplinePhone', type: 'text' },
    { name: 'isActive', type: 'checkbox', defaultValue: true },
  ],
};
