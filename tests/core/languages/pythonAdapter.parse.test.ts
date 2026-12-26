import { describe, it, expect } from 'vitest';
import { pythonAdapter } from '../../../src/core/languages/pythonAdapter.js';
import { goAdapter } from '../../../src/core/languages/goAdapter.js';
import { rustAdapter } from '../../../src/core/languages/rustAdapter.js';
import { cppAdapter } from '../../../src/core/languages/cppAdapter.js';
import { javaAdapter } from '../../../src/core/languages/javaAdapter.js';

describe('pythonAdapter.parse — skeleton bring-up', () => {
  it('loads the grammar and parses a trivial module', async () => {
    const result = await pythonAdapter.parse('x.py', 'x = 1\n');
    expect(result.ok).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(result.lineCount).toBe(2);
  });

  it('parses a non-trivial module with classes and functions', async () => {
    const src = [
      'import os',
      'from pathlib import Path',
      '',
      'class Greeter:',
      '    def __init__(self, prefix):',
      '        self.prefix = prefix',
      '',
      'def greet(name):',
      '    return name',
      '',
    ].join('\n');
    const result = await pythonAdapter.parse('pkg/core.py', src);
    expect(result.ok).toBe(true);
    expect(result.lineCount).toBe(src.split('\n').length);
  });

  it('handles parse errors without throwing (tree-sitter error recovery)', async () => {
    const result = await pythonAdapter.parse('broken.py', 'def broken(:\n    pass\n');
    expect(result.ok).toBe(true);
    expect(result.lineCount).toBe(3);
  });

  it('handles empty source', async () => {
    const result = await pythonAdapter.parse('empty.py', '');
    expect(result.ok).toBe(true);
    expect(result.lineCount).toBe(0);
  });

  it('rejects files exceeding maxFileSize without parsing', async () => {
    const oversized = 'x = 1\n'.repeat(Math.ceil((1024 * 1024 + 10) / 6));
    const result = await pythonAdapter.parse('huge.py', oversized);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/exceeds maxFileSize/);
  });

  it('handles 3,000+ levels of nesting without stack overflow', async () => {
    const depth = 3000;
    const nestedParens = '('.repeat(depth) + '1' + ')'.repeat(depth);

    const py = await pythonAdapter.parse('deep.py', `x = ${nestedParens}\n`);
    expect(py.ok).toBe(true);

    const go = await goAdapter.parse('deep.go', `package main\nvar x = ${nestedParens}\n`);
    expect(go.ok).toBe(true);

    const rs = await rustAdapter.parse('deep.rs', `fn f() -> i32 { ${nestedParens} }\n`);
    expect(rs.ok).toBe(true);

    const cpp = await cppAdapter.parse('deep.cpp', `int x = ${nestedParens};\n`);
    expect(cpp.ok).toBe(true);

    const java = await javaAdapter.parse('Deep.java', `class Deep { int x = ${nestedParens}; }\n`);
    expect(java.ok).toBe(true);
  });

  it('parses repeated snippets cleanly in a loop', async () => {
    const src = [
      'import os',
      'class Service:',
      '    def run(self, x):',
      '        if x:',
      '            return os.path.join("a", str(x))',
      '        return ""',
      '',
    ].join('\n');
    for (let i = 0; i < 500; i++) {
      const result = await pythonAdapter.parse(`svc_${i}.py`, src);
      expect(result.ok).toBe(true);
    }
  });
});
