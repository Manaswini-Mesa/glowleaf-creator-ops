import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@electric-sql/pglite', 'exceljs', 'postgres'],
  // Migrations are read at runtime to self-apply on first connection.
  outputFileTracingIncludes: { '/**': ['./migrations/**'] },
  experimental: { serverActions: { bodySizeLimit: '6mb' } },
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' },
    },
  },
};

export default nextConfig;
