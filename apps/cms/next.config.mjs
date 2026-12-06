import { withPayload } from '@payloadcms/next/withPayload';

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  transpilePackages: ['@hospital-website/shared'],
  poweredByHeader: false,
};

export default withPayload(nextConfig);
