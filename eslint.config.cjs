// Finds mistakes, not style: undefined or doubly declared names, unreachable
// code, broken conditions. The renderer's files share one global scope, so
// names one file declares at its top level are known in the others.
const fs = require('node:fs');
const path = require('node:path');

const published = dir => Object.fromEntries(fs.readdirSync(path.join(__dirname, dir)).filter(file => file.endsWith('.js') && file !== 'firebase-bundle.js').flatMap(file =>
  [...fs.readFileSync(path.join(__dirname, dir, file), 'utf8').matchAll(/(?:window|global|globalThis)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)].map(match => [match[1], 'writable'])));
const topLevel = (dir, files) => Object.fromEntries(files.flatMap(file => {
  const source = fs.readFileSync(path.join(__dirname, dir, file), 'utf8');
  return [...source.matchAll(/^(?:async )?(?:function|const|let|var) (?:\{ )?([A-Za-z_$][\w$]*)/gm)].map(match => [match[1], 'writable']);
}));
const names = list => Object.fromEntries(list.split(' ').map(name => [name, 'readonly']));
const browser = names('window document localStorage sessionStorage navigator location history console fetch URL URLSearchParams Blob File FileReader Image Event CustomEvent MutationObserver IntersectionObserver ResizeObserver requestAnimationFrame cancelAnimationFrame setTimeout clearTimeout setInterval clearInterval getComputedStyle performance alert confirm prompt crypto TextEncoder TextDecoder Node NodeFilter HTMLElement AbortController AbortSignal structuredClone queueMicrotask CSS matchMedia innerWidth innerHeight scrollTo globalThis DOMException Option Element atob btoa Intl');
const node = names('require module exports process console Buffer __dirname __filename setTimeout clearTimeout setInterval clearInterval setImmediate URL URLSearchParams fetch AbortSignal AbortController TextDecoder TextEncoder globalThis structuredClone queueMicrotask');
const rules = {
  'no-undef': 'error', 'no-redeclare': ['error', { builtinGlobals: false }], 'no-dupe-keys': 'error', 'no-dupe-args': 'error', 'no-dupe-else-if': 'error', 'no-duplicate-case': 'error',
  'no-unreachable': 'error', 'no-const-assign': 'error', 'no-func-assign': 'error', 'no-self-assign': 'error', 'no-self-compare': 'error', 'no-compare-neg-zero': 'error', 'use-isnan': 'error', 'valid-typeof': 'error',
  'no-cond-assign': ['error', 'except-parens'], 'no-constant-condition': ['error', { checkLoops: false }], 'no-unsafe-finally': 'error', 'no-unsafe-negation': 'error', 'no-unsafe-optional-chaining': 'error', 'no-sparse-arrays': 'error', 'no-invalid-regexp': 'error',
  'no-loss-of-precision': 'error', 'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error', 'getter-return': 'error', 'require-yield': 'error', 'no-async-promise-executor': 'error',
};

module.exports = [
  { ignores: ['src/renderer/firebase-bundle.js', 'web-dashboard/_retired/**', 'release/**', 'node_modules/**'] },
  { files: ['src/main/**/*.js', 'src/preload/**/*.js', 'server/**/*.cjs', 'netlify/**/*.js', 'scripts/**/*.cjs'], languageOptions: { sourceType: 'commonjs', ecmaVersion: 'latest', globals: node }, rules },
  { files: ['src/renderer/**/*.js'], languageOptions: { sourceType: 'script', ecmaVersion: 'latest', globals: { ...browser, module: 'readonly', PRGReviewMarkdown: 'readonly', ...published('src/renderer'), ...topLevel('src/renderer', ['app.js', 'game-utils.js']) } }, rules: { ...rules, 'no-redeclare': ['error', { builtinGlobals: false }] } },
  { files: ['src/renderer/firebase-entry.js'], languageOptions: { sourceType: 'module', ecmaVersion: 'latest', globals: browser } },
  { files: ['web-dashboard/*.js'], languageOptions: { sourceType: 'script', ecmaVersion: 'latest', globals: { ...browser, self: 'readonly', caches: 'readonly', Request: 'readonly', PRGLibrary: 'readonly', PRGReviewMarkdown: 'readonly' } }, rules },
];
