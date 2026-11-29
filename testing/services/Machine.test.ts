import { DIR } from "../home.ts";
import { expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { Machine } from "../../Machine.ts";
import { git } from "../rig.ts";

function folder(...steps: string[]): string {
  const dir = path.join(DIR, ...steps);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function repo(...steps: string[]): string {
  const dir = folder(...steps);
  git(dir, "init", "-q");
  return dir;
}

test("of the folders given, those that are a git repository, its .git, or hold one a few folders down are told, and a link named with a / after it as what it points to; not one inside a repository, even holding a build's clone, a worktree, a link, nor one only under installed packages or a hidden folder", () => {
  const app = repo("dev", "group", "app");
  folder("dev", "group", "app", "node_modules", "x");
  folder("dev", "group", "app", "src");
  repo("dev", "group", "app", "node_modules", "dep");
  repo("dev", "group", "app", "build", "_deps", "x-src");
  repo("dev", "group", "app", ".venv", "src", "pkg");
  repo("dev", "cached", ".cache", "clone");
  repo("dev", "deps", "node_modules", "clone");
  fs.writeFileSync(path.join(folder("dev", "wt"), ".git"), "gitdir: " + app + "/.git/worktrees/wt\n");
  repo("dev", "deep", "a", "b", "c", "d");
  fs.symlinkSync(app, path.join(DIR, "dev", "link"));
  folder("stray", ".git");
  repo("stray", "group", "app");

  const given = ["dev/group/app", "dev/group", "dev", "dev/group/app/.git", "dev/group/app/node_modules", "dev/group/app/src", "dev/group/app/build", "dev/group/app/.venv", "dev/cached", "dev/deps", "dev/wt", "dev/deep", "dev/link", "dev/gone", "dev/link/", "stray/group"].map((p) => path.join(DIR, p));
  expect(Machine.repos(given).map((p) => path.relative(DIR, p))).toEqual(["dev/group/app", "dev/group", "dev", "dev/group/app/.git", "dev/link", "stray/group"]);
});

test("a folder named by a pattern is told, as it was given, when what the pattern matches holds a repository", () => {
  repo("globs", "group", "app");
  folder("globs", "empty", "src");
  const given = ["globs/group/*", "globs/empty/*", "globs/*/app", "globs/{empty,group}", "globs/none/*"].map((p) => path.join(DIR, p));
  expect(Machine.repos(given).map((p) => path.relative(DIR, p))).toEqual(["globs/group/*", "globs/*/app", "globs/{empty,group}"]);
});
