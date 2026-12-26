import { describe, it, expect, vi, beforeEach } from 'vitest';
import { editorconfigFix } from '../../src/fixes/editorconfigFix.js';

vi.mock('../../src/utils/atomicWrite.js', () => ({
  atomicWriteFile: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/utils/containedPath.js', () => ({
  resolveNoSymlinkPath: vi.fn(async (root: string, rel: string) => ({
    absPath: `${root}/${rel}`,
    rootReal: root,
    stat: null,
  })),
}));

import { atomicWriteFile } from '../../src/utils/atomicWrite.js';

describe('editorconfigFix', () => {
  beforeEach(() => vi.clearAllMocks());

  it('has correct metadata', () => {
    expect(editorconfigFix.id).toBe('add-editorconfig');
    expect(editorconfigFix.issueId).toBe('missing-editorconfig');
  });

  it('writes .editorconfig file atomically', async () => {
    await editorconfigFix.apply('/proj');

    expect(atomicWriteFile).toHaveBeenCalledWith(
      expect.stringContaining('.editorconfig'),
      expect.stringContaining('root = true'),
    );
  });

  it('includes standard settings', async () => {
    await editorconfigFix.apply('/proj');

    const content = vi.mocked(atomicWriteFile).mock.calls[0][1];
    expect(content).toContain('indent_style = space');
    expect(content).toContain('indent_size = 2');
    expect(content).toContain('end_of_line = lf');
    expect(content).toContain('charset = utf-8');
    expect(content).toContain('insert_final_newline = true');
  });

  it('disables trailing whitespace trimming for markdown', async () => {
    await editorconfigFix.apply('/proj');

    const content = vi.mocked(atomicWriteFile).mock.calls[0][1];
    expect(content).toContain('[*.md]');
    expect(content).toContain('trim_trailing_whitespace = false');
  });

  it('uses tabs for Makefiles', async () => {
    await editorconfigFix.apply('/proj');

    const content = vi.mocked(atomicWriteFile).mock.calls[0][1];
    expect(content).toContain('[Makefile]');
    expect(content).toContain('indent_style = tab');
  });
});
