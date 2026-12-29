import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import { inEnglish } from './eslint.english.js'

// The pages of the built-in extensions and their kit, and those of forge's extensions in the index
// (dash/extensions): plain modules that no build step reads, so this is what finds a name that is not there.
// ESLint reads only below the folder it runs in: `npm run lint` runs it in dash/.
export default defineConfig([
  // What others wrote and generated files: lit-html, the icons, the bridge's description, what an extension brings.
  globalIgnores(['internal/extensions/kit/{html,icons,api}.js', 'internal/extensions/builtin/svg/geo/path-bool.js', '{internal/extensions/builtin,extensions}/*/vendor', 'web', 'site']),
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
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='scrollTo'][arguments.0.value=0][arguments.1.value=0]",
          message: 'In WebKit scrollTo(0, 0) does nothing to a box that was hidden and is shown again: set its scrollTop.',
        },
        {
          selector: "ForOfStatement[await=true] > MemberExpression.right[property.name='body']",
          message: 'WebKit, which draws forge’s own window on a Mac and on Linux, has no loop over a body: read it by body.getReader().',
        },
        ...inEnglish,
      ],
    },
  },
])
