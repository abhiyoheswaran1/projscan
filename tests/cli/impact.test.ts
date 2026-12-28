import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-impact-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    `${JSON.stringify({ name: 'fixture', version: '1.0.0', type: 'module' }, null, 2)}\n`,
  );
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(tmp, 'src', 'leaf.ts'),
    'export function computeLeaf(n: number): number {\n  return n + 1;\n}\n',
  );
  await fs.writeFile(
    path.join(tmp, 'src', 'mid.ts'),
    "import { computeLeaf } from './leaf.js';\nexport function runMid(n: number): number {\n  return computeLeaf(n) * 2;\n}\n",
  );
  await fs.writeFile(
    path.join(tmp, 'src', 'index.ts'),
    "import { runMid } from './mid.js';\nexport function main(): number {\n  return runMid(1);\n}\n",
  );
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('impact reports file target across json, markdown, html, and console formats', async () => {
  const jsonResult = await runCli(['impact', 'src/leaf.ts', '--format', 'json', '--quiet']);
  expect(jsonResult.exitCode).toBe(0);
  const payload = JSON.parse(jsonResult.stdout);
  expect(payload.schemaVersion).toBe(2);
  expect(payload.impact.available).toBe(true);
  expect(payload.impact.target).toEqual({ kind: 'file', value: 'src/leaf.ts' });
  expect(payload.impact.reachable.map((node: { file: string }) => node.file)).toEqual([
    'src/mid.ts',
    'src/index.ts',
  ]);

  const mdResult = await runCli(['impact', 'src/leaf.ts', '--format', 'markdown', '--quiet']);
  expect(mdResult.exitCode).toBe(0);
  expect(mdResult.stdout).toContain('# Impact: file `src/leaf.ts`');
  expect(mdResult.stdout).toContain('`src/mid.ts`');

  const htmlResult = await runCli(['impact', 'src/leaf.ts', '--format', 'html', '--quiet']);
  expect(htmlResult.exitCode).toBe(0);
  expect(htmlResult.stdout).toContain('<html');
  expect(htmlResult.stdout).toContain('src/leaf.ts');

  const consoleResult = await runCli(['impact', 'src/leaf.ts', '--quiet']);
  expect(consoleResult.exitCode).toBe(0);
  expect(consoleResult.stdout).toContain('Impact');
  expect(consoleResult.stdout).toContain('src/leaf.ts');
});

test('impact normalizes ./-prefixed repo-relative file paths', async () => {
  const result = await runCli(['impact', './src/leaf.ts', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.impact.available).toBe(true);
  expect(payload.impact.target.value).toBe('src/leaf.ts');
  expect(payload.impact.totalReachable).toBe(2);
});

test('impact reports symbol target and honors --max-distance', async () => {
  const symResult = await runCli([
    'impact',
    'computeLeaf',
    '--symbol',
    '--format',
    'json',
    '--quiet',
  ]);
  expect(symResult.exitCode).toBe(0);
  const symPayload = JSON.parse(symResult.stdout);
  expect(symPayload.impact.available).toBe(true);
  expect(symPayload.impact.target).toEqual({ kind: 'symbol', value: 'computeLeaf' });
  expect(symPayload.impact.definitionFiles).toEqual(['src/leaf.ts']);
  expect(symPayload.impact.directCallers).toEqual(['src/mid.ts']);

  const bounded = await runCli([
    'impact',
    'src/leaf.ts',
    '--max-distance',
    '1',
    '--format',
    'json',
    '--quiet',
  ]);
  expect(bounded.exitCode).toBe(0);
  const boundedPayload = JSON.parse(bounded.stdout);
  expect(boundedPayload.impact.maxDistance).toBe(1);
  expect(boundedPayload.impact.truncated).toBe(true);
  expect(boundedPayload.impact.reachable).toEqual([{ file: 'src/mid.ts', distance: 1 }]);
});

test.each(['missing.ts', '../outside.ts', '/etc/passwd'])(
  'impact returns unavailable json with exit code 1 for %s',
  async (target) => {
    const result = await runCli(['impact', target, '--format', 'json', '--quiet']);

    expect(result.exitCode).toBe(1);
    const payload = JSON.parse(result.stdout);
    expect(payload.impact.available).toBe(false);
    expect(typeof payload.impact.reason).toBe('string');
  },
);

test.each(['0', '-2', 'abc', '1.5', '2abc'])(
  'impact rejects invalid --max-distance %s cleanly',
  async (value) => {
    const result = await runCli([
      'impact',
      'src/leaf.ts',
      '--max-distance',
      value,
      '--format',
      'json',
      '--quiet',
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--max-distance');
    expect(result.stderr).toContain('value must be a positive integer');
    expect(result.stderr).not.toMatch(/^\s+at\s+/m);
  },
);

async function runCli(
  args: string[],
  cwd = tmp,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd, maxBuffer: 4 * 1024 * 1024 });
}

test('impact finds importers through tsconfig @/* path aliases when include globs are present', async () => {
  const aliasTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-impact-alias-'));
  try {
    await fs.writeFile(
      path.join(aliasTmp, 'tsconfig.json'),
      '{"compilerOptions":{"paths":{"@/*":["./*"]}},"include":["**/*.ts"]}\n',
    );
    await fs.mkdir(path.join(aliasTmp, 'lib'), { recursive: true });
    await fs.mkdir(path.join(aliasTmp, 'app'), { recursive: true });
    await fs.writeFile(path.join(aliasTmp, 'lib', 'hello.ts'), 'export const hello = 1;\n');
    await fs.writeFile(
      path.join(aliasTmp, 'app', 'main.ts'),
      'import { hello } from "@/lib/hello"; console.log(hello);\n',
    );

    const impactResult = await runCli(['impact', 'lib/hello.ts', '--format', 'json', '--quiet'], aliasTmp);
    expect(impactResult.exitCode).toBe(0);
    const impactPayload = JSON.parse(impactResult.stdout);
    expect(impactPayload.impact.available).toBe(true);
    expect(impactPayload.impact.totalReachable).toBe(1);
    expect(impactPayload.impact.reachable).toEqual([{ file: 'app/main.ts', distance: 1 }]);

    const doctorResult = await runCli(['doctor', '--format', 'json', '--quiet'], aliasTmp);
    expect(doctorResult.exitCode).toBe(0);
    const doctorPayload = JSON.parse(doctorResult.stdout);
    const unusedHello = doctorPayload.health.issues.find(
      (issue: { id: string }) => issue.id === 'unused-exports-lib/hello.ts',
    );
    expect(unusedHello).toBeUndefined();
  } finally {
    await fs.rm(aliasTmp, { recursive: true, force: true });
  }
});

test('doctor keeps stdout valid JSON and warns on stderr for malformed tsconfig.json', async () => {
  const badTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-bad-tsconfig-'));
  try {
    await fs.writeFile(path.join(badTmp, 'tsconfig.json'), '{ invalid json');
    await fs.mkdir(path.join(badTmp, 'src'), { recursive: true });
    await fs.writeFile(path.join(badTmp, 'src', 'index.ts'), 'export const x = 1;\n');

    const result = await runCli(['doctor', '--format', 'json', '--quiet'], badTmp);
    expect(result.exitCode).toBe(0);
    const payload = JSON.parse(result.stdout);
    expect(payload.health).toBeDefined();
    expect(result.stderr).toContain('tsconfig.json');
  } finally {
    await fs.rm(badTmp, { recursive: true, force: true });
  }
});
