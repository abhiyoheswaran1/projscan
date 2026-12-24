import path from 'node:path';

export function parseDepName(issueId: string, manifestPath?: string): string {
  // unused-dependency-foo or unused-dependency-packages/a-foo
  const tail = issueId.replace(/^unused-dependency-/, '');
  if (!tail) return '<unknown>';
  if (manifestPath) {
    const normalized = manifestPath.replace(/\\/g, '/');
    if (normalized !== 'package.json') {
      const workspaceDir = path.posix.dirname(normalized);
      const prefix = `${workspaceDir}-`;
      if (workspaceDir !== '.' && tail.startsWith(prefix)) {
        return tail.slice(prefix.length) || '<unknown>';
      }
    }
  }
  return tail;
}
