// End-to-end checks of the real app. The parts run at the same time, each with its own app and folder in tmp/.
//   npm run test:app                          all parts
//   node e2e/run.js editor cutout             only these parts
//   node e2e/run.js --exe "dist/x.exe"        saving with a built app

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launch } from './driver.js';
import { editor } from './editor.js';
import { cutout, smart } from './cutout.js';
import { saving, projects, prepareMod } from './saving.js';

const PARTS = { editor, cutout, smart, saving, projects };
const root = fileURLToPath(new URL('..', import.meta.url));
const repo = process.env.SUBMOD_REPO ?? path.join(root, '../jlmp_vanilla_kingdoms_unit_submod_github_repo');
const shot = path.join(repo, 'screenshots/unit_info/fianna.jpg');
assert.ok(existsSync(shot), `These checks need ${shot}`);

const { values, positionals } = parseArgs({ options: { exe: { type: 'string' } }, allowPositionals: true });
const parts = values.exe ? ['saving'] : positionals.length ? positionals : Object.keys(PARTS);

async function runPart(name) {
  const lines = [];
  let failed = 0;
  const work = path.join(root, 'tmp', values.exe ? 'exe' : name);
  await rm(work, { recursive: true, force: true });
  const profile = path.join(work, 'profile');
  const answers = path.join(work, 'answers.json');
  await mkdir(profile, { recursive: true });
  const data = name === 'saving' ? await prepareMod(work, repo) : null;
  if (values.exe) await writeFile(path.join(profile, 'settings.json'), JSON.stringify({ folders: [data] }));
  const app = await launch({
    command: values.exe ? path.resolve(values.exe) : createRequire(import.meta.url)('electron'),
    args: values.exe ? [] : [path.join(root, 'e2e/app-with-answers.js')],
    env: { CARD_MAKER_ANSWERS: answers },
    profile,
    shots: path.join(work, 'shots'),
  });
  const check = async (what, action) => {
    const start = performance.now();
    const time = () => `${((performance.now() - start) / 1000).toFixed(1)}s`;
    try {
      await action();
      assert.deepEqual(app.problems.splice(0), []);
      lines.push(`  ok    ${what} (${time()})`);
    } catch (err) {
      failed++;
      app.problems.length = 0;
      lines.push(`  FAIL  ${what}\n${err.stack}`);
      await app.shot(`fail-${what.replace(/\W+/g, '-')}`).catch(() => {});
    }
  };
  try {
    await PARTS[name](app, check, { shot, data, work, profile, answers, dialogs: !values.exe });
  } finally {
    const start = performance.now();
    await app.close();
    lines.push(`  closed in ${((performance.now() - start) / 1000).toFixed(1)}s`);
  }
  console.log([name, ...lines].join('\n'));
  return failed;
}

const results = await Promise.allSettled(parts.map(runPart));
for (const r of results) if (r.status === 'rejected') console.log(`FAIL  ${r.reason.stack}`);
const failed = results.some((r) => r.status === 'rejected' || r.value > 0);
console.log(failed ? 'Some checks failed.' : 'All checks passed.');
process.exitCode = failed ? 1 : 0;
