import { describe, expect, it, vi } from 'vitest';
import { buildProgressEmitter, createToolContext } from '../../src/mcp/serverContext.js';

describe('MCP server tool context', () => {
  it('registers watches with crypto-grade UUID ids', () => {
    const toolWatches = new Map<string, () => void>();
    const cancel = vi.fn();
    const context = createToolContext(undefined, toolWatches);

    const watchId = context.registerWatch?.(cancel);

    expect(watchId).toMatch(
      /^watch-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(toolWatches.get(watchId!)).toBe(cancel);
    expect(context.unregisterWatch?.(watchId!)).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(toolWatches.has(watchId!)).toBe(false);
  });

  it('restricts buildProgressEmitter to string or finite number progress tokens', () => {
    const notify = vi.fn();

    for (const invalidToken of [
      undefined,
      null,
      true,
      false,
      {},
      ['tok'],
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(buildProgressEmitter(notify, invalidToken)).toBeUndefined();
    }

    const stringEmitter = buildProgressEmitter(notify, 'req-1');
    const numberEmitter = buildProgressEmitter(notify, 0);
    expect(stringEmitter).toBeDefined();
    expect(numberEmitter).toBeDefined();

    stringEmitter?.(1, 2, 'halfway');
    numberEmitter?.(2);

    expect(notify).toHaveBeenCalledTimes(2);
    expect(JSON.parse(notify.mock.calls[0][0] as string).params).toEqual({
      progressToken: 'req-1',
      progress: 1,
      total: 2,
      message: 'halfway',
    });
    expect(JSON.parse(notify.mock.calls[1][0] as string).params).toEqual({
      progressToken: 0,
      progress: 2,
    });
  });
});
