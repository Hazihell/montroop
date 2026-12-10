import "../home.ts";
import { expect, test } from "bun:test";
import { Todo } from "../../Todo.ts";

const plan = (whose: string) => Todo.tool(whose, { action: "add", items: [{ text: "Write the  parser\n" }, { text: "Test it", topic: "parser" }, { text: "Ship it", state: "doing" }] });

test("items added get the next ids, open unless given a state, on one line, and the answer is the whole list", () => {
  expect(plan("m1")).toEqual({ text: "Your todo list, as id|state|text:\n1|open|Write the parser\n2|open|[parser] Test it\n3|doing|Ship it", fail: false });
  expect(Todo.tool("m1", { action: "add", items: [{ text: "Tell the user" }] }).text).toEndWith("\n4|open|Tell the user");
});

test("an update changes only the fields given, a topic of \"\" clears it, and an id given as text is the same item", () => {
  plan("m2");
  expect(Todo.tool("m2", { action: "update", items: [{ id: 1, state: "done" }, { id: "2", topic: "", text: "Test it well" }] }).text).toBe("Your todo list, as id|state|text:\n1|done|Write the parser\n2|open|Test it well\n3|doing|Ship it");
});

test("move puts an item at a position, 1 the top; remove takes items out, and no later item gets the id of one removed", () => {
  plan("m3");
  expect(Todo.tool("m3", { action: "move", id: 3, to: 1 }).text).toBe("Your todo list, as id|state|text:\n3|doing|Ship it\n1|open|Write the parser\n2|open|[parser] Test it");
  expect(Todo.tool("m3", { action: "remove", ids: [1, 3] }).text).toBe("Your todo list, as id|state|text:\n2|open|[parser] Test it");
  expect(Todo.tool("m3", { action: "add", items: [{ text: "Next" }] }).text).toEndWith("\n4|open|Next");
  expect(Todo.tool("m3", { action: "remove", ids: [2, 4] }).text).toBe("Your todo list is empty.");
  expect(Todo.tool("m3", { action: "add", items: [{ text: "Later" }] }).text).toBe("Your todo list, as id|state|text:\n5|open|Later");
});

test("show answers the list as it is, changing nothing", () => {
  plan("m8");
  Todo.tool("m8", { action: "update", items: [{ id: 2, state: "done" }] });
  expect(Todo.tool("m8", { action: "show" })).toEqual({ text: "Your todo list, as id|state|text:\n1|open|Write the parser\n2|done|[parser] Test it\n3|doing|Ship it", fail: false });
  expect(Todo.tool("m9", { action: "show" })).toEqual({ text: "Your todo list is empty.", fail: false });
  expect(Todo.tool("m8", { action: "add", items: [{ text: "Next" }] }).text).toEndWith("\n4|open|Next");
});

test("a change refused says why and changes nothing", () => {
  plan("m4");
  const before = Todo.items("m4");
  expect(Todo.tool("m4", { action: "add", items: [{ text: "Fine" }, { text: "  " }] })).toEqual({ text: "An item needs its text.", fail: true });
  expect(Todo.tool("m4", { action: "add", items: [{ text: "x".repeat(501) }] })).toEqual({ text: "An item is one line of at most 500 characters: shorten it, or split it.", fail: true });
  expect(Todo.tool("m4", { action: "update", items: Array.from({ length: 101 }, () => ({ id: 1, state: "done" })) })).toEqual({ text: "At most 100 items a call.", fail: true });
  expect(Todo.tool("m4", { action: "remove", ids: Array.from({ length: 101 }, () => 1) })).toEqual({ text: "At most 100 items a call.", fail: true });
  expect(Todo.tool("m4", { action: "add", items: [{ text: "Fine", topic: "t".repeat(41) }] })).toEqual({ text: "A topic has at most 40 characters.", fail: true });
  expect(Todo.tool("m4", { action: "update", items: [{ id: 1, state: "finished" }] })).toEqual({ text: "state is open, doing or done.", fail: true });
  expect(Todo.tool("m4", { action: "update", items: [{ id: 1, state: "done" }, { id: 9, state: "done" }] })).toEqual({ text: "No item 9.", fail: true });
  expect(Todo.tool("m4", { action: "move", id: 1, to: 4 })).toEqual({ text: "to is a position from 1 to 3.", fail: true });
  expect(Todo.tool("m4", { action: "remove", ids: [9] })).toEqual({ text: "No item 9.", fail: true });
  expect(Todo.tool("m4", { action: "add" })).toEqual({ text: "add takes items, each with its text.", fail: true });
  expect(Todo.tool("m4", { action: "tick" })).toEqual({ text: "action is show, add, update, move or remove.", fail: true });
  expect(Todo.items("m4")).toEqual(before);
});

test("a list keeps at most 100 items, each up to 500 characters, whatever their bytes", () => {
  expect(Todo.tool("m5", { action: "add", items: [{ text: "語".repeat(500) }] }).fail).toBe(false);
  Todo.tool("m5", { action: "add", items: Array.from({ length: 98 }, (_, k) => ({ text: "Item " + k })) });
  expect(Todo.tool("m5", { action: "add", items: [{ text: "One" }, { text: "Two" }] })).toEqual({ text: "The list keeps at most 100 items: remove done ones first.", fail: true });
  expect(Todo.tool("m5", { action: "add", items: [{ text: "One" }] }).fail).toBe(false);
});

test("the context's block holds the open and doing items, none done, and nothing once none is left", () => {
  plan("m6");
  Todo.tool("m6", { action: "update", items: [{ id: 1, state: "done" }] });
  expect(Todo.block("m6").text).toBe("Your todo list's open and doing items, as id|state|text, done ones left out (the todo tool changes it):\n2|open|[parser] Test it\n3|doing|Ship it\n\n");
  Todo.tool("m6", { action: "update", items: [{ id: 2, state: "done" }, { id: 3, state: "done" }] });
  expect(Todo.block("m6").text).toBe("");
});

test("each agent and each submon has a list of its own, and a dropped one is gone", () => {
  plan("m7");
  Todo.tool("s7", { action: "add", items: [{ text: "Its own" }] });
  expect(Todo.items("m7").map((i) => i.text)).toEqual(["Write the parser", "Test it", "Ship it"]);
  expect(Todo.items("s7")).toEqual([{ id: 1, text: "Its own", state: "open", topic: null }]);
  Todo.drop("s7");
  expect(Todo.items("s7")).toEqual([]);
  expect(Todo.items("m7")).toHaveLength(3);
});
