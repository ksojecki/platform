import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Name each module and folder for what it holds. A name that is, or ends in, `utils`, `common`,
// `helpers` or `misc` says nothing about its contents. Test support files keep their
// `.test-utils.*`, `.spec.helpers.*` and `test-helpers.*` names, which tooling matches on.

const vagueSuffix = /(?:utils|common|helpers|misc)$/i;
const testSupportName = /(?:\.test-utils|\.spec\.helpers|(?:^|[-.])test-helpers)$/i;

function stem(segment) {
  const firstDot = segment.indexOf('.');
  return firstDot <= 0 ? segment : segment.slice(0, firstDot);
}

function withoutExtension(segment) {
  return segment.replace(/\.[^.]+$/, '');
}

/** Returns the vague segment of a path, or undefined when every segment names its contents. */
export function vagueSegment(filePath) {
  const segments = filePath.split('/');
  return segments.find((segment, index) => {
    const isFile = index === segments.length - 1;
    if (isFile && testSupportName.test(withoutExtension(segment))) {
      return false;
    }
    return vagueSuffix.test(isFile ? stem(segment) : segment);
  });
}

export function findVagueNames(files) {
  return files
    .filter((file) => /^(?:packages|scripts)\//.test(file))
    .map((file) => ({ file, segment: vagueSegment(file) }))
    .filter(({ segment }) => segment !== undefined);
}

function main() {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  const problems = findVagueNames(files);
  if (problems.length === 0) {
    console.log('Every module and folder is named for what it holds.');
    return;
  }
  console.error('Rename these for what they hold (no utils, common, helpers or misc):');
  for (const { file, segment } of problems) {
    console.error(`  ${file} (${segment})`);
  }
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
