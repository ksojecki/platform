import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// shortcut: the scan is regex-based, not an AST. It reads class strings from
// className/class attributes and joinClassNames/clsx/cn calls, and it misses
// class strings assembled across statements or passed through variables.
// Upgrade to a TSX parser when a false negative shows up in review.

// Set to true only while a migration needs `pending` allowlist entries.
export const ALLOW_PENDING = false;

const scannedScopes = ['apps/*/web/src', 'packages/web-platform/src', 'packages/pages/src'];
const ignoredDirectories = new Set(['node_modules', 'dist']);
export const allowlistPath = 'scripts/ui-allowlist.json';

const daisyComponentPattern =
  /^(btn|alert|badge|table|input|select|textarea|checkbox|radio|toggle|range|card|modal|menu|dropdown|tooltip|join|stats?|loading|skeleton|divider|toast|collapse|fieldset|file-input|link)(-[a-z0-9-]+)?$/;
// Tailwind display utilities share the `table-` prefix with daisyUI's table component.
const tableDisplayUtilities = new Set([
  'table',
  'table-auto',
  'table-fixed',
  'table-cell',
  'table-row',
  'table-column',
  'table-caption',
  'table-header-group',
  'table-footer-group',
  'table-row-group',
  'table-column-group',
]);
const palettePattern =
  /^(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|shadow|accent|decoration)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}(?:\/\d+)?$/;
const arbitraryHexPattern = /\[#(?:[\da-f]{3}|[\da-f]{6})\]/i;
const rawElementPattern = /<(?:button|input|select|textarea|table|dialog|h[1-4])[\s/>]/;
const inlineStylePattern = /\bstyle=\{\{([^}]*)\}\}/g;
const inlineColorPattern =
  /\b(?:color|background|backgroundColor|borderColor|fill|stroke)\s*:\s*(['"`])(?!var\()[^'"`]*\1/;
const classAttributePattern = /\b(?:className|class)\s*=\s*/g;
const classCallPattern = /\b(?:joinClassNames|clsx|cn)\(/g;

// Tailwind variants (`hover:`, `[&_.btn]:`) come before the utility, and `!` marks importance.
function utilityOf(token) {
  const base = token.slice(token.lastIndexOf(':') + 1);
  return base.startsWith('!') ? base.slice(1) : base;
}

function isDaisyClass(utility) {
  return daisyComponentPattern.test(utility) && !tableDisplayUtilities.has(utility);
}

const tokenRules = [
  ['daisy-class', isDaisyClass],
  ['palette-color', (utility) => palettePattern.test(utility)],
  ['arbitrary-hex', (utility) => arbitraryHexPattern.test(utility)],
];

function ruleIdsForToken(token) {
  const utility = utilityOf(token);
  return tokenRules.filter(([, matches]) => matches(utility)).map(([rule]) => rule);
}

function quotedLiterals(text) {
  return [...text.matchAll(/"([^"]*)"|'([^']*)'/g)].map((match) => match[1] ?? match[2]);
}

// Returns the string literals in an expression: template bodies, quoted strings and
// quoted strings inside `${}` interpolations.
function literalsIn(text) {
  const templates = [...text.matchAll(/`([^`]*)`/g)].map((match) => match[1]);
  const interpolations = templates.flatMap((template) =>
    [...template.matchAll(/\$\{([^}]*)\}/g)].map((match) => match[1]),
  );
  const outsideTemplates = text.replaceAll(/`[^`]*`/g, ' ');
  return [
    ...templates.map((template) => template.replaceAll(/\$\{[^}]*\}/g, ' ')),
    ...quotedLiterals(outsideTemplates),
    ...interpolations.flatMap(quotedLiterals),
  ];
}

// Returns the text between the delimiter at `start` and its matching close (brace-counted).
function readDelimited(source, start, open, close) {
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === open) {
      depth += 1;
    }
    if (source[index] === close) {
      depth -= 1;
    }
    if (depth === 0) {
      return source.slice(start + 1, index);
    }
  }
  return source.slice(start + 1);
}

function attributeLiterals(source, start) {
  const opener = source[start];
  if (opener === '{') {
    return literalsIn(readDelimited(source, start, '{', '}'));
  }
  if (opener === '"' || opener === "'") {
    return [source.slice(start + 1, source.indexOf(opener, start + 1))];
  }
  return [];
}

