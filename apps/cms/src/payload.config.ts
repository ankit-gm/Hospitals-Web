import path from 'path';
import { fileURLToPath } from 'url';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { lexicalEditor } from '@payloadcms/richtext-lexical';
import { buildConfig } from 'payload';
import sharp from 'sharp';
import { Users } from './collections/Users';
import { Media } from './collections/Media';
import {
  Blogs,
  Careers,
  Departments,
  Doctors,
  Faqs,
  GalleryItems,
  HealthPackages,
  InsuranceTpas,
  Services,
} from './collections/ContentCollections';
import { HospitalSettings } from './globals/HospitalSettings';

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  collections: [
    Users,
    Media,
    Departments,
    Doctors,
    Services,
    HealthPackages,
    Blogs,
    Faqs,
    Careers,
    GalleryItems,
    InsuranceTpas,
  ],
  globals: [HospitalSettings],
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || 'dev-only-payload-secret-change-in-env',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString:
        process.env.CMS_DATABASE_URL ||
        'postgresql://hospital_admin:hospital_dev_pass@localhost:5432/cms_db',
    },
  }),
  localization: {
    locales: [
      { label: 'English', code: 'en' },
      { label: 'Hindi', code: 'hi' },
    ],
    defaultLocale: 'en',
    fallback: true,
  },
  sharp,
});
