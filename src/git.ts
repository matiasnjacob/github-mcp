import fs from "node:fs/promises";
import path from "node:path";
import { run } from "./command.js";

const protectedBranches = new Set(["main", "master"]);

export type RepoStatus = {
  repoPath: string;
  repoRoot: string;
  branch: string;
  head: string;
  isDirty: boolean;
  status: string;
  remotes: string;
  upstream: string | null;
  allowedRoots: string[];
};

export type PullResult = {
  repoRoot: string;
  branch: string;
  remote: string;
  head: string;
  fetch: string;
  pull: string;
};

export type BranchResult = {
  repoRoot: string;
  branch: string;
  baseBranch: string;
  head: string;
};

export type PushResult = {
  repoRoot: string;
  branch: string;
  remote: string;
  head: string;
  output: string;
};

export type PullRequestResult = {
  repoRoot: string;
  baseBranch: string;
  headBranch: string;
  url: string;
};

export type PreparedWorkflow = {
  statusBefore: RepoStatus;
  pull: PullResult;
  branch: BranchResult;
};

export function defaultBaseBranch(): string {
  return process.env.GITHUB_MCP_DEFAULT_BASE_BRANCH || "main";
}

export function defaultRemote(): string {
  return process.env.GITHUB_MCP_DEFAULT_REMOTE || "origin";
}

function requireCleanWorktree(): boolean {
  return (process.env.GITHUB_MCP_REQUIRE_CLEAN_WORKTREE || "true").toLowerCase() !== "false";
}

