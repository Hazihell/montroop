import "../home.ts";
import { expect, test } from "bun:test";
import { Brief } from "../../Brief.ts";
import { Chat } from "../../Server.ts";
import { Team } from "../../Team.ts";

Team.open();

const mon = { id: Team.first().id } as Parameters<typeof Chat.system>[0];

// the file's tests share one database: each starts from no instructions
function fresh(): void {
  Team.rules_set("", null);
}

test("the instructions for all mons are kept trimmed, each change keeping the ones before with who made it, none kept for no instructions", () => {
  fresh();
  const before = Team.rules_versions().length;
  expect(Team.rules_set("  Be brief.\n", null)).toBeNull();
  expect(Team.rules()).toBe("Be brief.");
  expect(Team.rules_versions().length).toBe(before);
  expect(Team.rules_set("Be brief.\nAnswer in Portuguese.", "Nova")).toBeNull();
  expect(Team.rules_set("Be brief.\nAnswer in Portuguese.", "Nova")).toBeNull();
  expect(Team.rules_set("", null)).toBeNull();
  expect(Team.rules()).toBe("");
  expect(Team.rules_versions().slice(0, 2).map((v) => [v.who, v.prompt])).toEqual([[null, "Be brief.\nAnswer in Portuguese."], ["Nova", "Be brief."]]);
});

test("the history keeps the newest 50 versions", () => {
  fresh();
  for (let n = 1; n <= 52; n++) {
    Team.rules_set("Version " + n + ".", null);
  }
  const kept = Team.rules_versions();
  expect(kept.length).toBe(50);
  expect([kept[0].prompt, kept.at(-1)?.prompt]).toEqual(["Version 51.", "Version 2."]);
});

test("instructions past 64 KB are refused and save nothing", () => {
  fresh();
  Team.rules_set("Be brief.", null);
  expect(Team.rules_set("x".repeat(64 * 1024 + 1), null)).toBe("The instructions for all mons hold at most 64 KB.");
  expect(Team.rules()).toBe("Be brief.");
  expect(Team.rules_set(" " + "x".repeat(64 * 1024) + " ", null)).toBeNull();
});

test("the instructions end each mon's system prompt, under their heading, as written, and are not in its own part", () => {
  fresh();
  const plain = Chat.system(mon);
  Team.rules_set("Say {name} and {rules} as they are.", null);
  const ruled = Chat.system(mon);
  expect(ruled.system).toBe(plain.system + "\n\n# Instructions for all mons\n\nThe user's instructions for every agent of the team:\n\nSay {name} and {rules} as they are.");
  expect(ruled.own).toBe(plain.own);
});

test("without instructions the system prompt has nothing added", () => {
  fresh();
  const plain = Chat.system(mon).system;
  expect(plain).not.toContain("Instructions for all mons");
  Team.rules_set("Be brief.", null);
  Team.rules_set("", null);
  expect(Chat.system(mon).system).toBe(plain);
});

test("a subagent's brief has no instructions for all mons", () => {
  fresh();
  Team.rules_set("Rule x7q.", null);
  const agent = { id: mon.id, name: "Mon" };
  for (const parts of [new Set<never>(), new Set(["view", "pins"] as const)]) {
    expect(JSON.stringify(Brief.subagent(agent, null, [{ text: "A view.", mark: false }], true, "here", null, parts, new Set()))).not.toContain("x7q");
  }
});
