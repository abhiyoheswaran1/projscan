import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProveReceipt, ProveReport } from '../../src/types/prove.js';

const mockState = vi.hoisted(() => ({
  receipt: undefined as ProveReceipt | undefined,
}));

vi.mock('../../src/core/prove.js', () => ({
  computeProve: vi.fn(async () => ({ receipt: mockState.receipt }) as unknown as ProveReport),
}));

import { computeGuard } from '../../src/core/guard.js';

function makeReceipt(overrides: {
  proofStatus?: ProveReceipt['proofStatus']['status'];
  sufficiencyStatus?: NonNullable<ProveReceipt['proofSufficiency']>['status'];
}): ProveReceipt {
  return {
    schemaVersion: 1,
    scope: {
      status: 'within-contract',
      changedFiles: ['src/core/guard.ts'],
      forbiddenTouched: [],
      outsideAllowed: [],
      inScope: ['src/core/guard.ts'],
    },
    proofStatus: {
      status: overrides.proofStatus ?? 'passed',
      requiredCommands: ['npm test'],
      passedCommands: overrides.proofStatus === 'failed' ? [] : ['npm test'],
      missingCommands: [],
      failedCommands: overrides.proofStatus === 'failed' ? ['npm test'] : [],
      staleCommands: [],
      recordedRuns: [],
    },
    ...(overrides.sufficiencyStatus
      ? {
          proofSufficiency: {
            status: overrides.sufficiencyStatus,
            summary: `sufficiency is ${overrides.sufficiencyStatus}`,
            requirements: [],
            strongRequirements: [],
            adequateRequirements: [],
            weakRequirements: [],
            missingRequirements: [],
            staleRequirements: [],
            failedRequirements: [],
          },
        }
      : {}),
    reviewerDecision: 'needs-focused-review',
    requiredReviewers: [],
    nextCommands: [],
  } as unknown as ProveReceipt;
}

describe('computeGuard status and summary semantics', () => {
  beforeEach(() => {
    mockState.receipt = undefined;
  });

  it('blocks with exitCode 3 when proofSufficiency is failed even if proofStatus passed', async () => {
    mockState.receipt = makeReceipt({
      proofStatus: 'passed',
      sufficiencyStatus: 'failed',
    });

    const guard = await computeGuard('/tmp/repo');

    expect(guard.status).toBe('blocked');
    expect(guard.exitCode).toBe(3);
    expect(guard.reviewerAction).toBe('rerun-proof');
    expect(guard.proof.sufficiencyStatus).toBe('failed');
  });

  it('reports proofSufficiency status in attention summary when proofStatus is passed', async () => {
    mockState.receipt = makeReceipt({
      proofStatus: 'passed',
      sufficiencyStatus: 'weak',
    });

    const guard = await computeGuard('/tmp/repo');

    expect(guard.status).toBe('attention');
    expect(guard.exitCode).toBe(1);
    expect(guard.summary).toBe('attention: proof sufficiency is weak.');
    expect(guard.reviewerAction).toBe('run-proof');
  });

  it('requests rerun-proof when proofStatus passed but proofSufficiency is stale', async () => {
    mockState.receipt = makeReceipt({
      proofStatus: 'passed',
      sufficiencyStatus: 'stale',
    });

    const guard = await computeGuard('/tmp/repo');

    expect(guard.status).toBe('attention');
    expect(guard.exitCode).toBe(1);
    expect(guard.summary).toBe('attention: proof sufficiency is stale.');
    expect(guard.reviewerAction).toBe('rerun-proof');
  });
});
