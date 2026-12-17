import type { NextConfig } from 'next';

// Validate environment variables at build/startup time. Importing this here
// means an invalid env fails the build instead of surfacing at runtime.
import './src/env';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // PGlite (the local database when DATABASE_URL is unset) loads WebAssembly
  // files from its package folder at run time, so it must not be bundled.
  serverExternalPackages: ['@electric-sql/pglite'],
};

export default nextConfig;
