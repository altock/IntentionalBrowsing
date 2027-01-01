import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'playwright-report/', 'test-results/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.webextensions },
    },
  },
  {
    files: ['tests/**/*.ts'],
    rules: {
      // The stand-ins for the browser APIs are loosely typed on purpose.
      '@typescript-eslint/no-explicit-any': 'off',
      // Playwright requires a destructured first argument in every fixture.
      'no-empty-pattern': ['error', { allowObjectPatternsAsParameters: true }],
    },
  },
  {
    files: ['*.js'],
    languageOptions: { globals: globals.node },
  },
);
