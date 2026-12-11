import { DIR } from "../home.ts";
import { expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { ClaudeSub } from "../../ClaudeSub.ts";

// the owner's own Claude Code folder, in the test's home (home.ts)
const OWN = path.join(DIR, ".claude");

test("the personal account runs Claude Code on its own default folder, with no config folder of Montroop's", () => {
  expect(ClaudeSub.home(OWN)).toEqual({});
});

test("another account runs on its own folder, on the owner's settings, instructions, rules and skills, but its own instructions win", () => {
  fs.mkdirSync(path.join(OWN, "skills", "a-skill"), { recursive: true });
  fs.mkdirSync(path.join(OWN, "rules"), { recursive: true });
  fs.writeFileSync(path.join(OWN, "rules", "models.md"), "Owner's always-on rule.");
  fs.writeFileSync(path.join(OWN, "settings.json"), "{\"autoCompactWindow\":350000}");
  fs.writeFileSync(path.join(OWN, "CLAUDE.md"), "Owner's rule.");
  const work = path.join(DIR, "claude-work");
  fs.mkdirSync(work);
  fs.writeFileSync(path.join(work, "CLAUDE.md"), "Its own rule.");

  expect(ClaudeSub.home(work)).toEqual({ CLAUDE_CONFIG_DIR: work });
  expect(fs.readFileSync(path.join(work, "settings.json"), "utf8")).toBe("{\"autoCompactWindow\":350000}");
  expect(fs.readdirSync(path.join(work, "skills"))).toEqual(["a-skill"]);
  expect(fs.readFileSync(path.join(work, "rules", "models.md"), "utf8")).toBe("Owner's always-on rule.");
  expect(fs.readFileSync(path.join(work, "CLAUDE.md"), "utf8")).toBe("Its own rule.");
  expect(fs.existsSync(path.join(work, "hooks"))).toBe(false);
});

test("the owner's settings' word to Claude Code to send nothing beyond its model calls holds for a mon's on any account, and nothing else in their env steers it", () => {
  fs.writeFileSync(path.join(OWN, "settings.json"), JSON.stringify({ env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_TELEMETRY: 7, DO_NOT_TRACK: true, ANTHROPIC_MODEL: "claude-opus-4" } }));

  const env = ClaudeSub.env(path.join(DIR, "claude-quiet"));
  expect([env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, env.DISABLE_TELEMETRY, env.DO_NOT_TRACK, env.ANTHROPIC_MODEL]).toEqual(["1", "7", "true", undefined]);
});
