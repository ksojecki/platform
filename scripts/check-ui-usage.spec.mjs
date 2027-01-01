import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { allowlistPath, collectViolations, evaluate, scanSource } from './check-ui-usage.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsx = (markup) => `export function Probe() {\n  return ${markup};\n}\n`;

describe('scanSource rules', () => {
  it('flags daisyUI component classes in class strings', () => {
    assert.deepEqual(scanSource(jsx('<div className="btn btn-sm">x</div>')), ['daisy-class']);
    assert.deepEqual(scanSource(jsx('<div className="hover:btn-sm">x</div>')), ['daisy-class']);
    assert.deepEqual(scanSource(jsx('<div className="!alert">x</div>')), ['daisy-class']);
    assert.deepEqual(scanSource(jsx('<div className="[&_.btn]:btn-sm">x</div>')), ['daisy-class']);
    assert.deepEqual(scanSource(jsx('<div className="stats">x</div>')), ['daisy-class']);
    assert.deepEqual(
      scanSource(jsx('<div className={`card ${isOpen ? "btn-info" : ""}`}>x</div>')),
      ['daisy-class'],
    );
    assert.deepEqual(scanSource(jsx("<div className={clsx('modal', open)}>x</div>")), [
      'daisy-class',
    ]);
  });

  it('accepts layout classes and Tailwind table display utilities', () => {
    assert.deepEqual(scanSource(jsx('<div className="flex gap-2 rounded-box">x</div>')), []);
    assert.deepEqual(scanSource(jsx('<div className="table-cell table-auto">x</div>')), []);
    assert.deepEqual(scanSource(jsx('<div className="buttons-row">x</div>')), []);
  });

  it('flags raw form, heading and dialog elements', () => {
    assert.deepEqual(scanSource(jsx('<input type="text" />')), ['raw-element']);
    assert.deepEqual(scanSource(jsx('<h2 className="text-lg">x</h2>')), ['raw-element']);
    assert.deepEqual(scanSource(jsx('<dialog open>x</dialog>')), ['raw-element']);
  });

  it('accepts shared components and closing tags', () => {
    assert.deepEqual(scanSource(jsx('<Input name="a" />')), []);
    assert.deepEqual(scanSource(jsx('<Button purpose="save">x</Button>')), []);
    assert.deepEqual(scanSource(jsx('<Heading level={2}>x</Heading>')), []);
  });

  it('flags palette colour utilities, including opacity modifiers', () => {
    assert.deepEqual(scanSource(jsx('<p className="text-gray-700">x</p>')), ['palette-color']);
    assert.deepEqual(scanSource(jsx('<p className="bg-red-500/50">x</p>')), ['palette-color']);
    assert.deepEqual(scanSource(jsx('<p className="text-base-content/70">x</p>')), []);
  });

  it('flags arbitrary hex colours in class strings', () => {
    assert.deepEqual(scanSource(jsx('<p className="bg-[#fff]">x</p>')), ['arbitrary-hex']);
    assert.deepEqual(scanSource(jsx('<p className="bg-[#a1b2c3]">x</p>')), ['arbitrary-hex']);
    assert.deepEqual(scanSource(jsx('<p className="bg-[var(--c)]">x</p>')), []);
  });

  it('flags literal colours in inline style objects only', () => {
    assert.deepEqual(scanSource(jsx("<p style={{ color: 'red' }}>x</p>")), ['inline-color']);
    assert.deepEqual(scanSource(jsx("<p style={{ backgroundColor: '#fff' }}>x</p>")), [
      'inline-color',
    ]);
    assert.deepEqual(scanSource(jsx("<p style={{ color: 'var(--c)' }}>x</p>")), []);
    assert.deepEqual(scanSource(jsx('<p style={{ anchorName }}>x</p>')), []);
  });

  it('returns each rule once, sorted', () => {
    const source = jsx('<input className="btn text-gray-700 btn-sm" />');
    assert.deepEqual(scanSource(source), ['daisy-class', 'palette-color', 'raw-element']);
  });
});

describe('evaluate', () => {
  const violation = { file: 'packages/pages/src/A.tsx', rule: 'daisy-class' };
  const entry = { ...violation, reason: 'Migration planned' };

  it('passes when every violation has a reasoned entry', () => {
    assert.deepEqual(evaluate([violation], [entry]), []);
  });

  it('rejects an entry without a reason', () => {
    const errors = evaluate([violation], [{ ...violation, reason: '  ' }]);
    assert.match(errors.join('\n'), /needs a non-empty reason/);
  });

  it('rejects a stale entry with no matching violation', () => {
    const errors = evaluate([], [entry]);
    assert.match(errors.join('\n'), /is stale/);
  });

  it('rejects a new violation without an entry', () => {
    const errors = evaluate([violation], []);
    assert.match(errors.join('\n'), /uses daisy-class/);
    assert.match(errors.join('\n'), /use @ksojecki\/purpose-ui or add a reviewed allowlist entry/);
  });

  it('accepts pending entries while pending is allowed', () => {
    assert.deepEqual(
      evaluate([violation], [{ ...entry, pending: true }], { allowPending: true }),
      [],
    );
  });

  it('rejects pending entries once pending is disallowed', () => {
    const errors = evaluate([violation], [{ ...entry, pending: true }], { allowPending: false });
    assert.match(errors.join('\n'), /still pending/);
  });
});

describe('repository allowlist', () => {
  it('matches the current tree exactly', () => {
    const allowlist = JSON.parse(readFileSync(path.join(repoRoot, allowlistPath), 'utf8'));
    assert.deepEqual(evaluate(collectViolations(repoRoot), allowlist), []);
  });
});
