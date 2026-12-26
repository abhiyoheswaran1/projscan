import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { Fix } from '../types.js';
import { atomicWriteFile } from '../utils/atomicWrite.js';
import { resolveNoSymlinkPath } from '../utils/containedPath.js';
import { fileExists } from '../utils/fileHelpers.js';

export const eslintFix: Fix = {
  id: 'add-eslint',
  title: 'Install and configure ESLint',
  description: 'Installs ESLint and creates a configuration file',
  issueId: 'missing-eslint',

  async apply(rootPath: string): Promise<void> {
    const { stat: configStat } = await resolveNoSymlinkPath(rootPath, '.eslintrc.json', {
      label: 'target path',
    });
    if (configStat !== null && !configStat.isFile()) {
      throw new Error(
        'Refused to write ".eslintrc.json": target exists and is not a regular file.',
      );
    }

    const hasTypeScript = await fileExists(path.join(rootPath, 'tsconfig.json'));

    const packages = ['eslint'];
    if (hasTypeScript) {
      packages.push('@typescript-eslint/parser', '@typescript-eslint/eslint-plugin');
    }

    // execFile (no shell) keeps the package names off any shell command line,
    // and `--ignore-scripts` blocks the scanned repo's npm lifecycle scripts —
    // rootPath is potentially untrusted, so a plain `npm install` here would be
    // an RCE vector the moment a user runs `projscan fix`. See testFix.
    execFileSync('npm', ['install', '--save-dev', '--ignore-scripts', ...packages], {
      cwd: rootPath,
      stdio: 'pipe',
      timeout: 60_000,
    });

    const config = hasTypeScript
      ? {
          env: { node: true, es2022: true },
          parser: '@typescript-eslint/parser',
          plugins: ['@typescript-eslint'],
          extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
          rules: {},
        }
      : {
          env: { node: true, es2022: true },
          extends: ['eslint:recommended'],
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
          rules: {},
        };

    const checked = await resolveNoSymlinkPath(rootPath, '.eslintrc.json', {
      label: 'target path',
    });
    if (checked.stat !== null && !checked.stat.isFile()) {
      throw new Error(
        'Refused to write ".eslintrc.json": target exists and is not a regular file.',
      );
    }
    await atomicWriteFile(checked.absPath, JSON.stringify(config, null, 2) + '\n');
  },
};
