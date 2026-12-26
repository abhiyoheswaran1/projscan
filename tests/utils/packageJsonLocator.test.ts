import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { findDependencyLines } from '../../src/utils/packageJsonLocator.js';

async function makeTempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'projscan-pkgjson-'));
}

describe('findDependencyLines', () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await makeTempDir();
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('returns null when package.json is missing', async () => {
    const result = await findDependencyLines(tmp);
    expect(result).toBeNull();
  });

  it('finds the line of each dependency in every section', async () => {
    const pkg = [
      '{',
      '  "name": "example",',
      '  "dependencies": {',
      '    "chalk": "^5.0.0",',
      '    "commander": "^12.0.0"',
      '  },',
      '  "devDependencies": {',
      '    "vitest": "^2.0.0",',
      '    "typescript": "^5.6.0"',
      '  }',
      '}',
      '',
    ].join('\n');
    await fs.writeFile(path.join(tmp, 'package.json'), pkg);

    const result = await findDependencyLines(tmp);
    expect(result).not.toBeNull();
    expect(result!.lineOfDependency.get('chalk')).toBe(4);
    expect(result!.lineOfDependency.get('commander')).toBe(5);
    expect(result!.lineOfDependency.get('vitest')).toBe(8);
    expect(result!.lineOfDependency.get('typescript')).toBe(9);
  });

  it('handles absence of sections', async () => {
    await fs.writeFile(path.join(tmp, 'package.json'), '{ "name": "x" }');
    const result = await findDependencyLines(tmp);
    expect(result).not.toBeNull();
    expect(result!.lineOfDependency.size).toBe(0);
  });

  it('does not bleed into subsequent sections after an empty dependencies object', async () => {
    const pkg = [
      '{',
      '  "name": "monorepo-root",',
      '  "dependencies": {},',
      '  "scripts": {',
      '    "build": "tsc"',
      '  },',
      '  "devDependencies": {',
      '    "vitest": "^2.0.0"',
      '  }',
      '}',
      '',
    ].join('\n');
    await fs.writeFile(path.join(tmp, 'package.json'), pkg);

    const result = await findDependencyLines(tmp);
    expect(result).not.toBeNull();
    expect(result!.lineOfDependency.has('build')).toBe(false);
    expect(result!.lineOfDependency.get('vitest')).toBe(8);
  });

  it('finds dependencies on single-line sections without leaking to later keys', async () => {
    const pkg = [
      '{',
      '  "name": "example",',
      '  "dependencies": { "chalk": "^5.0.0", "zod": "^3.23.0" },',
      '  "scripts": {',
      '    "test": "vitest"',
      '  }',
      '}',
      '',
    ].join('\n');
    await fs.writeFile(path.join(tmp, 'package.json'), pkg);

    const result = await findDependencyLines(tmp);
    expect(result).not.toBeNull();
    expect(result!.lineOfDependency.get('chalk')).toBe(3);
    expect(result!.lineOfDependency.get('zod')).toBe(3);
    expect(result!.lineOfDependency.has('test')).toBe(false);
  });

  it('finds the last dependency when its closing brace shares the same line', async () => {
    const pkg = [
      '{',
      '  "name": "example",',
      '  "dependencies": {',
      '    "chalk": "^5.0.0" },',
      '  "scripts": {',
      '    "lint": "eslint ."',
      '  }',
      '}',
      '',
    ].join('\n');
    await fs.writeFile(path.join(tmp, 'package.json'), pkg);

    const result = await findDependencyLines(tmp);
    expect(result).not.toBeNull();
    expect(result!.lineOfDependency.get('chalk')).toBe(4);
    expect(result!.lineOfDependency.has('lint')).toBe(false);
  });
});
