import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Fix } from '../types.js';
import { atomicWriteFile } from '../utils/atomicWrite.js';
import { resolveNoSymlinkPath } from '../utils/containedPath.js';
import { fileExists } from '../utils/fileHelpers.js';

export const testFix: Fix = {
  id: 'add-tests',
  title: 'Install and configure Vitest',
  description: 'Installs Vitest and creates a sample test file',
  issueId: 'missing-test-framework',

  async apply(rootPath: string): Promise<void> {
    const initialPkg = await resolveNoSymlinkPath(rootPath, 'package.json', {
      label: 'target path',
    });
    if (initialPkg.stat !== null && !initialPkg.stat.isFile()) {
      throw new Error('Refused to modify "package.json": target exists and is not a regular file.');
    }
    const initialTestsDir = await resolveNoSymlinkPath(rootPath, 'tests', {
      label: 'target directory',
    });
    if (initialTestsDir.stat !== null && !initialTestsDir.stat.isDirectory()) {
      throw new Error('Refused to use "tests": target exists and is not a directory.');
    }

    // `--ignore-scripts`: rootPath is the scanned (potentially untrusted) repo.
    // Without it, `npm install` would run that repo's preinstall/install/
    // postinstall/prepare lifecycle scripts — and any installed dependency's
    // install scripts — turning `projscan fix` into arbitrary code execution
    // on a hostile repo. execFile (no shell) also keeps package names off any
    // shell command line.
    execFileSync('npm', ['install', '--save-dev', '--ignore-scripts', 'vitest'], {
      cwd: rootPath,
      stdio: 'pipe',
      timeout: 60_000,
    });

    // Add test script to package.json
    const pkgTarget = await resolveNoSymlinkPath(rootPath, 'package.json', {
      label: 'target path',
    });
    if (pkgTarget.stat !== null && !pkgTarget.stat.isFile()) {
      throw new Error('Refused to modify "package.json": target exists and is not a regular file.');
    }
    try {
      const raw = await fs.readFile(pkgTarget.absPath, 'utf-8');
      const pkg = JSON.parse(raw);

      if (!pkg.scripts) pkg.scripts = {};
      if (!pkg.scripts.test) {
        pkg.scripts.test = 'vitest run';
      }
      if (!pkg.scripts['test:watch']) {
        pkg.scripts['test:watch'] = 'vitest';
      }

      await atomicWriteFile(pkgTarget.absPath, JSON.stringify(pkg, null, 2) + '\n');
    } catch (err: unknown) {
      if (err instanceof Error && 'code' in err && err.code === 'ENOENT') {
        return; // No package.json - nothing to update
      }
      throw err; // Re-throw JSON parse errors or unexpected failures
    }

    // Create tests directory and sample test
    const testsDirTarget = await resolveNoSymlinkPath(rootPath, 'tests', {
      label: 'target directory',
    });
    if (testsDirTarget.stat !== null && !testsDirTarget.stat.isDirectory()) {
      throw new Error('Refused to use "tests": target exists and is not a directory.');
    }
    await fs.mkdir(testsDirTarget.absPath, { recursive: true });

    const hasTypeScript = await fileExists(path.join(rootPath, 'tsconfig.json'));
    const ext = hasTypeScript ? 'ts' : 'js';

    const sampleTest = `import { describe, it, expect } from 'vitest';

describe('example', () => {
  it('should pass', () => {
    expect(1 + 1).toBe(2);
  });
});
`;

    const relTestFile = path.posix.join('tests', `example.test.${ext}`);
    const testFileTarget = await resolveNoSymlinkPath(rootPath, relTestFile, {
      label: 'target path',
    });
    if (testFileTarget.stat !== null && !testFileTarget.stat.isFile()) {
      throw new Error(
        `Refused to write "${relTestFile}": target exists and is not a regular file.`,
      );
    }
    const exists = await fileExists(testFileTarget.absPath);
    if (!exists) {
      await atomicWriteFile(testFileTarget.absPath, sampleTest);
    }
  },
};
