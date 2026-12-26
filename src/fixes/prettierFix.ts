import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import type { Fix } from '../types.js';
import { atomicWriteFile } from '../utils/atomicWrite.js';
import { resolveNoSymlinkPath } from '../utils/containedPath.js';

export const prettierFix: Fix = {
  id: 'add-prettier',
  title: 'Install and configure Prettier',
  description: 'Installs Prettier and creates a configuration file',
  issueId: 'missing-prettier',

  async apply(rootPath: string): Promise<void> {
    const initialConfig = await resolveNoSymlinkPath(rootPath, '.prettierrc', {
      label: 'target path',
    });
    if (initialConfig.stat !== null && !initialConfig.stat.isFile()) {
      throw new Error('Refused to write ".prettierrc": target exists and is not a regular file.');
    }
    const initialPkg = await resolveNoSymlinkPath(rootPath, 'package.json', {
      label: 'target path',
    });
    if (initialPkg.stat !== null && !initialPkg.stat.isFile()) {
      throw new Error('Refused to modify "package.json": target exists and is not a regular file.');
    }

    // `--ignore-scripts`: see testFix — rootPath is untrusted, so block the
    // scanned repo's npm lifecycle scripts (RCE vector). execFile (no shell)
    // avoids putting anything on a shell command line.
    execFileSync('npm', ['install', '--save-dev', '--ignore-scripts', 'prettier'], {
      cwd: rootPath,
      stdio: 'pipe',
      timeout: 60_000,
    });

    const config = {
      semi: true,
      singleQuote: true,
      trailingComma: 'all',
      printWidth: 100,
      tabWidth: 2,
    };

    const configTarget = await resolveNoSymlinkPath(rootPath, '.prettierrc', {
      label: 'target path',
    });
    if (configTarget.stat !== null && !configTarget.stat.isFile()) {
      throw new Error('Refused to write ".prettierrc": target exists and is not a regular file.');
    }
    await atomicWriteFile(configTarget.absPath, JSON.stringify(config, null, 2) + '\n');

    // Add format script to package.json if not present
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
      if (!pkg.scripts.format) {
        pkg.scripts.format = 'prettier --write .';
        await atomicWriteFile(pkgTarget.absPath, JSON.stringify(pkg, null, 2) + '\n');
      }
    } catch (err: unknown) {
      if (err instanceof Error && 'code' in err && err.code === 'ENOENT') {
        return; // No package.json - nothing to update
      }
      throw err; // Re-throw JSON parse errors or unexpected failures
    }
  },
};
