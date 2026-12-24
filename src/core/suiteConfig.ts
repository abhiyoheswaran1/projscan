import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteFile } from '../utils/atomicWrite.js';
import type { BaseframeSuiteConfigV1 } from '../types/baseframe.js';

export const BASEFRAME_SUITE_CONFIG_PATH = '.baseframe/config.json';

export interface WriteSuiteConfigOptions {
  overwrite?: boolean;
  taskPrefix?: string;
  verificationCommands?: string[];
  enableTokenTrace?: boolean;
}

export async function buildDefaultSuiteConfig(
  root: string,
  options: Omit<WriteSuiteConfigOptions, 'overwrite'> = {},
): Promise<BaseframeSuiteConfigV1> {
  const detectedCommands =
    options.verificationCommands ?? (await detectDefaultVerificationCommands(root));
  const taskPrefix = normalizeTaskPrefix(options.taskPrefix ?? 'task');

  return {
    schemaVersion: '1.0',
    suite: 'baseframe-verify',
    taskPrefix,
    tools: {
      projscan: { enabled: true, configPath: '.projscanrc.json' },
      agentloopkit: { enabled: true, configPath: 'agentloop.config.json' },
      agentflight: { enabled: true, configPath: '.agentflight/config.json' },
      veriskit: { enabled: true, configPath: '.veris/config.json' },
      tokentrace: { enabled: options.enableTokenTrace === true, mode: 'read-only' },
    },
    verification: {
      commands: detectedCommands,
    },
    gate: {
      requireVeris: true,
      requireAgentFlight: true,
      partialOk: false,
    },
  };
}

export async function readSuiteConfig(root: string): Promise<BaseframeSuiteConfigV1 | null> {
  const resolvedRoot = path.resolve(root);
  const baseframeDir = path.join(resolvedRoot, '.baseframe');
  const dirStat = await lstatOptional(baseframeDir);
  if (!dirStat) return null;
  if (dirStat.isSymbolicLink()) {
    throw new Error(`Refusing to read symlinked Baseframe directory: ${baseframeDir}`);
  }
  if (!dirStat.isDirectory()) {
    throw new Error(`Baseframe directory path is not a directory: ${baseframeDir}`);
  }
  const rootReal = await fs.realpath(resolvedRoot);
  const dirReal = await fs.realpath(baseframeDir);
  const dirRel = path.relative(rootReal, dirReal);
  if (dirRel === '..' || dirRel.startsWith(`..${path.sep}`) || path.isAbsolute(dirRel)) {
    throw new Error(`Baseframe directory escapes repository root: ${baseframeDir}`);
  }

  const configPath = path.join(resolvedRoot, BASEFRAME_SUITE_CONFIG_PATH);
  const stat = await lstatOptional(configPath);
  if (!stat) return null;
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing to read symlinked Baseframe suite config: ${configPath}`);
  }
  if (!stat.isFile()) {
    throw new Error(`Baseframe suite config path is not a file: ${configPath}`);
  }
  const configReal = await fs.realpath(configPath);
  const configRel = path.relative(rootReal, configReal);
  if (configRel === '..' || configRel.startsWith(`..${path.sep}`) || path.isAbsolute(configRel)) {
    throw new Error(`Baseframe suite config escapes repository root: ${configPath}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(await fs.readFile(configPath, 'utf-8'));
  } catch (err) {
    throw new Error(
      `Invalid JSON in ${BASEFRAME_SUITE_CONFIG_PATH}: ${err instanceof Error ? err.message : 'parse error'}`,
      { cause: err },
    );
  }
  return validateSuiteConfig(parsed);
}

export async function writeSuiteConfig(
  root: string,
  options: WriteSuiteConfigOptions = {},
): Promise<{ path: string; created: boolean; config: BaseframeSuiteConfigV1 }> {
  const resolvedRoot = path.resolve(root);
  await ensureSafeBaseframeDir(resolvedRoot);
  const configPath = path.join(resolvedRoot, BASEFRAME_SUITE_CONFIG_PATH);
  const existing = await lstatOptional(configPath);
  if (existing?.isSymbolicLink()) {
    throw new Error(`Refusing to write symlinked Baseframe suite config: ${configPath}`);
  }
  if (existing && !existing.isFile()) {
    throw new Error(`Existing Baseframe suite config path is not a file: ${configPath}`);
  }
  if (existing && !options.overwrite) {
    const config = await readSuiteConfig(resolvedRoot);
    if (!config) {
      throw new Error(`Could not read existing Baseframe suite config: ${configPath}`);
    }
    return { path: BASEFRAME_SUITE_CONFIG_PATH, created: false, config };
  }

  const config = await buildDefaultSuiteConfig(resolvedRoot, options);
  await atomicWriteFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
  return { path: BASEFRAME_SUITE_CONFIG_PATH, created: !existing, config };
}