function configuredAllowedRoots(): string[] {
  const raw = process.env.GITHUB_MCP_ALLOWED_ROOTS || "/Users/matiasbinagora/Projects";
  return raw
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

async function existingAllowedRoots(): Promise<string[]> {
  const roots = configuredAllowedRoots();
  const resolved: string[] = [];

  for (const root of roots) {
    try {
      resolved.push(await fs.realpath(root));
    } catch {
      // Missing configured roots are ignored so one bad entry does not break valid roots.
    }
  }

  if (resolved.length === 0) {
    throw new Error(`No configured allowed roots exist. Set GITHUB_MCP_ALLOWED_ROOTS to an existing directory.`);
  }

  return resolved;
}

function isInsideRoot(candidate: string, root: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function resolveRepo(repoPath: string): Promise<{ requestedPath: string; repoRoot: string; allowedRoots: string[] }> {
  const requestedPath = await fs.realpath(path.resolve(repoPath));
  const allowedRoots = await existingAllowedRoots();

  if (!allowedRoots.some((root) => isInsideRoot(requestedPath, root))) {
    throw new Error(`Refusing to access ${requestedPath}. It is outside allowed roots: ${allowedRoots.join(", ")}`);
  }

  const rootResult = await run("git", ["rev-parse", "--show-toplevel"], requestedPath);
  const repoRoot = await fs.realpath(rootResult.stdout);

  if (!allowedRoots.some((root) => isInsideRoot(repoRoot, root))) {
    throw new Error(`Refusing to access repo ${repoRoot}. It is outside allowed roots: ${allowedRoots.join(", ")}`);
  }

  return { requestedPath, repoRoot, allowedRoots };
}

async function currentBranch(repoRoot: string): Promise<string> {
  return (await run("git", ["branch", "--show-current"], repoRoot)).stdout;
}

async function headSha(repoRoot: string): Promise<string> {
  return (await run("git", ["rev-parse", "HEAD"], repoRoot)).stdout;
}

async function porcelain(repoRoot: string): Promise<string> {
  return (await run("git", ["status", "--porcelain=v1"], repoRoot)).stdout;
}

async function assertClean(repoRoot: string): Promise<void> {
  if (!requireCleanWorktree()) {
    return;
  }

  const status = await porcelain(repoRoot);
  if (status) {
    throw new Error(`Refusing to continue with a dirty worktree. Commit, stash, or discard changes first.\n${status}`);
  }
}

function assertNotProtectedBranch(branch: string): void {
  if (protectedBranches.has(branch)) {
    throw new Error(`Refusing to operate on protected branch ${branch}. Use a feature branch.`);
  }
}

async function assertValidBranch(repoRoot: string, branch: string): Promise<void> {
  await run("git", ["check-ref-format", "--branch", branch], repoRoot);
  assertNotProtectedBranch(branch);
}

async function assertLocalBranchMissing(repoRoot: string, branch: string): Promise<void> {
  try {
    await run("git", ["show-ref", "--verify", `refs/heads/${branch}`], repoRoot);
    throw new Error(`Local branch ${branch} already exists.`);
  } catch (error) {
    if (error instanceof Error && error.message.includes("Local branch")) {
      throw error;
    }
  }
}

async function assertRemoteBranchMissing(repoRoot: string, remote: string, branch: string): Promise<void> {
  const result = await run("git", ["ls-remote", "--heads", remote, branch], repoRoot);
  if (result.stdout) {
    throw new Error(`Remote branch ${branch} already exists on ${remote}.`);
  }
}

export async function repoStatus(repoPath: string): Promise<RepoStatus> {
  const repo = await resolveRepo(repoPath);
  const statusBranch = await run("git", ["status", "--porcelain=v1", "--branch"], repo.repoRoot);
  const branch = await currentBranch(repo.repoRoot);
  const head = await headSha(repo.repoRoot);
  const remotes = await run("git", ["remote", "-v"], repo.repoRoot);
  const upstream = await run("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], repo.repoRoot).catch(() => null);
  const cleanStatus = await porcelain(repo.repoRoot);

  return {
    repoPath: repo.requestedPath,
    repoRoot: repo.repoRoot,
    branch,
    head,
    isDirty: Boolean(cleanStatus),
    status: statusBranch.stdout,
    remotes: remotes.stdout,
    upstream: upstream?.stdout || null,
    allowedRoots: repo.allowedRoots,
  };
}

export async function pullMain(repoPath: string, baseBranch = defaultBaseBranch(), remote = defaultRemote()): Promise<PullResult> {
  const repo = await resolveRepo(repoPath);
  await assertClean(repo.repoRoot);

  const fetch = await run("git", ["fetch", remote, baseBranch], repo.repoRoot);
  await run("git", ["switch", baseBranch], repo.repoRoot);
  const pull = await run("git", ["pull", "--ff-only", remote, baseBranch], repo.repoRoot);

  return {
    repoRoot: repo.repoRoot,
    branch: baseBranch,
    remote,
    head: await headSha(repo.repoRoot),
    fetch: fetch.stdout || fetch.stderr,
    pull: pull.stdout || pull.stderr,
  };
}

export async function createFeatureBranch(
  repoPath: string,
  branchName: string,
  baseBranch = defaultBaseBranch(),
  remote = defaultRemote(),
): Promise<BranchResult> {
  const repo = await resolveRepo(repoPath);
  await assertClean(repo.repoRoot);
  await assertValidBranch(repo.repoRoot, branchName);
  await assertLocalBranchMissing(repo.repoRoot, branchName);
  await assertRemoteBranchMissing(repo.repoRoot, remote, branchName);

  await run("git", ["switch", baseBranch], repo.repoRoot);
  await run("git", ["switch", "-c", branchName], repo.repoRoot);

  return {
    repoRoot: repo.repoRoot,
    branch: branchName,
    baseBranch,
    head: await headSha(repo.repoRoot),
  };
}

export async function pushFeatureBranch(repoPath: string, branchName?: string, remote = defaultRemote()): Promise<PushResult> {
  const repo = await resolveRepo(repoPath);
  const branch = branchName || (await currentBranch(repo.repoRoot));
  await assertValidBranch(repo.repoRoot, branch);

  const output = await run("git", ["push", "-u", remote, branch], repo.repoRoot);

  return {
    repoRoot: repo.repoRoot,
    branch,
    remote,
    head: await headSha(repo.repoRoot),
    output: output.stdout || output.stderr,
  };
}

export async function createPullRequest(input: {
  repoPath: string;
  title: string;
  body: string;
  baseBranch?: string;
  headBranch?: string;
}): Promise<PullRequestResult> {
  const repo = await resolveRepo(input.repoPath);
  await assertClean(repo.repoRoot);

  const baseBranch = input.baseBranch || defaultBaseBranch();
  const headBranch = input.headBranch || (await currentBranch(repo.repoRoot));
  await assertValidBranch(repo.repoRoot, headBranch);

  const args = ["pr", "create", "--base", baseBranch, "--head", headBranch, "--title", input.title, "--body", input.body];
  const result = await run("gh", args, repo.repoRoot);

  return {
    repoRoot: repo.repoRoot,
    baseBranch,
    headBranch,
    url: result.stdout,
  };
}

export async function prepareFeatureWorkflow(input: {
  repoPath: string;
  branchName: string;
  baseBranch?: string;
  remote?: string;
}): Promise<PreparedWorkflow> {
  const baseBranch = input.baseBranch || defaultBaseBranch();
  const remote = input.remote || defaultRemote();
  const statusBefore = await repoStatus(input.repoPath);
  const pull = await pullMain(input.repoPath, baseBranch, remote);
  const branch = await createFeatureBranch(input.repoPath, input.branchName, baseBranch, remote);

  return { statusBefore, pull, branch };
}
