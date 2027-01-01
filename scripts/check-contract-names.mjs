import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { listPackageDirectories, listWorkspaceSources, sourceRoots } from './workspace-sources.mjs';

// A name from a workspace package keeps that name wherever it is used. Renaming it on import
// (`DemoAccount as Account`) or with a bare alias (`type Account = DemoAccount`,
// `const cookieName = SESSION_COOKIE_NAME`) gives one
// type two names and hides where it comes from. Renaming on import is allowed only when the
// file declares the original name itself, as in an entry module that exports its own
// `startClient`.

const namedImportPattern =
  /\b(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]+)['"]/g;
const bareAliasPattern =
  /^\s*(?:export\s+)?(type|const)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*;/gm;

export function readWorkspacePackageNames(workspaceRoot) {
  return new Set(
    sourceRoots
      .flatMap((root) => listPackageDirectories(path.join(workspaceRoot, root)))
      .map(
        (directory) => JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8')).name,
      )
      .filter(Boolean),
  );
}

function isWorkspaceSpecifier(specifier, packageNames) {
  return [...packageNames].some((name) => specifier === name || specifier.startsWith(`${name}/`));
}

function declaresLocally(source, name) {
  return new RegExp(
    `^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:function|const|let|var|class|interface|type|enum)\\s+${name}\\b`,
    'm',
  ).test(source);
}

function parseBindings(list) {
  return list
    .split(',')
    .map((part) => part.trim().replace(/^type\s+/, ''))
    .filter(Boolean)
    .map((part) => {
      const [imported, local] = part.split(/\s+as\s+/).map((name) => name.trim());
      return { imported, local: local ?? imported };
    });
}

function findImportRenames(source, packageNames, workspaceImports) {
  const problems = [];
  for (const [, list, specifier] of source.matchAll(namedImportPattern)) {
    if (!isWorkspaceSpecifier(specifier, packageNames)) {
      continue;
    }
    for (const { imported, local } of parseBindings(list)) {
      workspaceImports.add(local);
      if (imported !== local && !declaresLocally(source, imported)) {
        problems.push(`${imported} from ${specifier} is renamed to ${local}`);
      }
    }
  }
  return problems;
}

function findBareAliases(source, workspaceImports) {
  return [...source.matchAll(bareAliasPattern)]
    .filter(([, , , target]) => workspaceImports.has(target))
    .map(([, keyword, alias, target]) => `${keyword} ${alias} only renames ${target}`);
}

/** Returns one message per renamed workspace name in the source. */
export function findRenames(source, packageNames) {
  const workspaceImports = new Set();
  const importRenames = findImportRenames(source, packageNames, workspaceImports);
  return [...importRenames, ...findBareAliases(source, workspaceImports)];
}

export function checkWorkspace(workspaceRoot) {
  const packageNames = readWorkspacePackageNames(workspaceRoot);
  return listWorkspaceSources(workspaceRoot)
    .flatMap((file) =>
      findRenames(readFileSync(path.join(workspaceRoot, file), 'utf8'), packageNames).map(
        (problem) => `${file}: ${problem}`,
      ),
    )
    .toSorted();
}

function main() {
  const problems = checkWorkspace(process.cwd());
  if (problems.length === 0) {
    console.log('Every workspace name keeps its own name.');
    return;
  }
  console.error('Use the name the workspace package exports:');
  for (const problem of problems) {
    console.error(`  ${problem}`);
  }
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