function classStringsOf(source) {
  const attributeStrings = [...source.matchAll(classAttributePattern)].flatMap((match) =>
    attributeLiterals(source, match.index + match[0].length),
  );
  const callStrings = [...source.matchAll(classCallPattern)].flatMap((match) =>
    literalsIn(readDelimited(source, match.index + match[0].length - 1, '(', ')')),
  );
  return [...attributeStrings, ...callStrings];
}

function hasInlineColor(source) {
  return [...source.matchAll(inlineStylePattern)].some(([, body]) => inlineColorPattern.test(body));
}

// Returns the sorted, de-duplicated rule ids that the source violates.
export function scanSource(source) {
  const tokens = classStringsOf(source).flatMap((literal) => literal.split(/\s+/));
  const rules = new Set(tokens.flatMap(ruleIdsForToken));
  if (rawElementPattern.test(source)) {
    rules.add('raw-element');
  }
  if (hasInlineColor(source)) {
    rules.add('inline-color');
  }
  return [...rules].toSorted();
}

function readEntries(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}

function isScannedFile(name) {
  // Test support files (`*.spec.helpers.tsx`, `*.test-utils.tsx`) never ship, so they are not scanned.
  return name.endsWith('.tsx') && !/\.(?:spec|test)(?:\.helpers|-utils)?\.tsx$/.test(name);
}

function walk(directory) {
  return readEntries(directory).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return ignoredDirectories.has(entry.name) ? [] : walk(entryPath);
    }
    return entry.isFile() && isScannedFile(entry.name) ? [entryPath] : [];
  });
}

// Expands one `*` segment at a time, so `apps/*/web/src` covers every app.
function scopeDirectories(root, scope) {
  return scope.split('/').reduce(
    (directories, segment) =>
      directories.flatMap((directory) =>
        segment === '*'
          ? readEntries(directory)
              .filter((entry) => entry.isDirectory())
              .map((entry) => path.join(directory, entry.name))
          : [path.join(directory, segment)],
      ),
    [root],
  );
}

export function collectSourceFiles(root) {
  return scannedScopes.flatMap((scope) => scopeDirectories(root, scope).flatMap(walk));
}

export function collectViolations(root) {
  return collectSourceFiles(root).flatMap((filePath) => {
    const file = path.relative(root, filePath);
    return scanSource(readFileSync(filePath, 'utf8')).map((rule) => ({ file, rule }));
  });
}

const entryKey = (entry) => `${entry.file}\u0000${entry.rule}`;

function entryErrors(entry, violations, allowPending) {
  const label = `${entry.file} (${entry.rule})`;
  const errors = [];
  if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
    errors.push(`Allowlist entry ${label} needs a non-empty reason.`);
  }
  if (entry.pending === true && !allowPending) {
    errors.push(`Allowlist entry ${label} is still pending; migrate it and remove the entry.`);
  }
  if (!violations.some((violation) => entryKey(violation) === entryKey(entry))) {
    errors.push(`Allowlist entry ${label} is stale: no violation matches it; remove the entry.`);
  }
  return errors;
}

// Returns human-readable errors; an empty array means the tree passes.
export function evaluate(violations, allowlist, { allowPending = ALLOW_PENDING } = {}) {
  const errors = allowlist.flatMap((entry) => entryErrors(entry, violations, allowPending));
  const keys = allowlist.map(entryKey);
  const duplicates = keys
    .filter((key, index) => keys.indexOf(key) !== index)
    .map((key) => `Allowlist entry is duplicated: ${key.replace('\u0000', ' (')})`);
  const allowed = new Set(keys);
  const unlisted = violations
    .filter((violation) => !allowed.has(entryKey(violation)))
    .map(
      (violation) =>
        `${violation.file} uses ${violation.rule}; use @ksojecki/purpose-ui or add a reviewed allowlist entry.`,
    );
  return [...errors, ...duplicates, ...unlisted];
}

function main() {
  const rootIndex = process.argv.indexOf('--root');
  const root = rootIndex === -1 ? process.cwd() : path.resolve(process.argv[rootIndex + 1]);
  const allowlist = JSON.parse(readFileSync(path.join(root, allowlistPath), 'utf8'));
  const errors = evaluate(collectViolations(root), allowlist);

  if (errors.length > 0) {
    console.error('Shared UI usage check failed:');
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    console.error(
      'Hand-written UI that a @ksojecki/purpose-ui component covers is not allowed. Add missing components in https://github.com/ksojecki/purpose-ui.',
    );
    process.exit(1);
  }

  console.log(`Shared UI usage check passed with ${allowlist.length} allowlisted exceptions.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
