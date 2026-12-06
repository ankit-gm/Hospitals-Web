import type { GlobalConfig } from 'payload';
import { isAdminOrEditor } from '../access/roles';
import { hospitalSettingsSyncHook } from '../hooks/revalidate';

export const HospitalSettings: GlobalConfig = {
  slug: 'hospital-settings',
  access: {
    read: () => true,
    update: isAdminOrEditor,
  },
  hooks: {
    afterChange: [hospitalSettingsSyncHook],
  },
  fields: [
    {
      name: 'hospitalName',
      type: 'text',
      required: true,
      defaultValue: 'Apollo Memorial Central Hospital',
      localized: true,
    },
    {
      name: 'tagline',
      type: 'text',
      defaultValue: 'Multi-Specialty Healthcare & Research Institute',
      localized: true,
    },
    {
      name: 'city',
      type: 'text',
      defaultValue: 'Mumbai',
      localized: true,
    },
    {
      name: 'emergencyHelpline',
      type: 'text',
      required: true,
      defaultValue: '+91 22 2640 1000',
    },
    {
      name: 'ambulanceHelpline',
      type: 'text',
      required: true,
      defaultValue: '1066',
    },
    {
      name: 'email',
      type: 'email',
      defaultValue: 'care@apollomemorial.in',
    },
    {
      name: 'address',
      type: 'textarea',
      defaultValue: 'Plot 45, Hill Road, Bandra West, Mumbai 400050',
      localized: true,
    },
    {
      name: 'accreditationText',
      type: 'text',
      localized: true,
    },
    {
      name: 'aboutSummary',
      type: 'textarea',
      localized: true,
    },
    {
      name: 'mission',
      type: 'textarea',
      localized: true,
    },
    {
      name: 'vision',
      type: 'textarea',
      localized: true,
    },
    {
      name: 'privacyPolicyVersion',
      type: 'text',
      defaultValue: '2026.1',
    },
    {
      name: 'privacyPolicySummary',
      type: 'textarea',
      localized: true,
    },
  ],
};
