import chalk from 'chalk';
import type { ReportFormat } from '../types/config.js';

export interface CliBannerDisplayOptions {
  quiet: boolean;
  format: ReportFormat;
  argv?: readonly string[];
  machineReadable?: boolean;
}

const MACHINE_READABLE_BANNER_FLAGS = new Set([
  '--json',
  '--emit-baseframe',
  '--pr-comment',
  '--reporter',
  '--ci',
  '--next-command',
  '--next-tool-call',
  '--ready-tool-calls',
  '--proof-commands',
  '--checklist',
  '--resume-json',
  '--handoff-json',
  '--shortcuts-json',
  '--review-gate-json',
  '--review-policy',
  '--review-replies',
  '--mission-script',
  '--task-card',
  '--runbook',
  '--handoff-prompt',
  '--review-gate',
]);

export function hasMachineReadableBannerFlag(argv: readonly string[]): boolean {
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') break;
    if (MACHINE_READABLE_BANNER_FLAGS.has(token) || token.startsWith('--reporter=')) {
      return true;
    }
    if (token === '--write') {
      const target = argv[i + 1]?.trim().toLowerCase();
      if (target && target.endsWith('.json')) return true;
      i += 1;
      continue;
    }
    if (token.startsWith('--write=')) {
      const target = token.slice('--write='.length).trim().toLowerCase();
      if (target.endsWith('.json')) return true;
    }
  }
  return false;
}

export function shouldRenderCliBanner(options: CliBannerDisplayOptions): boolean {
  if (options.quiet || options.format !== 'console') return false;
  if (options.machineReadable === true) return false;
  if (options.argv && hasMachineReadableBannerFlag(options.argv)) return false;
  return true;
}

export function renderCliBanner(
  options: CliBannerDisplayOptions,
  render: () => void,
  writeError: (message: string) => void = console.error,
): void {
  if (!shouldRenderCliBanner(options)) return;
  try {
    render();
  } catch (err) {
    writeError(chalk.dim(bannerErrorMessage(err)));
  }
}

export function bannerErrorMessage(err: unknown): string {
  return `  [banner error: ${err instanceof Error ? err.message : String(err)}]`;
}
