import { describe, it, expect, vi, beforeEach } from 'vitest';
import { check } from '../../src/analyzers/securityCheck.js';
import type { FileEntry } from '../../src/types.js';
import fs from 'node:fs/promises';

vi.mock('node:fs/promises');

function makeFile(relativePath: string, sizeBytes = 100): FileEntry {
  const ext = relativePath.includes('.')
    ? relativePath.substring(relativePath.lastIndexOf('.'))
    : '';
  const dir = relativePath.includes('/')
    ? relativePath.substring(0, relativePath.lastIndexOf('/'))
    : '.';
  return {
    relativePath,
    absolutePath: `/proj/${relativePath}`,
    extension: ext,
    sizeBytes,
    directory: dir,
  };
}

const FAKE_AWS_ACCESS_KEY = `AKIA${'IOSFODNN7EXAMPLE'}`;
const FAKE_GITHUB_TOKEN = `ghp_${'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij'}`;
const FAKE_PASSWORD_ASSIGNMENT = `password = "${'super-secret-password123'}"`;

describe('securityCheck', () => {
  beforeEach(() => vi.restoreAllMocks());

  describe('env file detection', () => {
    it('should flag .env file', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        return '';
      });
      const files = [makeFile('.env'), makeFile('src/index.ts')];
      const issues = await check('/proj', files);
      const envIssue = issues.find((i) => i.id === 'env-file-committed');
      expect(envIssue).toBeDefined();
      expect(envIssue!.severity).toBe('warning');
    });

    it('should flag .env.local but not .env.example', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        return '';
      });
      const files = [makeFile('.env.local'), makeFile('.env.example'), makeFile('src/index.ts')];
      const issues = await check('/proj', files);
      const envIssues = issues.filter((i) => i.id === 'env-file-committed');
      expect(envIssues).toHaveLength(1);
      expect(envIssues[0].title).toContain('.env.local');
    });

    it('should not flag .env.sample or .env.template', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        return '';
      });
      const files = [makeFile('.env.sample'), makeFile('.env.template')];
      const issues = await check('/proj', files);
      const envIssues = issues.filter((i) => i.id === 'env-file-committed');
      expect(envIssues).toHaveLength(0);
    });
  });

  describe('private key detection', () => {
    it('should flag .pem and .key files', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        return '';
      });
      const files = [makeFile('certs/server.pem'), makeFile('keys/app.key')];
      const issues = await check('/proj', files);
      const keyIssues = issues.filter((i) => i.id === 'private-key-committed');
      expect(keyIssues).toHaveLength(2);
      expect(keyIssues[0].severity).toBe('error');
    });

    it('should flag id_rsa file', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        return '';
      });
      const files = [makeFile('deploy/id_rsa')];
      const issues = await check('/proj', files);
      const keyIssue = issues.find((i) => i.id === 'private-key-committed');
      expect(keyIssue).toBeDefined();
    });
  });

  describe('hardcoded secret detection', () => {
    it('does not read .env file contents by default', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('.env')) return FAKE_AWS_ACCESS_KEY;
        return '';
      });
      const files = [makeFile('.env')];
      const issues = await check('/proj', files);

      expect(issues.find((i) => i.id === 'env-file-committed')).toBeDefined();
      expect(issues.find((i) => i.id === 'hardcoded-secret')).toBeUndefined();
      expect(fs.readFile).not.toHaveBeenCalledWith('/proj/.env', 'utf-8');
    });

    it('reads .env file contents only when explicitly enabled', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('.env')) return FAKE_AWS_ACCESS_KEY;
        return '';
      });
      const files = [makeFile('.env')];
      const issues = await check('/proj', files, { scanEnvValues: true });

      expect(issues.find((i) => i.id === 'env-file-committed')).toBeDefined();
      expect(issues.find((i) => i.id === 'hardcoded-secret')).toBeDefined();
      expect(fs.readFile).toHaveBeenCalledWith('/proj/.env', 'utf-8');
    });

    it('should detect AWS access keys', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('config.ts')) return `const key = "${FAKE_AWS_ACCESS_KEY}";`;
        return '';
      });
      const files = [makeFile('src/config.ts')];
      const issues = await check('/proj', files);
      const secretIssue = issues.find((i) => i.id === 'hardcoded-secret');
      expect(secretIssue).toBeDefined();
      expect(secretIssue!.severity).toBe('error');
      expect(secretIssue!.title).toContain('AWS Access Key');
    });

    it('should detect GitHub tokens', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('auth.ts')) return `const credential = "${FAKE_GITHUB_TOKEN}";`;
        return '';
      });
      const files = [makeFile('src/auth.ts')];
      const issues = await check('/proj', files);
      const secretIssue = issues.find((i) => i.id === 'hardcoded-secret');
      expect(secretIssue).toBeDefined();
      expect(secretIssue!.title).toContain('GitHub Token');
    });

    it('should detect generic password patterns', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('db.ts')) return FAKE_PASSWORD_ASSIGNMENT;
        return '';
      });
      const files = [makeFile('src/db.ts')];
      const issues = await check('/proj', files);
      const secretIssue = issues.find((i) => i.id === 'hardcoded-secret');
      expect(secretIssue).toBeDefined();
    });

    it('does not flag documented public Firebase web apiKey values', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('firebase.ts'))
          return `
            export const firebaseConfig = {
              apiKey: "AIzaSyD_publicFirebaseWebApiKey1234567890",
              authDomain: "example.firebaseapp.com"
            };
          `;
        return '';
      });
      const files = [makeFile('src/firebase.ts')];
      const issues = await check('/proj', files);
      expect(issues.find((i) => i.id === 'hardcoded-secret')).toBeUndefined();
    });

    it('does not flag secret names, comments, or template placeholders as values', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('docs.ts'))
          return `
            const secretNames = ["ANTHROPIC_API_KEY", "STRIPE_WEBHOOK_SECRET"];
            // Example only: sk_test_1234567890abcdefghijklmnopqrstuvwxyz
            // Example only: whsec_1234567890abcdefghijklmnopqrstuvwxyz
            const token = "{{token}}";
          `;
        return '';
      });
      const files = [makeFile('src/docs.ts')];
      const issues = await check('/proj', files);
      expect(issues.find((i) => i.id === 'hardcoded-secret')).toBeUndefined();
    });

    it('still flags high-confidence assigned secret values', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('stripe.ts'))
          return `const stripeSecret = "definitely-not-a-real-test-secret";`;
        return '';
      });
      const files = [makeFile('src/stripe.ts')];
      const issues = await check('/proj', files);
      const secretIssue = issues.find((i) => i.id === 'hardcoded-secret');
      expect(secretIssue).toBeDefined();
      expect(secretIssue?.locations?.[0]).toEqual({ file: 'src/stripe.ts', line: 1 });
    });

    it('should skip files over 512KB', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        return FAKE_AWS_ACCESS_KEY;
      });
      const files = [makeFile('src/big.ts', 600 * 1024)];
      const issues = await check('/proj', files);
      const secretIssue = issues.find((i) => i.id === 'hardcoded-secret');
      expect(secretIssue).toBeUndefined();
    });

    it('reports multiple hardcoded secrets on different lines in the same file', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('multi.ts')) {
          return [
            `const first = "${FAKE_AWS_ACCESS_KEY}";`,
            'const safe = "hello";',
            `const second = "${FAKE_GITHUB_TOKEN}";`,
          ].join('\n');
        }
        return '';
      });
      const files = [makeFile('src/multi.ts')];
      const issues = await check('/proj', files);
      const secretIssues = issues.filter((i) => i.id === 'hardcoded-secret');
      expect(secretIssues).toHaveLength(2);
      expect(secretIssues[0].locations?.[0]).toEqual({ file: 'src/multi.ts', line: 1 });
      expect(secretIssues[0].title).toContain('AWS Access Key');
      expect(secretIssues[1].locations?.[0]).toEqual({ file: 'src/multi.ts', line: 3 });
      expect(secretIssues[1].title).toContain('GitHub Token');
    });

    it('reports a real secret even when preceded by a benign placeholder on the same line', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('same-line.ts')) {
          return 'const token = "{{token}}"; const password = "real-secret-value";';
        }
        return '';
      });
      const files = [makeFile('src/same-line.ts')];
      const issues = await check('/proj', files);
      const secretIssues = issues.filter((i) => i.id === 'hardcoded-secret');
      expect(secretIssues).toHaveLength(1);
      expect(secretIssues[0].title).toContain('Generic Secret');
      expect(secretIssues[0].locations?.[0]).toEqual({ file: 'src/same-line.ts', line: 1 });
    });

    it('detects OPENSSH and ENCRYPTED private key headers', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('keys.ts')) {
          return [
            'const k1 = "-----BEGIN OPENSSH PRIVATE KEY-----";',
            'const k2 = "-----BEGIN ENCRYPTED PRIVATE KEY-----";',
          ].join('\n');
        }
        return '';
      });
      const files = [makeFile('src/keys.ts')];
      const issues = await check('/proj', files);
      const secretIssues = issues.filter((i) => i.id === 'hardcoded-secret');
      expect(secretIssues).toHaveLength(2);
      expect(secretIssues[0].title).toContain('Private Key');
      expect(secretIssues[0].locations?.[0]).toEqual({ file: 'src/keys.ts', line: 1 });
      expect(secretIssues[1].title).toContain('Private Key');
      expect(secretIssues[1].locations?.[0]).toEqual({ file: 'src/keys.ts', line: 2 });
    });

    it('scans files with uppercase extensions such as .TS', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return '.env\n';
        if (String(p).endsWith('UPPER.TS')) return `const key = "${FAKE_AWS_ACCESS_KEY}";`;
        return '';
      });
      const files = [makeFile('src/UPPER.TS')];
      const issues = await check('/proj', files);
      const secretIssues = issues.filter((i) => i.id === 'hardcoded-secret');
      expect(secretIssues).toHaveLength(1);
      expect(secretIssues[0].locations?.[0]).toEqual({ file: 'src/UPPER.TS', line: 1 });
    });
  });

  describe('gitignore .env check', () => {
    it('should flag when .gitignore is missing .env', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return 'node_modules/\ndist/\n';
        return '';
      });
      const files = [makeFile('src/index.ts')];
      const issues = await check('/proj', files);
      const gitignoreIssue = issues.find((i) => i.id === 'gitignore-missing-env');
      expect(gitignoreIssue).toBeDefined();
    });

    it('should not flag when .gitignore contains .env', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) return 'node_modules/\n.env\n';
        return '';
      });
      const files = [makeFile('src/index.ts')];
      const issues = await check('/proj', files);
      const gitignoreIssue = issues.find((i) => i.id === 'gitignore-missing-env');
      expect(gitignoreIssue).toBeUndefined();
    });

    it('should flag when no .gitignore exists', async () => {
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        if (String(p).endsWith('.gitignore')) throw new Error('ENOENT');
        return '';
      });
      const files = [makeFile('src/index.ts')];
      const issues = await check('/proj', files);
      const gitignoreIssue = issues.find((i) => i.id === 'gitignore-missing-env');
      expect(gitignoreIssue).toBeDefined();
    });
  });

  it('should set category to security for all issues', async () => {
    vi.mocked(fs.readFile).mockImplementation(async (p) => {
      if (String(p).endsWith('.gitignore')) return 'node_modules/\n';
      if (String(p).endsWith('config.ts')) return `const key = "${FAKE_AWS_ACCESS_KEY}";`;
      return '';
    });
    const files = [makeFile('.env'), makeFile('certs/server.pem'), makeFile('src/config.ts')];
    const issues = await check('/proj', files);
    for (const issue of issues) {
      expect(issue.category).toBe('security');
    }
  });
});
