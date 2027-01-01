import path from 'node:path';

const shellQuotedFiles = (files) =>
  files.map((file) => JSON.stringify(path.relative(process.cwd(), file))).join(' ');

export default {
  '*': () => 'pnpm run typecheck',
  '*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}': (files) => [
    'node ./scripts/check-no-deep-src-mocks.mjs',
    `pnpm exec oxlint --fix --deny-warnings --config .oxlintrc.json ${shellQuotedFiles(files)}`,
    `pnpm exec oxfmt --write ${shellQuotedFiles(files)}`,
  ],
  '*.{json,jsonc,md,mdx,yml,yaml,toml,css,scss,less,html,graphql,gql}': (files) =>
    `pnpm exec oxfmt --write --no-error-on-unmatched-pattern ${shellQuotedFiles(files)}`,
};
