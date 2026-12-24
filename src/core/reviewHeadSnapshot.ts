import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildCodeGraph, type CodeGraph } from './codeGraph.js';
import { analyzeHotspots } from './hotspotAnalyzer.js';
import { collectIssues } from './issueEngine.js';
import { gitFailureSummary, runReviewGit } from './reviewGit.js';
import { readManifests, type ManifestSnapshot } from './reviewManifests.js';
import { scanRepository } from './repositoryScanner.js';
import type { HotspotReport } from '../types.js';

export interface ReviewHeadSnapshot {
  graph: CodeGraph;
  hotspots: HotspotReport;
  packageManifests: Map<string, ManifestSnapshot>;
}

export type ReviewHeadSnapshotResult =
  | ({ available: true } & ReviewHeadSnapshot)
  | { available: false; reason: string };

export async function buildReviewHeadSnapshot(rootPath: string): Promise<ReviewHeadSnapshot> {
  const scan = await scanRepository(rootPath);
  const graph = await buildCodeGraph(rootPath, scan.files);
  const issues = await collectIssues(rootPath, scan.files);
  const hotspots = await analyzeHotspots(rootPath, scan.files, issues, {
    limit: 200,
    graph,
  });
  const packageManifests = await readManifests(rootPath);

  return { graph, hotspots, packageManifests };
}

export async function buildReviewHeadSnapshotForRef(
  rootPath: string,
  headRef: string,
  headSha: string,
  useHeadWorktree: boolean,
): Promise<ReviewHeadSnapshotResult> {
  if (!useHeadWorktree) {
    return { available: true, ...(await buildReviewHeadSnapshot(rootPath)) };
  }
  return buildDetachedHeadSnapshot(rootPath, headRef, headSha);
}

async function buildDetachedHeadSnapshot(
  rootPath: string,
  headRef: string,
  headSha: string,
): Promise<ReviewHeadSnapshotResult> {
  const worktreeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-review-head-'));
  try {
    const addWorktree = await runReviewGit(rootPath, [
      'worktree',
      'add',
      '--detach',
      '--',
      worktreeDir,
      headSha,
    ]);
    if (addWorktree.code !== 0) {
      return {
        available: false,
        reason: `Could not check out head ref "${headRef}" for review: ${gitFailureSummary(addWorktree)}`,
      };
    }
    return { available: true, ...(await buildReviewHeadSnapshot(worktreeDir)) };
  } finally {
    await runReviewGit(rootPath, ['worktree', 'remove', '--force', worktreeDir]).catch(() => {});
    await fs.rm(worktreeDir, { recursive: true, force: true }).catch(() => {});
  }
}
