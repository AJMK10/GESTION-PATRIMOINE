import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', 'packages/contracts/src/schema.d.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      // v7 « recommended » inclut set-state-in-effect (trop strict pour fetch dans useEffect).
      'react-hooks/rules-of-hooks': 'error',
      // Warn trop bruyant sur le bootstrap ; on garde rules-of-hooks en erreur.
      'react-hooks/exhaustive-deps': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='parseFloat']",
          message: 'Montants : utiliser Montant / decimal.js (ADR-010), jamais parseFloat.',
        },
      ],
    },
  },
  {
    // Scripts exécutés tels quels par le navigateur.
    files: ['apps/site/src/*.js', 'infra/keycloak/themes/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
  prettier,
);
