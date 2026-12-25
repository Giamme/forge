import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import reactHooks from 'eslint-plugin-react-hooks'
import { reactRefresh } from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { inEnglish } from './eslint.english.js'

export default defineConfig([
  globalIgnores(['dist', 'node_modules']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended, reactHooks.configs.flat.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-restricted-syntax': ['error', ...inEnglish],
    },
  },
  {
    // Fast Refresh only matters for the app's own screens. The shadcn parts
    // export their variant helpers next to the components, as shadcn does,
    // the providers export their hooks, and tests are not hot-reloaded.
    files: ['src/**/*.tsx'],
    ignores: ['src/components/ui/**', 'src/lib/**', 'src/workbench/context.tsx', 'src/test/**', 'src/**/*.test.tsx'],
    extends: [reactRefresh.configs.vite()],
  },
  {
    // The app wants its token with every question, so the page asks through lib/token.ts. Those left out here ask for an
    // extension's own files, which go by a key in their address.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/token.ts', 'src/lib/frame-names.ts', 'src/lib/extension-contributions.ts', 'src/workbench/whole-page.ts', 'src/test/**', 'src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-globals': ['error', { name: 'fetch', message: 'Use ask (lib/token.ts), which sends the token along.' }],
      'no-restricted-syntax': ['error', ...inEnglish, { selector: 'NewExpression[callee.name="WebSocket"]', message: 'Use openSocket (lib/token.ts), which names the token.' }],
    },
  },
  {
    files: ['scripts/**/*.mjs', 'vite.config.ts', 'eslint.*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
    rules: {
      'no-console': 'off',
    },
  },
  {
    // The end-to-end pass: Node, with functions that run in the page.
    files: ['e2e/**/*.mjs'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: ['public/**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: globals.browser,
    },
  },
])
