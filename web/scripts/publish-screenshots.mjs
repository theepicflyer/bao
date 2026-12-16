#!/usr/bin/env node
/**
 * Put screenshots for a PR on the repo's `pr-visuals` branch and print Markdown to paste into
 * the PR description.
 *
 *   cd web && npm run screenshot:publish -- 42 ../screenshots/before-home-phone-light.png ../screenshots/after-home-phone-light.png
 *
 * Each call adds one commit to `pr-visuals` with the files under `pr-<N>/`, so the app's own
 * branches never carry images. The links name that commit, so they keep working after later
 * publishes. `pr-visuals` has its own history: never merge it or branch from it.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BRANCH = "pr-visuals";
const [pr, ...files] = process.argv.slice(2);
if (!/^\d+$/.test(pr ?? "") || files.length === 0) {
  console.error("Usage: npm run screenshot:publish -- <PR number> <png> [png ...]");
  process.exit(1);
}
for (const file of files) {
  if (!fs.existsSync(file)) {
    console.error(`screenshot:publish: no such file: ${file}`);
    process.exit(1);
  }
}

const git = (args, cwd = process.cwd()) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const top = git(["rev-parse", "--show-toplevel"]);
// owner/repo from the origin URL, whether it is github.com or a proxy in front of it
const remote = git(["remote", "get-url", "origin"], top).replace(/\.git$/, "");
const [owner, repo] = remote.split(/[/:]/).slice(-2);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-visuals-"));
let sha;
try {
  let exists = true;
  try {
    git(["fetch", "--depth", "1", "origin", BRANCH], top);
  } catch {
    exists = false;
  }
  git(["worktree", "add", "--detach", dir, exists ? "FETCH_HEAD" : "HEAD"], top);
  if (!exists) {
    git(["checkout", "--orphan", BRANCH], dir);
    git(["rm", "-rfq", "."], dir);
    fs.writeFileSync(
      path.join(dir, "README.md"),
      "Screenshots shown in PR descriptions, one folder per PR. Not part of the app: never merge this branch.\n",
    );
  }
  const target = path.join(dir, `pr-${pr}`);
  fs.mkdirSync(target, { recursive: true });
  for (const file of files) fs.copyFileSync(file, path.join(target, path.basename(file)));
  git(["add", "-A"], dir);
  git(["commit", "-qm", `Screenshots for PR ${pr}`], dir);
  // Another publish may have landed meanwhile: replay this commit on top and try again.
  for (let attempt = 1; ; attempt++) {
    try {
      git(["push", "-q", "origin", `HEAD:refs/heads/${BRANCH}`], dir);
      break;
    } catch (err) {
      if (!exists || attempt === 3) throw err;
      const ours = git(["rev-parse", "HEAD"], dir);
      git(["fetch", "--depth", "1", "origin", BRANCH], dir);
      git(["reset", "-q", "--hard", "FETCH_HEAD"], dir);
      git(["cherry-pick", ours], dir);
    }
  }
  sha = git(["rev-parse", "HEAD"], dir);
} finally {
  git(["worktree", "remove", "--force", dir], top);
}

for (const file of files) {
  const name = path.basename(file);
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${sha}/pr-${pr}/${encodeURIComponent(name)}`;
  console.log(`<img src="${url}" width="300" alt="${name.replace(/\.png$/, "")}">`);
}
