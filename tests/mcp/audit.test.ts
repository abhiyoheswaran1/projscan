import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditReport } from '../../src/types.js';

const mockRunAudit = vi.fn<
  (rootPath: string, options?: { packageFilter?: string }) => Promise<AuditReport>
>();

vi.mock('../../src/core/auditRunner.js', () => ({
  runAudit: mockRunAudit,
}));

const { getToolHandler } = await import('../../src/mcp/tools.js');

describe('projscan_audit MCP tool', () => {
  beforeEach(() => {
    mockRunAudit.mockReset();
  });

  it('preserves report.reason when package scoping fails', async () => {
    mockRunAudit.mockResolvedValue({
      available: true,
      summary: { critical: 0, high: 1, moderate: 0, low: 0, info: 0 },
      findings: [
        {
          name: 'lodash',
          severity: 'high',
          title: 'Prototype Pollution',
          via: ['lodash'],
          fixAvailable: true,
        },
      ],
      reason: 'Workspace not found: @acme/missing',
    });

    const handler = getToolHandler('projscan_audit');
    expect(handler).toBeDefined();

    const result = (await handler?.({ package: '@acme/missing' }, '/tmp/repo')) as {
      available: boolean;
      reason?: string;
      total: number;
      findings: Array<{ name: string }>;
    };

    expect(mockRunAudit).toHaveBeenCalledWith('/tmp/repo', { packageFilter: '@acme/missing' });
    expect(result.available).toBe(true);
    expect(result.reason).toBe('Workspace not found: @acme/missing');
    expect(result.total).toBe(1);
    expect(result.findings[0]?.name).toBe('lodash');
  });

  it('omits reason when report.reason is absent', async () => {
    mockRunAudit.mockResolvedValue({
      available: true,
      summary: { critical: 0, high: 0, moderate: 0, low: 0, info: 0 },
      findings: [],
    });

    const handler = getToolHandler('projscan_audit');
    const result = (await handler?.({}, '/tmp/repo')) as Record<string, unknown>;

    expect('reason' in result).toBe(false);
  });
});
