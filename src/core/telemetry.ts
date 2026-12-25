export const TELEMETRY_REMOVED_MESSAGE = 'telemetry was removed in this version';
export const DEFAULT_TELEMETRY_ENDPOINT = '';
export const TELEMETRY_HOME_ENV = 'PROJSCAN_TELEMETRY_HOME';
export const TELEMETRY_ENDPOINT_ENV = 'PROJSCAN_TELEMETRY_ENDPOINT';
export const TELEMETRY_DISABLED_ENV = 'PROJSCAN_TELEMETRY_DISABLED';
export const TELEMETRY_NO_NETWORK_ENV = 'PROJSCAN_TELEMETRY_NO_NETWORK';
export const TELEMETRY_SCHEMA_VERSION = 1;

export const TELEMETRY_COLLECTED: readonly string[] = [];

export const TELEMETRY_NEVER_COLLECTED = [
  'source_code',
  'file_paths',
  'repo_names',
  'branch_names',
  'package_names',
  'usernames',
  'emails',
  'raw_findings',
  'secrets',
  'environment_variables',
] as const;

export type TelemetryCommandCategory = string;
export type TelemetryEventStatus = 'success' | 'error';
export type DurationBucket = string;
export type MinutesSavedBucket = string;
export type CountBucket = string;

export interface CommandTelemetryInput {
  commandName: string;
  status: TelemetryEventStatus;
  durationMs: number;
  rootPath: string;
  version: string;
}

export interface TelemetryFeedbackInput {
  repo?: string;
  pr?: string;
  reviewer?: string;
  useful?: boolean;
  minutesSaved?: number;
  preventedBadEdit?: boolean;
  ownerRoutingClear?: boolean;
  nextCommandClear?: boolean;
  falsePositiveRules?: string[];
  missingSignals?: string[];
  noisyFindings?: string[];
  note?: string;
}

export interface TelemetryFeedbackSummary {
  useful?: boolean;
  minutesSavedBucket?: string;
  preventedBadEdit?: boolean;
  falsePositiveReported?: boolean;
}

export interface TelemetryEvent {
  schemaVersion: 1;
  eventType: string;
}

export type TelemetrySender = (events: TelemetryEvent[]) => Promise<{ ok: boolean; status: number }>;

export interface TelemetryOptions {
  configDir?: string;
  endpoint?: string;
  now?: Date;
  sender?: TelemetrySender;
}

export interface RecordTelemetryResult {
  status: 'skipped';
  reason: 'removed';
}

export interface TelemetryStatus {
  schemaVersion: 1;
  enabled: false;
  removed: true;
  mode: 'removed';
  message: string;
  anonymousId: null;
  endpoint: null;
  configPath: null;
  queuePath: null;
  queueLength: 0;
  collected: string[];
  neverCollected: string[];
  controls: string[];
  nextCommands: string[];
}

export interface TelemetryPolicy {
  schemaVersion: 1;
  default: 'removed';
  removed: true;
  message: string;
  prompt: string;
  endpoint: null;
  collected: string[];
  neverCollected: string[];
  controls: string[];
  notes: string[];
}

function buildRemovedStatus(): TelemetryStatus {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    enabled: false,
    removed: true,
    mode: 'removed',
    message: TELEMETRY_REMOVED_MESSAGE,
    anonymousId: null,
    endpoint: null,
    configPath: null,
    queuePath: null,
    queueLength: 0,
    collected: [],
    neverCollected: [...TELEMETRY_NEVER_COLLECTED],
    controls: [
      'projscan telemetry status',
      'projscan telemetry enable',
      'projscan telemetry disable',
      'projscan telemetry explain',
    ],
    nextCommands: [],
  };
}

export function explainTelemetryPolicy(): TelemetryPolicy {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    default: 'removed',
    removed: true,
    message: TELEMETRY_REMOVED_MESSAGE,
    prompt: '',
    endpoint: null,
    collected: [],
    neverCollected: [...TELEMETRY_NEVER_COLLECTED],
    controls: [
      'projscan telemetry status',
      'projscan telemetry enable',
      'projscan telemetry disable',
      'projscan telemetry explain',
    ],
    notes: [
      'Telemetry was removed in projscan 5.2.0.',
      'No usage events are recorded, queued, or transmitted.',
      'Existing `projscan telemetry` subcommands remain as non-breaking no-ops.',
    ],
  };
}

export function getTelemetryOptInPrompt(): string {
  return '';
}

export async function getTelemetryStatus(_options: TelemetryOptions = {}): Promise<TelemetryStatus> {
  return buildRemovedStatus();
}

export async function enableTelemetry(
  _options: TelemetryOptions & { endpoint?: string } = {},
): Promise<TelemetryStatus> {
  return buildRemovedStatus();
}

export async function disableTelemetry(_options: TelemetryOptions = {}): Promise<TelemetryStatus> {
  return buildRemovedStatus();
}

export function buildFeedbackTelemetry(_input: TelemetryFeedbackInput): TelemetryFeedbackSummary {
  return {};
}

export async function recordCommandTelemetry(
  _input: CommandTelemetryInput,
  _options: TelemetryOptions = {},
): Promise<RecordTelemetryResult> {
  return { status: 'skipped', reason: 'removed' };
}

export async function recordFeedbackTelemetry(
  _input: TelemetryFeedbackInput,
  _options: TelemetryOptions & { rootPath?: string; version?: string } = {},
): Promise<RecordTelemetryResult> {
  return { status: 'skipped', reason: 'removed' };
}

export async function flushTelemetry(
  _options: TelemetryOptions = {},
): Promise<RecordTelemetryResult> {
  return { status: 'skipped', reason: 'removed' };
}
