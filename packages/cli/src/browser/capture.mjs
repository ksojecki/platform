#!/usr/bin/env node
// Run a JSON step list in one headless Chrome session and save screenshots.
//
//   capture-page <spec.json>
//
// spec = { "outDir": "tmp/browser-check/<run-id>", "steps": [ ... ] }
// Steps (one key each):
//   { "new": url }                     open a page and make it current
//   { "goto": url }                    navigate the current page
//   { "resize": [width, height] }      desktop [1440, 900], mobile [375, 812]
//   { "wait": ms }                     fixed delay
//   { "waitText": "text" }             wait until the text is on the page
//   { "clickLabel": "Save" }           click an enabled button or link by accessible name
//   { "click": "uid" }                 click a snapshot uid
//   { "login": { "env": file, "userKey": "A", "passKey": "B", "submit": "Sign in" } }
//                                      fill the first two textboxes from a local env file (values are never printed)
//   { "upload": { "label": "Choose file", "file": path } }
//   { "eval": "() => document.title" } evaluate a function, prints a short result
//   { "snap": 3000 }                   print the first N characters of the accessibility snapshot
//   { "shot": "name" }                 save <outDir>/<name>.png
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { resolveBrowserRoot, startHeadlessChromeDevtools } from './headless-chrome-devtools.mjs';

const specPath = process.argv[2];
const usage = 'Usage: capture-page <spec.json>';
if (specPath === '--help') {
  console.log(usage);
  process.exit(0);
}
if (!specPath) {
  throw new Error(usage);
}
const spec = JSON.parse(await readFile(specPath, 'utf8'));
const repoRoot = resolveBrowserRoot();
const outDir = resolve(repoRoot, spec.outDir ?? 'tmp/browser-check');
await mkdir(outDir, { recursive: true });

const session = await startHeadlessChromeDevtools();
const client = session.client;
const text = (result) =>
  (result.content ?? [])
    .filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n');
const call = (name, args) => client.callTool({ name, arguments: args });
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let pageId;

async function snapshot() {
  return text(await call('take_snapshot', { pageId }));
}

async function findControl(snap, role, name) {
  const match = snap.match(new RegExp(`uid=(\\S+) ${role} "${escapeRegExp(name)}"[^\\n]*`));
  if (!match || /disabled/.test(match[0])) {
    throw new Error(`No enabled ${role} named "${name}"`);
  }
  return match[1];
}

async function readEnv(file, key) {
  const match = (await readFile(file, 'utf8')).match(new RegExp(`^${key}=(.*)$`, 'm'));
  if (!match) {
    throw new Error(`${key} missing in ${file}`);
  }
  return match[1].trim().replace(/^["']|["']$/g, '');
}

const steps = {
  async new(url) {
    await call('new_page', { url });
    // The newest page is listed last as "<id>: <url>".
    const ids = [...text(await call('list_pages', {})).matchAll(/^(\d+):/gm)].map((m) =>
      Number(m[1]),
    );
    pageId = ids.at(-1);
  },
  async goto(url) {
    await call('navigate_page', { pageId, type: 'url', url });
  },
  async resize([width, height]) {
    await call('resize_page', { pageId, width, height });
  },
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  async waitText(value) {
    await call('wait_for', { pageId, text: value, timeout: 15000 });
  },
  async clickLabel(label) {
    const snap = await snapshot();
    const role = new RegExp(`(?:button|link) "${escapeRegExp(label)}"`)
      .exec(snap)?.[0]
      .split(' ')[0];
    await call('click', { pageId, uid: await findControl(snap, role ?? 'button', label) });
  },
  async click(uid) {
    await call('click', { pageId, uid });
  },
  async login({ env, userKey, passKey, submit }) {
    const snap = await snapshot();
    const boxes = [...snap.matchAll(/uid=(\S+) textbox/g)].map((m) => m[1]);
    await call('fill', { pageId, uid: boxes[0], value: await readEnv(env, userKey) });
    await call('fill', { pageId, uid: boxes[1], value: await readEnv(env, passKey) });
    await call('click', { pageId, uid: await findControl(snap, 'button', submit) });
  },
  async upload({ label, file }) {
    const uid = await findControl(await snapshot(), 'button', label);
    await call('upload_file', { pageId, uid, filePaths: [resolve(repoRoot, file)] });
  },
  async eval(fn) {
    console.log(
      'eval',
      text(await call('evaluate_script', { pageId, function: fn })).slice(0, 300),
    );
  },
  async snap(limit) {
    console.log((await snapshot()).slice(0, limit));
  },
  async shot(name) {
    const result = await call('take_screenshot', { pageId, format: 'png' });
    const image = result.content.find((item) => item.type === 'image');
    if (!image) {
      throw new Error(`No image returned for ${name}`);
    }
    await writeFile(join(outDir, `${name}.png`), Buffer.from(image.data, 'base64'));
    console.log('saved', join(outDir, `${name}.png`));
  },
};

try {
  // Steps must run in order, so chain them instead of awaiting inside a loop.
  await spec.steps.reduce(async (previous, step) => {
    await previous;
    const [action] = Object.keys(step);
    if (!steps[action]) {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
    await steps[action](step[action]);
  }, Promise.resolve());
} finally {
  await session.close();
}
