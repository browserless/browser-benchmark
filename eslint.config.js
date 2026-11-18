// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'node_modules',
      'results',
      'dist',
      'website/.next',
      'website/out',
      'website/public/api',
      'website/next-env.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // judge.ts's normalizeTypography deliberately matches a literal NBSP inside a regex character class.
      'no-irregular-whitespace': ['error', { skipRegExps: true }],
    },
  },
  {
    files: ['website/**/*.{ts,tsx}', 'shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/benchmark/**'], message: 'Import the shared contract, never benchmark execution code.' },
          ],
        },
      ],
    },
  },
);
