import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { getToolDefinitions, getToolHandler } from '../../src/mcp/tools.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-mcp-preflight-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }),
  );
  await fs.writeFile(path.join(tmp, 'README.md'), '# fixture\n');
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.writeFile(path.join(tmp, 'src', 'index.ts'), 'export const value = 1;\n');
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('lists projscan_preflight as an MCP tool', () => {
  const names = getToolDefinitions().map((tool) => tool.name);

  expect(names).toContain('projscan_preflight');
});

test('projscan_preflight returns the shared preflight report shape', async () => {
  const handler = getToolHandler('projscan_preflight');
  expect(handler).toBeDefined();

  const result = (await handler?.({ mode: 'before_edit' }, tmp)) as {
    report: { schemaVersion: number; mode: string; verdict: string; summary: string };
  };

  expect(result.report.schemaVersion).toBe(1);
  expect(result.report.mode).toBe('before_edit');
  expect(['proceed', 'caution', 'block']).toContain(result.report.verdict);
  expect(result.report.summary).toContain(result.report.verdict);
});

test('projscan_preflight rejects invalid mode values', async () => {
  const handler = getToolHandler('projscan_preflight');
  expect(handler).toBeDefined();

  await expect(handler?.({ mode: 'before-merge' }, tmp)).rejects.toThrow(
    /before_edit.*before_commit.*before_merge/,
  );
  await expect(handler?.({ mode: 123 }, tmp)).rejects.toThrow(
    /before_edit.*before_commit.*before_merge/,
  );
});

test('projscan_preflight rejects non-positive or non-integer max_changed_files', async () => {
  const handler = getToolHandler('projscan_preflight');
  expect(handler).toBeDefined();

  for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '10']) {
    await expect(handler?.({ max_changed_files: bad }, tmp)).rejects.toThrow(
      /max_changed_files must be a positive integer/,
    );
  }
});

test('projscan_preflight normalizes empty base_ref and head_ref to undefined', async () => {
  const handler = getToolHandler('projscan_preflight');
  expect(handler).toBeDefined();

  const baseline = (await handler?.({ mode: 'before_commit' }, tmp)) as {
    report: { verdict: string; reasons: Array<{ message: string }> };
  };
  const withEmpty = (await handler?.(
    { mode: 'before_commit', base_ref: '   ', head_ref: '' },
    tmp,
  )) as {
    report: { verdict: string; reasons: Array<{ message: string }> };
  };

  expect(withEmpty.report.verdict).toBe(baseline.report.verdict);
  expect(withEmpty.report.reasons).toEqual(baseline.report.reasons);
});
