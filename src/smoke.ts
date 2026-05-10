import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { run } from "./command.js";
import { createFeatureBranch, pullMain, pushFeatureBranch, repoStatus } from "./git.js";

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "github-mcp-smoke-"));
  const remotePath = path.join(tempRoot, "remote.git");
  const repoPath = path.join(tempRoot, "worktree");

  process.env.GITHUB_MCP_ALLOWED_ROOTS = tempRoot;
  process.env.GITHUB_MCP_DEFAULT_BASE_BRANCH = "main";
  process.env.GITHUB_MCP_DEFAULT_REMOTE = "origin";
  process.env.GITHUB_MCP_REQUIRE_CLEAN_WORKTREE = "true";

  await run("git", ["init", "--bare", remotePath], tempRoot);
  await run("git", ["clone", remotePath, repoPath], tempRoot);
  await run("git", ["config", "user.email", "github-mcp-smoke@example.local"], repoPath);
  await run("git", ["config", "user.name", "GitHub MCP Smoke"], repoPath);
  await run("git", ["switch", "-c", "main"], repoPath);
  await fs.writeFile(path.join(repoPath, "README.md"), "# GitHub MCP smoke\n");
  await run("git", ["add", "README.md"], repoPath);
  await run("git", ["commit", "-m", "Initialize smoke repository"], repoPath);
  await run("git", ["push", "-u", "origin", "main"], repoPath);

  const before = await repoStatus(repoPath);
  const pull = await pullMain(repoPath);
  const branch = await createFeatureBranch(repoPath, "test/github-mcp-smoke");
  await fs.writeFile(path.join(repoPath, "smoke.txt"), `Smoke test ${new Date().toISOString()}\n`);
  await run("git", ["add", "smoke.txt"], repoPath);
  await run("git", ["commit", "-m", "Add smoke test file"], repoPath);
  const push = await pushFeatureBranch(repoPath);
  const remoteBranch = await run("git", ["ls-remote", "--heads", "origin", "test/github-mcp-smoke"], repoPath);

  console.log(
    JSON.stringify(
      {
        ok: true,
        tempRoot,
        before,
        pull,
        branch,
        push,
        remoteBranch: remoteBranch.stdout,
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
