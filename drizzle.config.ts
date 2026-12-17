import { loadEnvConfig } from '@next/env';
import { defineConfig } from 'drizzle-kit';

import type * as EnvModule from './src/env';

// drizzle-kit does not read .env.local by itself. Load it the way Next does,
// then load src/env, which validates it. The order matters, so src/env is
// required here and not imported at the top.
loadEnvConfig(process.cwd());
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { env } = require('./src/env') as typeof EnvModule;

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/lib/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: env.DATABASE_URL ?? '' },
});
