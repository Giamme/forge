import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'

// The pages of the built-in extensions and their kit: plain modules that no build step reads, so this is what
// finds a name that is not there. ESLint reads only below the folder it runs in: `npm run lint` runs it in
// dash/.
export default defineConfig([
  // What others wrote and generated files: lit-html, the icons, the bridge's description.
  globalIgnores(['internal/extensions/kit/{html,icons,api}.js', 'web', 'site']),
  {
    files: ['internal/extensions/**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2025,
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: {
      eqeqeq: ['error', 'always'],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
])
