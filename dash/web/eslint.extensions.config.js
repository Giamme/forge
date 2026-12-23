import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'

// The pages of the extensions, those in the binary with their kit and the examples: plain modules that no build step
// reads, so this is what finds a name that is not there. ESLint reads only below the folder it runs in: `npm run lint`
// runs it in dash/.
export default defineConfig([
  // What others wrote and generated files: lit-html, the icons, the bridge's description, what the SVG studio and Model bring.
  globalIgnores(['internal/extensions/kit/{html,icons,api}.js', 'internal/extensions/builtin/svg/geo/path-bool.js', 'internal/extensions/builtin/svg/vendor', 'extensions/*/vendor', 'web', 'site']),
  {
    files: ['internal/extensions/**/*.js', 'extensions/**/*.js'],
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
