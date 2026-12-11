import { expect, test } from "bun:test";
import * as path from "node:path";

const CLI = path.resolve(import.meta.dir, "../../Cli.ts");

test("help asked of troop update, however asked, prints its subcommands", () => {
  for (const args of [["update", "help"], ["update", "--help"], ["update", "-h"], ["help", "update"], ["update", "apply", "--help"]]) {
    const p = Bun.spawnSync(["bun", CLI, ...args]);
    const out = p.stdout.toString();
    for (const use of ["troop update check", "troop update apply [sdk[=VERSION]] [--dry-run]", "troop update apply current", "troop update apply --resume", "troop update rollback", "troop update gate"]) {
      expect(out).toContain(use);
    }
    expect(p.exitCode).toBe(0);
  }
});
