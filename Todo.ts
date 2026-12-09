import type { Out } from "./Agent.ts";
import type { Block } from "./AskAI.ts";
import { get, list, rec, text_of } from "./Json.ts";
import { Owner } from "./Owner.ts";

// a todo list in montroop.db, one per mon (its chat's) and one per submon,
// by its id: what the agent works through, shown to the user, who changes
// it too. Its open and doing items go into the agent's context outside the
// summaries (Brief, Sessions)
export const STATES = ["open", "doing", "done"] as const;

type State = (typeof STATES)[number];

// topic: what it is grouped by, null for none
export type Item = { id: number; text: string; state: State; topic: string | null };

const MOST = 100;

const LONGEST = 500;

const TOPIC = 40;

const HEAD = "Your todo list's open and doing items, as id|state|text, done ones left out (the todo tool changes it):";

let MADE = false;

function opened() {
  const db = Owner.open();
  if (!MADE) {
    db.run("create table if not exists todos (whose text primary key, items text not null)");
    MADE = true;
  }
  return db;
}

function write(whose: string, items: Item[]): void {
  opened().query("insert into todos (whose, items) values (?1, ?2) on conflict (whose) do update set items = ?2").run(whose, JSON.stringify(items));
}

function line(item: Item): string {
  return item.id + "|" + item.state + "|" + (item.topic === null ? "" : "[" + item.topic + "] ") + item.text;
}

function one_line(x: unknown): string {
  return text_of(x).replace(/\s+/g, " ").trim();
}

// an item's fields as given, each checked: those left out undefined
function fields(x: Record<string, unknown>): Partial<Omit<Item, "id">> | string {
  const text = x.text === undefined ? undefined : one_line(x.text);
  const topic = x.topic === undefined || x.topic === null ? undefined : one_line(x.topic);
  const state = x.state === undefined ? undefined : STATES.find((s) => s === x.state);
  if (text === "") {
    return "An item needs its text.";
  }
  if (text !== undefined && Buffer.byteLength(text) > LONGEST) {
    return "An item is one line of at most " + LONGEST + " bytes: shorten it, or split it.";
  }
  if (topic !== undefined && topic.length > TOPIC) {
    return "A topic has at most " + TOPIC + " characters.";
  }
  if (x.state !== undefined && state === undefined) {
    return "state is open, doing or done.";
  }
  return { ...(text === undefined ? {} : { text }), ...(state === undefined ? {} : { state }), ...(topic === undefined ? {} : { topic: topic === "" ? null : topic }) };
}

function ids(x: unknown): number[] {
  return list(x).map(Number).filter(Number.isInteger);
}

export namespace Todo {

  export function items(whose: string): Item[] {
    const row = opened().query("select items from todos where whose = ?").get(whose) as { items: string } | null;
    return row === null ? [] : (JSON.parse(row.items) as Item[]);
  }

  // the list changed as args say, the tool's and the app's alike: add
  // items, update items by id (only the fields given), move one to a
  // position (1: the top), remove some by ids. The list after, or why not
  export function change(whose: string, args: Record<string, unknown>): Item[] | string {
    const all = items(whose);
    const given = list(get(args, "items")).filter(rec);
    const next = ((): Item[] | string => {
      switch (args.action) {
        case "add": {
          if (given.length === 0) {
            return "add takes items, each with its text.";
          }
          if (all.length + given.length > MOST) {
            return "The list keeps at most " + MOST + " items: remove done ones first.";
          }
          const made: Item[] = [];
          for (const x of given) {
            const f = fields(x);
            if (typeof f === "string") {
              return f;
            }
            if (f.text === undefined) {
              return "An item needs its text.";
            }
            made.push({ id: Math.max(0, ...all.map((i) => i.id), ...made.map((i) => i.id)) + 1, text: f.text, state: f.state ?? "open", topic: f.topic ?? null });
          }
          return [...all, ...made];
        }
        case "update": {
          if (given.length === 0) {
            return "update takes items, each with its id and the fields that change.";
          }
          let out = all;
          for (const x of given) {
            const f = fields(x);
            if (typeof f === "string") {
              return f;
            }
            const id = Number(x.id);
            if (!out.some((i) => i.id === id)) {
              return "No item " + text_of(x.id, "without an id") + ".";
            }
            out = out.map((i) => (i.id === id ? { ...i, ...f } : i));
          }
          return out;
        }
        case "move": {
          const item = all.find((i) => i.id === Number(args.id));
          const to = Number(args.to);
          if (item === undefined) {
            return "No item " + text_of(args.id, "without an id") + ".";
          }
          if (!Number.isInteger(to) || to < 1 || to > all.length) {
            return "to is a position from 1 to " + all.length + ".";
          }
          const rest = all.filter((i) => i !== item);
          return [...rest.slice(0, to - 1), item, ...rest.slice(to - 1)];
        }
        case "remove": {
          const gone = ids(args.ids);
          const left = all.filter((i) => !gone.includes(i.id));
          return left.length === all.length ? "No item " + (gone.join(", ") || "named: ids lists them") + "." : left;
        }
        default: {
          return "action is add, update, move or remove.";
        }
      }
    })();
    if (typeof next !== "string") {
      write(whose, next);
    }
    return next;
  }

  // the todo tool: the whole list after the change, done items too
  export function tool(whose: string, args: Record<string, unknown>): Out {
    const out = change(whose, args);
    if (typeof out === "string") {
      return { text: out, fail: true };
    }
    return { text: out.length === 0 ? "Your todo list is empty." : "Your todo list, as id|state|text:\n" + out.map(line).join("\n"), fail: false };
  }

  // its open and doing items, for the agent's context; none: no text
  export function block(whose: string): Block {
    const left = items(whose).filter((i) => i.state !== "done");
    return { text: left.length === 0 ? "" : HEAD + "\n" + left.map(line).join("\n") + "\n\n", mark: false };
  }

  // its mon deleted, or its submon archived
  export function drop(whose: string): void {
    opened().query("delete from todos where whose = ?").run(whose);
  }
}
