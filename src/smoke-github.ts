import fs from "node:fs/promises";
import path from "node:path";
import { run } from "./command.js";
import { createPullRequest, prepareFeatureWorkflow, pushFeatureBranch, repoStatus } from "./git.js";

async function main() {
  const repoPath = process.env.GITHUB_MCP_SMOKE_REPO_PATH;
  if (!repoPath) {
    throw new Error("Set GITHUB_MCP_SMOKE_REPO_PATH to a local GitHub-backed test repo path.");
  }

  const branchName = `test/github-mcp-smoke-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const smokeFile = path.join(repoPath, ".github-mcp-smoke.txt");
  const body = [
    "## Summary",
    "- Smoke test PR created by github-mcp",
    "- Verifies pull main, branch creation, push, and PR creation",
    "",
    "## Test",
    "- npm run smoke:github",
  ].join("\n");

  const before = await repoStatus(repoPath);
  const prepared = await prepareFeatureWorkflow({ repoPath, branchName });
  await fs.writeFile(smokeFile, `GitHub MCP smoke test ${new Date().toISOString()}\n`);
  await run("git", ["add", ".github-mcp-smoke.txt"], repoPath);
  await run("git", ["commit", "-m", "Add GitHub MCP smoke test file"], repoPath);
  const push = await pushFeatureBranch(repoPath, branchName);
  const pr = await createPullRequest({
    repoPath,
    title: "Test GitHub MCP workflow",
    body,
    headBranch: branchName,
  });

  console.log(JSON.stringify({ ok: true, before, prepared, push, pr }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
