import { expect, test } from "bun:test";
import { slash_find, view_act, view_new } from "../../View.ts";

// as the server lists them: by name, then by device
const ALL = [
  { name: "deploy-check", description: "Check a deploy.", device: "box" },
  { name: "prerelease", description: "Cut a prerelease.", device: "laptop" },
  { name: "release-notes", description: "Draft release notes.", device: "box" },
  { name: "review-pr", description: "Review on box.", device: "box" },
  { name: "review-pr", description: "Review on laptop.", device: "laptop" },
];

test("a / lists each skill once, the first device's, naming its device only when another has one of that name", () => {
  expect(slash_find(ALL, "/")).toEqual([
    { name: "deploy-check", description: "Check a deploy.", device: "" },
    { name: "prerelease", description: "Cut a prerelease.", device: "" },
    { name: "release-notes", description: "Draft release notes.", device: "" },
    { name: "review-pr", description: "Review on box.", device: "box" },
  ]);
});

test("what's typed after the / filters the names, those it starts first, in any case", () => {
  const names = (text: string) => slash_find(ALL, text).map((s) => s.name);
  expect(names("/re")).toEqual(["release-notes", "review-pr", "prerelease"]);
  expect(names("/RE")).toEqual(["release-notes", "review-pr", "prerelease"]);
  expect(names("/review-pr")).toEqual(["review-pr"]);
  expect(names("/zz")).toEqual([]);
});

test("the list is only for a / at the start, before a space", () => {
  expect(slash_find(ALL, "/re ")).toEqual([]);
  expect(slash_find(ALL, "/review-pr fix it")).toEqual([]);
  expect(slash_find(ALL, "a /re")).toEqual([]);
  expect(slash_find(ALL, "")).toEqual([]);
});

test("a /word sends only as a command or a skill's name: any other is refused, unsent", () => {
  const v = view_new("a");
  v.skills = [{ name: "deploy", description: "Deploy.", device: "box" }];
  expect(view_act(v, { $: "Send", text: "/deploy now" }).map((c) => c.$)).toEqual(["say"]);
  expect(view_act(v, { $: "Send", text: "/deplo now" })).toEqual([]);
  expect(v.notes).toEqual(["/deplo is no command or skill; nothing was sent."]);
});
