import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['better-sqlite3'],
  images: {
    unoptimized: true,
  },
  async redirects() {
    return [{
      source: '/:section(teacher|student|class|login|join|dictionary|speaking|materials|mading|credits|privacy)/:path*',
      destination: '/app/:section/:path*',
      permanent: true,
    }];
  },
  poweredByHeader: false,
};

export default nextConfig;
