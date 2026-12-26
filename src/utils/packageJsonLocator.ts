import fs from 'node:fs/promises';
import path from 'node:path';

export interface PackageJsonLocations {
  filePath: string;
  lineOfDependency: Map<string, number>;
}

/**
 * Parse package.json and find the line number of each dependency name
 * (within dependencies, devDependencies, peerDependencies, optionalDependencies).
 * Line numbers are 1-based. Uses regex against the raw text - robust enough
 * for typical formatted package.json files.
 */
export async function findDependencyLines(rootPath: string): Promise<PackageJsonLocations | null> {
  const filePath = path.join(rootPath, 'package.json');
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf-8');
  } catch {
    return null;
  }

  const lines = raw.split('\n');
  const lineOfDependency = new Map<string, number>();

  const sections = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
  let currentSection: string | null = null;
  let braceDepthInSection = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (!currentSection) {
      for (const section of sections) {
        const match = new RegExp(`["']${section}["']\\s*:\\s*\\{`).exec(line);
        if (match) {
          currentSection = section;
          const rest = line.slice(match.index + match[0].length);
          braceDepthInSection = scanSectionLine(rest, 1, i + 1, lineOfDependency);
          if (braceDepthInSection <= 0) {
            currentSection = null;
            braceDepthInSection = 0;
          }
          break;
        }
      }
      continue;
    }

    braceDepthInSection = scanSectionLine(line, braceDepthInSection, i + 1, lineOfDependency);
    if (braceDepthInSection <= 0) {
      currentSection = null;
      braceDepthInSection = 0;
    }
  }

  return { filePath, lineOfDependency };
}

function scanSectionLine(
  segment: string,
  startDepth: number,
  lineNumber: number,
  lineOfDependency: Map<string, number>,
): number {
  let depth = startDepth;
  let i = 0;
  while (i < segment.length && depth > 0) {
    const ch = segment[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i + 1;
      i++;
      while (i < segment.length) {
        if (segment[i] === '\\') {
          i += 2;
          continue;
        }
        if (segment[i] === quote) break;
        i++;
      }
      const key = segment.slice(start, i);
      i++;
      if (depth === 1) {
        let j = i;
        while (j < segment.length && (segment[j] === ' ' || segment[j] === '\t')) j++;
        if (segment[j] === ':') {
          if (key && !lineOfDependency.has(key)) {
            lineOfDependency.set(key, lineNumber);
          }
          i = j + 1;
        }
      }
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    i++;
  }
  return depth;
}
