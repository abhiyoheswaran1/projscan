#!/usr/bin/env node

import chalk from 'chalk';

import { program } from './_shared.js';
import { registerCliCommands } from './registerCommands.js';

registerCliCommands();
program.commands.find((cmd) => cmd.name() === 'analyze')?.allowExcessArguments(false);

program.parseAsync().catch((error: unknown) => {
  const message = error instanceof Error && error.message ? error.message : String(error);
  console.error(chalk.red(message));
  if (program.opts().verbose && error instanceof Error && error.stack) {
    console.error(chalk.dim(error.stack));
  }
  process.exit(1);
});
