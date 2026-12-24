import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ACTION_PATH = path.resolve(process.cwd(), 'gate/action.yml');
const README_PATH = path.resolve(process.cwd(), 'gate/README.md');

describe('Baseframe Verify merge-gate Action (gate/action.yml)', () => {
  it('defines a composite GitHub Action running veris verify --github and agentflight guard --once', async () => {
    const content = await fs.readFile(ACTION_PATH, 'utf8');

    expect(content).toContain("using: composite");
    expect(content).toContain('veriskit@');
    expect(content).toContain('--github');
    expect(content).toContain('agentflight@');
    expect(content).toContain('"guard" "--once"');
    expect(content).toContain('actions/upload-artifact@v4');
    expect(content).toContain('include-hidden-files: true');
    expect(content).toContain('if [ "$INPUT_PUBLISH_GITHUB" = "true" ] && [ -n "${GITHUB_TOKEN:-}" ]; then');
    expect(content).toContain('*-review-passport.json');
    expect(content).toContain('*-review-passport.md');
    expect(content).toContain('GATE_STATUS="blocked"');
    expect(content).toContain('No Review Passport found');
    expect(content).toContain('exit 1');
  });

  it('documents blocked and passing PR examples with visual assets in gate/README.md', async () => {
    const readme = await fs.readFile(README_PATH, 'utf8');

    expect(readme).toContain('abhiyoheswaran1/projscan/gate@main');
    expect(readme).toContain('abhiyoheswaran1/baseframe-verify-demo');
    expect(readme).toContain('baseframe-verify-demo/pull/1');
    expect(readme).toContain('baseframe-verify-demo/pull/2');
    expect(readme).toContain('veris verify --github');
    expect(readme).toContain('agentflight guard --once');
    expect(readme).toContain('assets/pr-blocked.svg');
    expect(readme).toContain('assets/pr-passing.svg');

    const blockedSvg = await fs.readFile(
      path.resolve(process.cwd(), 'gate/assets/pr-blocked.svg'),
      'utf8',
    );
    const passingSvg = await fs.readFile(
      path.resolve(process.cwd(), 'gate/assets/pr-passing.svg'),
      'utf8',
    );
    expect(blockedSvg).toContain('<svg');
    expect(passingSvg).toContain('<svg');
  });
});
