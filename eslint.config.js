const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/', 'data/', 'logs/', 'coverage/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      'max-classes-per-file': ['error', 2],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  {
    files: ['src/tests/**/*.js', 'jest.setup.js'],
    languageOptions: { globals: { ...globals.jest } },
  },
  {
    files: ['client/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser } },
  },
  {
    files: ['client/assets/js/lib/**/*.js', 'client/assets/js/pages/**/*.js'],
    languageOptions: { sourceType: 'module' },
  },
];
