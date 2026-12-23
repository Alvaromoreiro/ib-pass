import eslint from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

const PARENT_FOLDERS = String.raw`^(?:\./)*(?:\.\./)+`;
const SAME_FOLDER = String.raw`^\./`;

/**
 * Forbids importing the given layers (folders or root files of src/).
 * `from` is the relative prefix that leads from the restricted files to src/.
 */
function forbidLayers(files, layers, from = PARENT_FOLDERS) {
  return {
    files,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: `${from}(?:${layers.join('|')})(?:/|\\.[jt]s$|$)`,
              message: `Layer rule: this file must not import from ${layers.join(', ')}.`,
            },
          ],
        },
      ],
    },
  };
}

export default defineConfig(
  globalIgnores(['dist/', 'coverage/']),
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['**/*.js'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-console': ['error', { allow: ['error', 'warn'] }],
    },
  },
  forbidLayers(
    ['src/core/**/*.ts'],
    ['providers', 'storage', 'sync', 'api', 'components', 'composition'],
  ),
  forbidLayers(['src/providers/**/*.ts'], ['storage', 'sync', 'api', 'components', 'composition']),
  forbidLayers(['src/storage/**/*.ts'], ['providers', 'sync', 'api', 'components', 'composition']),
  forbidLayers(['src/sync/**/*.ts'], ['providers', 'storage', 'api', 'components', 'composition']),
  forbidLayers(['src/api/**/*.ts'], ['providers', 'storage', 'sync', 'config']),
  forbidLayers(
    ['src/index.ts'],
    ['providers', 'storage', 'sync', 'components', 'composition'],
    SAME_FOLDER,
  ),
  prettier,
);
