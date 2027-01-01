import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { findForwardingStatements, findReexportModules } from './check-reexport-modules.mjs';

const fixtures = [];

function createWorkspace(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'reexport-modules-'));
  fixtures.push(root);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

afterEach(() => {
  for (const directory of fixtures.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('findForwardingStatements', () => {
  it('reports named, type and star re-exports, ignoring comments', () => {
    const source = `// export { hidden } from './hidden';
export { a, b as c } from './a';
export type {
  D,
} from './d';
export * from './e';
export const local = 1;
`;
    assert.deepEqual(findForwardingStatements(source), [
      "export { a, b as c } from './a'",
      "export type { D, } from './d'",
      "export * from './e'",
    ]);
  });

  it('reports imported names passed on through a bare export list', () => {
    const source = `import fallback, { a, b as renamed, type C } from './a';
import * as all from './all';
const own = 1;
export { a, renamed, own };
export type { C };
export { fallback, all };
`;
    assert.deepEqual(findForwardingStatements(source), [
      'export { a, renamed }',
      'export { C }',
      'export { fallback, all }',
    ]);
  });

  it('allows a module that exports only what it declares', () => {
    const source = `import { helper } from './helper';
const value = helper();
export { value };
export function other() {}
`;
    assert.deepEqual(findForwardingStatements(source), []);
    assert.deepEqual(findForwardingStatements(''), []);
  });
});

describe('findForwardingStatements default exports', () => {
  it('reports an imported default passed on unused and allows one the module sets up', () => {
    const forward = `import i18next from 'i18next';
export const resources = {};
export default i18next;
`;
    assert.deepEqual(findForwardingStatements(forward), ['export default i18next']);
    const setUp = `import i18n from 'i18next';
initPlatformI18n(i18n, { resources });
export default i18n;
`;
    assert.deepEqual(findForwardingStatements(setUp), []);
    assert.deepEqual(findForwardingStatements('const value = 1;\nexport default value;\n'), []);
  });

  it('follows the default export expression across lines', () => {
    const chained = `import service from 'service';\nexport default service\n  .create();\n`;
    assert.deepEqual(findForwardingStatements(chained), []);
    const nonNull = `import service from 'service';\nexport default service!.create();\n`;
    assert.deepEqual(findForwardingStatements(nonNull), []);
    const beforeDeclaration = `import service from 'service';\nexport default service\nexport const version = 1;\n`;
    assert.deepEqual(findForwardingStatements(beforeDeclaration), ['export default service']);
    const negation = `import service from 'service';\nexport default service\n!enabled;\n`;
    assert.deepEqual(findForwardingStatements(negation), ['export default service']);
  });

  it('reads strings and templates as text and template interpolations as code', () => {
    const quoted = `import service from 'service';\nconst note = 'export default service';\nexport default service;\n`;
    assert.deepEqual(findForwardingStatements(quoted), ['export default service']);
    const interpolated = `import service from 'service';\nexport const details = \`Service: \${service.describe()}\`;\nexport default service;\n`;
    assert.deepEqual(findForwardingStatements(interpolated), []);
    const exampleInTemplate = `import service from 'service';\nexport const usage = \`\nexport default service;\n\`;\nexport default service.create();\n`;
    assert.deepEqual(findForwardingStatements(exampleInTemplate), []);
  });
  it('parses the original source in the mode the file extension names', () => {
    const urlTemplate = `import service from './service';\nexport const docs = \`https://example.com\`;\nexport default service;\n`;
    assert.deepEqual(findForwardingStatements(urlTemplate), ['export default service']);
    const assertionAfter = `import service from './service';\nimport type { Config } from './config';\nconst config = <Config>{};\nexport default service;\n`;
    assert.deepEqual(findForwardingStatements(assertionAfter, 'a.ts'), ['export default service']);
    const assertionUses = `import service from './service';\nimport type { Config } from './config';\nexport default service;\nconst config = <Config>service;\n`;
    assert.deepEqual(findForwardingStatements(assertionUses, 'a.ts'), []);
    const jsxUses = `import service from './service';\nexport default service;\nexport const view = <p>{service.name}</p>;\n`;
    assert.deepEqual(findForwardingStatements(jsxUses, 'a.tsx'), []);
  });
});

describe('findReexportModules', () => {
  it('reports forwarding modules and skips the package entry point', () => {
    const root = createWorkspace({
      'packages/demo/server/package.json': JSON.stringify({
        exports: {
          '.': { '@ksojecki/platform-source': './src/index.ts', default: './dist/index.js' },
        },
      }),
      'packages/demo/server/src/index.ts': "export { plugin } from './feature/plugin';\n",
      'packages/demo/server/src/feature/index.ts': "export { plugin } from './plugin';\n",
      'packages/demo/server/src/feature/plugin.ts': 'export const plugin = 1;\n',
      'packages/demo/server/src/feature/routes.ts':
        "import { plugin } from './plugin';\nexport const routes = [plugin];\nexport { plugin };\n",
      'packages/demo/server/src/types.d.ts': "export * from './feature/plugin';\n",
    });
    assert.deepEqual(findReexportModules(root), [
      "packages/demo/server/src/feature/index.ts: export { plugin } from './plugin'",
      'packages/demo/server/src/feature/routes.ts: export { plugin }',
    ]);
  });
});
