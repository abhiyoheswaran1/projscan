import ora from 'ora';
import chalk from 'chalk';
import path from 'node:path';

import {
  program,
  getRootPath,
  loadProjectConfig,
  setupLogLevel,
  maybeCompactBanner,
  sliceCliTree,
  assertFormatSupported,
} from '../_shared.js';
import { scanRepository } from '../../core/repositoryScanner.js';
import { detectWorkspaces } from '../../core/monorepo.js';
import { reportStructure } from '../../reporters/consoleReporter.js';
import { reportStructureJson } from '../../reporters/jsonReporter.js';
import { reportStructureMarkdown } from '../../reporters/markdownReporter.js';

export function registerStructure(): void {
  program
    .command('structure')
    .description('Show project directory structure')
    .option('--package <name>', 'monorepo: scope tree to a single workspace package')
    .action(async (cmdOpts) => {
      setupLogLevel();
      maybeCompactBanner();
      const rootPath = getRootPath();
      const format = assertFormatSupported('structure');
      const config = await loadProjectConfig();
      const spinner = format === 'console' ? ora('Scanning...').start() : null;

      try {
        const scan = await scanRepository(rootPath, { ignore: config.ignore });
        let tree = scan.directoryTree;
        let title = path.basename(rootPath);
        if (cmdOpts.package) {
          const ws = await detectWorkspaces(rootPath);
          const pkg = ws.packages.find((p) => p.name === cmdOpts.package);
          if (pkg?.isRoot) {
            title = pkg.name;
          } else {
            const normalizedPath = (pkg?.relativePath ?? '')
              .replace(/\\/g, '/')
              .replace(/^(\.\/)+/, '')
              .replace(/\/+$/, '');
            const sliced = normalizedPath ? sliceCliTree(tree, normalizedPath) : null;
            tree = sliced ?? {
              name: pkg ? path.posix.basename(normalizedPath) || pkg.name : cmdOpts.package,
              path: normalizedPath || cmdOpts.package,
              children: [],
              fileCount: 0,
              totalFileCount: 0,
            };
            title = pkg?.name ?? cmdOpts.package;
          }
        }

        if (spinner) spinner.stop();

        switch (format) {
          case 'json':
            reportStructureJson(tree);
            break;
          case 'markdown':
            reportStructureMarkdown(tree);
            break;
          default:
            reportStructure(tree, title);
        }
      } catch (error) {
        if (spinner) spinner.fail('Structure scan failed');
        console.error(chalk.red(error instanceof Error ? error.message : String(error)));
        process.exit(1);
      }
    });
}