export function validateSuiteConfig(value: unknown): BaseframeSuiteConfigV1 {
  if (!isRecord(value)) {
    throw new Error('Baseframe suite config must be a JSON object.');
  }
  if (value.schemaVersion !== '1.0') {
    throw new Error(
      `Unsupported Baseframe suite config schemaVersion "${String(value.schemaVersion)}". Expected "1.0".`,
    );
  }
  if (value.suite !== 'baseframe-verify') {
    throw new Error(
      `Invalid Baseframe suite identifier "${String(value.suite)}". Expected "baseframe-verify".`,
    );
  }
  if (typeof value.taskPrefix !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(value.taskPrefix)) {
    throw new Error('Baseframe suite config taskPrefix must be 1-32 filesystem-safe characters.');
  }
  if (!isRecord(value.tools)) {
    throw new Error('Baseframe suite config requires a tools object.');
  }
  for (const name of ['projscan', 'agentloopkit', 'agentflight', 'veriskit', 'tokentrace'] as const) {
    const tool = value.tools[name];
    if (!isRecord(tool) || typeof tool.enabled !== 'boolean') {
      throw new Error(`Baseframe suite config tools.${name}.enabled must be a boolean.`);
    }
    if (tool.configPath !== undefined) {
      assertSafeRepoRelativePath(tool.configPath, `tools.${name}.configPath`);
    }
  }
  if (
    !isRecord(value.verification) ||
    !Array.isArray(value.verification.commands) ||
    value.verification.commands.some((cmd) => typeof cmd !== 'string' || cmd.trim().length === 0)
  ) {
    throw new Error('Baseframe suite config verification.commands must be an array of non-empty strings.');
  }
  if (
    !isRecord(value.gate) ||
    typeof value.gate.requireVeris !== 'boolean' ||
    typeof value.gate.requireAgentFlight !== 'boolean' ||
    typeof value.gate.partialOk !== 'boolean'
  ) {
    throw new Error('Baseframe suite config gate fields must be booleans.');
  }
  return value as unknown as BaseframeSuiteConfigV1;
}

async function detectDefaultVerificationCommands(root: string): Promise<string[]> {
  const pkgPath = path.join(root, 'package.json');
  try {
    const parsed = JSON.parse(await fs.readFile(pkgPath, 'utf-8')) as {
      scripts?: Record<string, unknown>;
    };
    const scripts = isRecord(parsed.scripts) ? parsed.scripts : {};
    const commands: string[] = [];
    if (typeof scripts.typecheck === 'string' && scripts.typecheck.trim()) {
      commands.push('npm run typecheck');
    }
    if (typeof scripts.lint === 'string' && scripts.lint.trim()) {
      commands.push('npm run lint');
    }
    if (
      typeof scripts.test === 'string' &&
      scripts.test.trim() &&
      !scripts.test.includes('no test specified')
    ) {
      commands.push('npm test');
    }
    if (typeof scripts.build === 'string' && scripts.build.trim()) {
      commands.push('npm run build');
    }
    return commands;
  } catch {
    return [];
  }
}

function normalizeTaskPrefix(prefix: string): string {
  const trimmed = prefix.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(trimmed)) {
    throw new Error(
      `Invalid taskPrefix "${prefix}". Use 1-32 characters starting with a letter or digit (letters, digits, "-", "_").`,
    );
  }
  return trimmed;
}

function assertSafeRepoRelativePath(value: unknown, label: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Baseframe suite config ${label} must be a non-empty relative path.`);
  }
  if (
    value.includes('\0') ||
    path.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value) ||
    value.split(/[\\/]+/).includes('..')
  ) {
    throw new Error(`Baseframe suite config ${label} must be a safe repo-relative path.`);
  }
}

async function ensureSafeBaseframeDir(root: string): Promise<void> {
  const rootReal = await fs.realpath(root);
  const dirPath = path.join(root, '.baseframe');
  let stat = await lstatOptional(dirPath);
  if (!stat) {
    await fs.mkdir(dirPath, { recursive: false }).catch((err) => {
      if (!isNodeErrorCode(err, 'EEXIST')) throw err;
    });
    stat = await lstatOptional(dirPath);
  }
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(`Refusing to write through unsafe Baseframe directory: ${dirPath}`);
  }
  const dirReal = await fs.realpath(dirPath);
  const rel = path.relative(rootReal, dirReal);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Baseframe directory escapes repository root: ${dirPath}`);
  }
}

async function lstatOptional(filePath: string) {
  try {
    return await fs.lstat(filePath);
  } catch (err) {
    if (isNodeErrorCode(err, 'ENOENT')) return undefined;
    throw err;
  }
}

function isNodeErrorCode(err: unknown, code: string): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === code
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
