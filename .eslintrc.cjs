// Match both extensionless and explicit test module imports, including Vite queries.
const testModule = String.raw`/\.(?:spec|test)(?:\.[cm]?[jt]sx?)?(?:[?#].*)?$/i`
const testSource = ':matches(ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression)'
const message = 'Production source must not import test modules.'

module.exports = {
  root: true,
  // Apache-2.0 code copied from @muon3d/printer-client as it is (its own style):
  // tools/vendor-printer-client.cjs.
  ignorePatterns: ['src/services/slicer-bridge/vendor/**', 'src/services/m1-3d/vendor/*.js', 'src/services/muon-cloud/vendor/**', 'src/services/setup-anim/*.js'],
  extends: [
    'plugin:vue/recommended',
    'eslint:recommended',
    '@vue/standard',
    '@vue/eslint-config-typescript/recommended'
  ],
  rules: {
    'no-console': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    'no-debugger': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    camelcase: 'off',
    'getter-return': 'off',
    'no-use-before-define': 'off',
    'vue/no-v-html': 'off',
    'vue/no-v-text-v-html-on-component': 'off',
    '@typescript-eslint/no-explicit-any': 'off'
  },

  // 👇 add this
  overrides: [
    {
      files: ['src/**'],
      excludedFiles: ['**/*.{spec,test}.{ts,tsx,js,mjs}'],
      rules: {
        'no-restricted-syntax': ['error',
          { selector: testSource + '[source.value=' + testModule + ']', message },
          { selector: 'ImportExpression > TemplateLiteral > TemplateElement[value.cooked=' + testModule + ']', message },
          { selector: 'CallExpression[callee.name="require"][arguments.0.value=' + testModule + ']', message },
          { selector: 'TSExternalModuleReference[expression.value=' + testModule + ']', message }
        ]
      }
    },
    {
      files: ['src/aux_api/models/**/*.ts'],
      rules: {
        semi: 'off',
        '@typescript-eslint/semi': 'off'
      }
    },
    {
      files: ['src/accounts/**'],
      rules: {
        'no-restricted-imports': ['error', {
          paths: [
            {
              name: 'vuetify',
              message: 'The accounts bundle must not import Vuetify.'
            },
            {
              name: '@/store',
              message: 'The accounts bundle must not import the Control Vuex store.'
            }
          ],
          patterns: [
            {
              group: ['vuetify/*'],
              message: 'The accounts bundle must not import Vuetify.'
            },
            {
              group: ['@/store/*'],
              message: 'The accounts bundle must not import the Control Vuex store.'
            },
            {
              group: ['@/services/muon-cloud/*'],
              message: 'The accounts bundle must not import Control muon-cloud services.'
            },
            {
              group: ['*moonraker*', '**/*moonraker*'],
              message: 'The accounts bundle must not import Moonraker services.'
            }
          ]
        }],
        'vue/no-v-html': 'error'
      }
    }
  ]
}
