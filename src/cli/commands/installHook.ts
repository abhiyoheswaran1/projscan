import fs from 'node:fs/promises';
import path from 'node:path';
import chalk from 'chalk';

import {
  program,
  getRootPath,
  setupLogLevel,
  maybeCompactBanner,
  assertFormatSupported,
} from '../_shared.js';

/**
 * `projscan install-hook` (1.6+) — write `.git/hooks/pre-commit`
 * that runs `projscan ci --changed-only --min-score <threshold>`.
 *
 * Skipped if the cwd is not a git repository. Refuses to overwrite
 * an existing hook unless --force is passed; prints the new content
 * for manual merging if there's a conflict.
 */
export function registerInstallHook(): void {
  program
    .command('install-hook')
    .description('Install a pre-commit git hook running projscan ci --changed-only (1.6+)')
    .option('--threshold <n>', 'min-score threshold for the hook (default 70)')
    .option('--force', 'overwrite an existing pre-commit hook (default: refuse)')
    .action(async (opts: { threshold?: string; force?: boolean }) => {
      setupLogLevel();
      maybeCompactBanner();
      assertFormatSupported('install-hook');
      const rootPath = getRootPath();
      try {
        const threshold =
          opts.threshold !== undefined ? parseHookThreshold(opts.threshold) : 70;
        await runInstallHook(rootPath, threshold, opts.force === true);
      } catch (error) {
        console.error(chalk.red(error instanceof Error ? error.message : String(error)));
        process.exit(1);
      }
    });
}

function parseHookThreshold(value: string): number {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error('--threshold must be an integer between 0 and 100');
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
    throw new Error('--threshold must be an integer between 0 and 100');
  }
  return parsed;
}

async function runInstallHook(rootPath: string, threshold: number, force: boolean): Promise<void> {
  const rootReal = await fs.realpath(path.resolve(rootPath));
  const gitDir = path.join(rootPath, '.git');
  const gitStat = await lstatOptional(gitDir);
  if (!gitStat) {
    console.error(chalk.red('✗ Not a git repository (no .git/ directory at the project root).'));
    process.exit(1);
    return;
  }
  if (gitStat.isSymbolicLink()) {
    throw new Error('Refusing to install hook through symlinked .git path.');
  }
  if (!gitStat.isDirectory()) {
    console.error(chalk.red('✗ Not a git repository (no .git/ directory at the project root).'));
    process.exit(1);
    return;
  }
  const gitDirReal = await fs.realpath(gitDir);
  if (!isContainedWithin(rootReal, gitDirReal)) {
    throw new Error('Refusing to install hook outside the project root.');
  }

  const hooksDir = path.join(gitDir, 'hooks');
  let hooksStat = await lstatOptional(hooksDir);
  if (hooksStat) {
    if (hooksStat.isSymbolicLink()) {
      throw new Error('Refusing to install hook through symlinked .git/hooks path.');
    }
    if (!hooksStat.isDirectory()) {
      throw new Error('Refusing to install hook because .git/hooks is not a directory.');
    }
  } else {
    await fs.mkdir(hooksDir, { recursive: true });
    hooksStat = await lstatOptional(hooksDir);
    if (!hooksStat || hooksStat.isSymbolicLink() || !hooksStat.isDirectory()) {
      throw new Error('Refusing to install hook because .git/hooks is not a safe directory.');
    }
  }
  const hooksDirReal = await fs.realpath(hooksDir);
  if (!isContainedWithin(rootReal, hooksDirReal) || !isContainedWithin(gitDirReal, hooksDirReal)) {
    throw new Error('Refusing to install hook outside the project root.');
  }

  const hookPath = path.join(hooksDir, 'pre-commit');
  const hookStat = await lstatOptional(hookPath);
  if (hookStat) {
    if (hookStat.isSymbolicLink()) {
      throw new Error('Refusing to install hook at symlinked .git/hooks/pre-commit.');
    }
    if (!hookStat.isFile()) {
      throw new Error('Refusing to install hook because .git/hooks/pre-commit is not a regular file.');
    }
    const hookReal = await fs.realpath(hookPath);
    if (!isContainedWithin(rootReal, hookReal) || !isContainedWithin(hooksDirReal, hookReal)) {
      throw new Error('Refusing to install hook outside the project root.');
    }
  }

  const content = buildHookScript(threshold);
  if (hookStat && !force) {
    console.log('');
    console.log(chalk.yellow('⚠ .git/hooks/pre-commit already exists. Refusing to overwrite.'));
    console.log(chalk.dim('  Pass --force to overwrite, or merge manually with the script below:'));
    console.log('');
    console.log(prefixIndent(content, '  '));
    return;
  }

  await fs.writeFile(hookPath, content, 'utf-8');
  await fs.chmod(hookPath, 0o755);
  console.log('');
  console.log(chalk.green('✓ Installed .git/hooks/pre-commit'));
  console.log(
    chalk.dim(
      `  Threshold: ${threshold}/100. Runs \`projscan ci --changed-only\` on every commit.`,
    ),
  );
  console.log(
    chalk.dim('  Skip the hook for one commit with `git commit --no-verify` (use sparingly).'),
  );
}

async function lstatOptional(filePath: string) {
  try {
    return await fs.lstat(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function isContainedWithin(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function buildHookScript(threshold: number): string {
  return [
    '#!/bin/sh',
    '# Installed by `projscan install-hook` (1.6+).',
    '# Runs projscan ci --changed-only on staged files. Fails the commit',
    '# when the project health score drops below the threshold.',
    `# Threshold: ${threshold}/100.`,
    '',
    'set -e',
    `npx projscan ci --changed-only --min-score ${threshold}`,
    '',
  ].join('\n');
}

function prefixIndent(text: string, indent: string): string {
  return text
    .split('\n')
    .map((l) => indent + l)
    .join('\n');
}
