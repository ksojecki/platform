import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { listPackageDirectories, listWorkspaceSources, sourceRoots } from './workspace-sources.mjs';

// A module that passes on names it imports adds a second import path for them and hides where
// they are defined. That covers `export { a } from './a'`, `export * from './a'` and
// `import { a } from './a'; export { a };`, and `import a from 'a'; export default a;` when the
// module does nothing else with `a`. Import from the defining module instead. A package
// entry point listed in its package.json `exports` is the one place that may forward names.

const reexportPattern =
  /export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+['"][^'"]+['"]/g;
const importClausePattern = /\bimport\s+(?:type\s+)?([\w$\s{},*]+?)\s+from\s+['"]/g;
const localExportListPattern = /\bexport\s+(?:type\s+)?\{([^}]*)\}(?!\s*from\b)/g;
const commentPattern = /\/\*[\s\S]*?\*\/|\/\/.*$/gm;

function bindingNames(list, side) {
  return list
    .split(',')
    .map((part) => part.trim().replace(/^type\s+/, ''))
    .filter(Boolean)
    .map((part) => {
      const [first, second] = part.split(/\s+as\s+/).map((name) => name.trim());
      return side === 'local' ? (second ?? first) : first;
    });
}

function importedNames(source) {
  const names = new Set();
  for (const [, clause] of source.matchAll(importClausePattern)) {
    const named = clause.match(/\{([^}]*)\}/)?.[1];
    for (const name of bindingNames(named ?? '', 'local')) {
      names.add(name);
    }
    const rest = clause.replace(/\{[^}]*\}/, '');
    for (const name of rest.match(/[\w$]+/g) ?? []) {
      if (name !== 'as') {
        names.add(name);
      }
    }
  }
  return names;
}

const propertyNameParents = [
  ts.isPropertyAccessExpression,
  ts.isPropertyAssignment,
  ts.isPropertyDeclaration,
  ts.isMethodDeclaration,
];

function isReference(node) {
  if (!ts.isIdentifier(node)) {
    return false;
  }
  const namesProperty = propertyNameParents.some((test) => test(node.parent));
  return !namesProperty || node.parent.name !== node;
}

function countReferences(sourceFile, name, ignored) {
  let count = 0;
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) {
      return;
    }
    if (node !== ignored && isReference(node) && node.text === name) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return count;
}

// `export default i18n` after `init(i18n)` keeps the module's setup; with no other use, it only
// forwards the import. The parser decides where the expression ends and skips strings and
// comments, so `service!.create()` and a template that mentions the name are not forwards.
function forwardedDefault(source, fileName, imported) {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  for (const statement of sourceFile.statements) {
    if (!ts.isExportAssignment(statement) || statement.isExportEquals) {
      continue;
    }
    const { expression } = statement;
    if (ts.isIdentifier(expression) && imported.has(expression.text)) {
      if (countReferences(sourceFile, expression.text, expression) === 0) {
        return `export default ${expression.text}`;
      }
    }
  }
  return undefined;
}

/** Returns each statement in the source that passes on names defined elsewhere. */
/** `fileName` picks the parser mode: `.tsx` reads JSX, `.ts` reads `<Type>value` assertions. */
export function findForwardingStatements(source, fileName = 'module.ts') {
  const code = source.replace(commentPattern, '');
  const statements = [...code.matchAll(reexportPattern)].map(([statement]) =>
    statement.replace(/\s+/g, ' '),
  );
  const imported = importedNames(code);
  for (const [, list] of code.matchAll(localExportListPattern)) {
    const forwarded = bindingNames(list, 'exported').filter((name) => imported.has(name));
    if (forwarded.length > 0) {
      statements.push(`export { ${forwarded.join(', ')} }`);
    }
  }
  const defaultForward = forwardedDefault(source, fileName, imported);
  if (defaultForward !== undefined) {
    statements.push(defaultForward);
  }
  return statements;
}

function collectExportTargets(value, targets) {
  if (typeof value === 'string') {
    targets.push(value);
    return;
  }
  for (const nested of Object.values(value ?? {})) {
    collectExportTargets(nested, targets);
  }
}

/** Returns workspace-relative paths of every source file a package.json `exports` names. */
export function listPackageEntryPoints(workspaceRoot, manifestPaths) {
  const entryPoints = new Set();
  for (const manifestPath of manifestPaths) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const targets = [];
    collectExportTargets(manifest.exports, targets);
    for (const target of targets) {
      const absolute = path.resolve(path.dirname(manifestPath), target);
      entryPoints.add(path.relative(workspaceRoot, absolute).split(path.sep).join('/'));
    }
  }
  return entryPoints;
}

function listManifests(workspaceRoot) {
  return sourceRoots.flatMap((root) =>
    listPackageDirectories(path.join(workspaceRoot, root)).map((directory) =>
      path.join(directory, 'package.json'),
    ),
  );
}

export function findReexportModules(workspaceRoot) {
  const entryPoints = listPackageEntryPoints(workspaceRoot, listManifests(workspaceRoot));
  return listWorkspaceSources(workspaceRoot)
    .filter((file) => !entryPoints.has(file))
    .flatMap((file) =>
      findForwardingStatements(readFileSync(path.join(workspaceRoot, file), 'utf8'), file).map(
        (statement) => `${file}: ${statement}`,
      ),
    )
    .toSorted();
}

function main() {
  const offenders = findReexportModules(process.cwd());
  if (offenders.length === 0) {
    console.log('Only package entry points forward names from other modules.');
    return;
  }
  console.error('These modules pass on names defined elsewhere. Import from the defining module:');
  for (const offender of offenders) {
    console.error(`  ${offender}`);
  }
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
