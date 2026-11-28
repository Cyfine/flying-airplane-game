// Flat ESLint config: modern browser ES modules, no unused vars, consistent style.
export default [
  {
    files: ['src/**/*.js', 'tools/**/*.mjs'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { window: 'readonly', document: 'readonly', navigator: 'readonly', self: 'readonly', performance: 'readonly', innerWidth: 'readonly', innerHeight: 'readonly', devicePixelRatio: 'readonly', Worker: 'readonly', Audio: 'readonly', URL: 'readonly', setTimeout: 'readonly', console: 'readonly', process: 'readonly' } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_' }], 'prefer-const': 'error', eqeqeq: ['error', 'smart'], 'no-var': 'error' },
  },
];
