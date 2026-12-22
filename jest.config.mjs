import nextJest from 'next/jest.js';

// next/jest wires up the SWC transform, CSS/asset mocking, and .env loading.
const createJestConfig = nextJest({ dir: './' });

/** @type {import('jest').Config} */
const config = {
  testEnvironment: 'jsdom',
  // Sign-in tests run real scrypt (N=2^17, about 0.2 s per hash on a laptop
  // and slower on CI runners), many times per test.
  testTimeout: 30_000,
  setupFiles: ['<rootDir>/jest.env.ts'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // Its package export has only an "import" condition. Jest loads the
    // CommonJS build it points to.
    '^defuddle/node$': '<rootDir>/node_modules/defuddle/dist/node.js',
  },
  testMatch: [
    '<rootDir>/src/**/*.{test,spec}.{ts,tsx}',
    '<rootDir>/evals/**/*.test.ts',
  ],
};

// linkedom (the HTML parser behind page extraction) loads these packages, and
// they ship only as ES modules. Jest runs CommonJS, so it must transform them.
const ESM_PACKAGES = [
  'boolbase',
  'css-select',
  'css-what',
  'cssomnom',
  'dom-serializer',
  'domelementtype',
  'domhandler',
  'domutils',
  'entities',
  'htmlparser2',
  'nth-check',
  'uhyphen',
  'unpdf',
];

const jestConfig = createJestConfig(config);

const withEsmPackages = async () => {
  const resolved = await jestConfig();
  return {
    ...resolved,
    transform: {
      // PGlite, the test database. See jest/dynamic-import-transform.cjs.
      '/node_modules/@electric-sql/pglite/dist/.+\\.cjs$':
        '<rootDir>/jest/dynamic-import-transform.cjs',
      ...resolved.transform,
    },
    transformIgnorePatterns: [
      `/node_modules/(?!(${ESM_PACKAGES.join('|')}|@electric-sql/pglite)/)`,
      '^.+\\.module\\.(css|sass|scss)$',
    ],
  };
};

export default withEsmPackages;
