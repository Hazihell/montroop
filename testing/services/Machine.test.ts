import { DIR } from "../home.ts";
import { expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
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
  repo("dev", "cached", ".cache", "clone");
  repo("dev", "deps", "node_modules", "clone");
  fs.writeFileSync(path.join(folder("dev", "wt"), ".git"), "gitdir: " + app + "/.git/worktrees/wt\n");
  repo("dev", "deep", "a", "b", "c", "d");
  fs.symlinkSync(app, path.join(DIR, "dev", "link"));
  repo("others", "group", "clone");
  fs.symlinkSync(path.join(DIR, "others"), path.join(app, "ext"));
  folder("stray", ".git");
  repo("stray", "group", "app");

  const given = ["dev/group/app", "dev/group", "dev", "dev/group/app/.git", "dev/group/app/node_modules", "dev/group/app/src", "dev/group/app/build", "dev/cached", "dev/deps", "dev/wt", "dev/deep", "dev/link", "dev/gone", "dev/link/", "dev/group/app/ext", "dev/group/app/ext/", "dev/group/app/ext/group", "stray/group"];
  expect(Machine.repos(given.map((p) => DIR + "/" + p)).map((p) => p.slice(DIR.length + 1))).toEqual(["dev/group/app", "dev/group", "dev", "dev/group/app/.git", "dev/link/", "dev/group/app/ext/", "dev/group/app/ext/group", "stray/group"]);
});

test("a folder named by a pattern is told, as it was given, when what the pattern matches holds a repository; ** matches one folder, as in a shell, and a hidden name in braces is matched", () => {
  repo("globs", "group", "app");
  folder("globs", "empty", "src");
  repo("starred", "a", "b", "app");
  const given = ["globs/group/*", "globs/empty/*", "globs/*/app", "globs/{empty,group}", "globs/none/*", "starred/**/app", "starred/**/b/app", "globs/group/app/{src,.git}"].map((p) => path.join(DIR, p));
  expect(Machine.repos(given).map((p) => path.relative(DIR, p))).toEqual(["globs/group/*", "globs/*/app", "globs/{empty,group}", "starred/**/b/app", "globs/group/app/{src,.git}"]);
});

test("a repository of the home folder itself doesn't hide the repositories in the folders under it", () => {
  const home = os.homedir();
  expect(home.startsWith(process.env.TROOP_TEST_DIR ?? "\0")).toBe(true);
  fs.mkdirSync(path.join(home, ".git"), { recursive: true });
  fs.writeFileSync(path.join(home, ".git", "HEAD"), "ref: refs/heads/main\n");
  try {
    fs.mkdirSync(path.join(home, "homed", "group", "app"), { recursive: true });
    git(path.join(home, "homed", "group", "app"), "init", "-q");
    expect(Machine.repos([path.join(home, "homed", "group")])).toEqual([path.join(home, "homed", "group")]);
  } finally {
    fs.rmSync(path.join(home, ".git"), { recursive: true });
    fs.rmSync(path.join(home, "homed"), { recursive: true });
  }
});
