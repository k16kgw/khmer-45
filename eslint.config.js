import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['dist*/', 'node_modules/', 'test-results/', '.models/'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  // 日本語の画面文では全角スペースを使う
  { rules: { 'no-irregular-whitespace': ['error', { skipTemplates: true, skipJSXText: true, skipStrings: true }] } },
  { files: ['src/**/*.{ts,tsx}'], plugins: { 'react-hooks': hooks }, rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' } },
  { files: ['src/sw.js'], languageOptions: { globals: { self: 'readonly', caches: 'readonly', Request: 'readonly', Response: 'readonly', URL: 'readonly', fetch: 'readonly' } } },
);
