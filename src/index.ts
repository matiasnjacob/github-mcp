#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  createFeatureBranch,
  createPullRequest,
  defaultBaseBranch,
  defaultRemote,
  prepareFeatureWorkflow,
  pullMain,
  pushFeatureBranch,
  repoStatus,
} from "./git.js";

const server = new McpServer({
  name: "github-mcp",
  version: "1.0.0",
});

const asText = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

server.registerTool(
  "github_repo_status",
  {
    title: "Get GitHub repo status",
    description: "Inspect a local Git repository status, branch, remotes, upstream, and MCP allowed roots.",
    inputSchema: {
      repoPath: z.string().min(1).describe("Path to a local repository inside the configured allowed roots."),
    },
  },
  async ({ repoPath }) => asText(await repoStatus(repoPath)),
);

server.registerTool(
  "github_pull_main",
  {
    title: "Pull main branch",
    description: "Fetch, switch to the base branch, and fast-forward pull from the configured remote.",
    inputSchema: {
      repoPath: z.string().min(1).describe("Path to a local repository inside the configured allowed roots."),
      baseBranch: z.string().optional().describe("Base branch to update. Defaults to GITHUB_MCP_DEFAULT_BASE_BRANCH or main."),
      remote: z.string().optional().describe("Git remote name. Defaults to GITHUB_MCP_DEFAULT_REMOTE or origin."),
    },
  },
  async ({ repoPath, baseBranch = defaultBaseBranch(), remote = defaultRemote() }) =>
    asText(await pullMain(repoPath, baseBranch, remote)),
);

server.registerTool(
  "github_create_feature_branch",
  {
    title: "Create feature branch",
    description: "Create a new feature branch from the base branch after validating safety constraints.",
    inputSchema: {
      repoPath: z.string().min(1).describe("Path to a local repository inside the configured allowed roots."),
      branchName: z.string().min(1).describe("New feature branch name, such as feature/my-change."),
      baseBranch: z.string().optional().describe("Base branch to branch from. Defaults to main."),
      remote: z.string().optional().describe("Git remote name used to check remote branch collisions. Defaults to origin."),
    },
  },
  async ({ repoPath, branchName, baseBranch = defaultBaseBranch(), remote = defaultRemote() }) =>
    asText(await createFeatureBranch(repoPath, branchName, baseBranch, remote)),
);

server.registerTool(
  "github_push_feature_branch",
  {
    title: "Push feature branch",
    description: "Push a non-protected feature branch and set upstream. Refuses main/master.",
    inputSchema: {
      repoPath: z.string().min(1).describe("Path to a local repository inside the configured allowed roots."),
      branchName: z.string().optional().describe("Branch to push. Defaults to the current branch."),
      remote: z.string().optional().describe("Git remote name. Defaults to origin."),
    },
  },
  async ({ repoPath, branchName, remote = defaultRemote() }) => asText(await pushFeatureBranch(repoPath, branchName, remote)),
);

server.registerTool(
  "github_create_pull_request",
  {
    title: "Create GitHub pull request",
    description: "Create a ready-for-review pull request from a pushed feature branch into the base branch.",
    inputSchema: {
      repoPath: z.string().min(1).describe("Path to a local repository inside the configured allowed roots."),
      title: z.string().min(1).describe("Pull request title."),
      body: z.string().min(1).describe("Pull request body."),
      baseBranch: z.string().optional().describe("Target base branch. Defaults to main."),
      headBranch: z.string().optional().describe("Feature branch. Defaults to current branch."),
    },
  },
  async (input) => asText(await createPullRequest(input)),
);

server.registerTool(
  "github_prepare_feature_workflow",
  {
    title: "Prepare feature workflow",
    description: "Check status, update main, and create a new feature branch. Does not push or create a PR.",
    inputSchema: {
      repoPath: z.string().min(1).describe("Path to a local repository inside the configured allowed roots."),
      branchName: z.string().min(1).describe("New feature branch name, such as feature/my-change."),
      baseBranch: z.string().optional().describe("Base branch to update and branch from. Defaults to main."),
      remote: z.string().optional().describe("Git remote name. Defaults to origin."),
    },
  },
  async (input) => asText(await prepareFeatureWorkflow(input)),
);

async function main() {
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
