import { CaretRightIcon, CheckIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { text_of } from "../../Json.ts";
import type { Item } from "../../Todo.ts";
import * as View from "../../View.ts";
import { note } from "./Montroop.ts";

type Send = (args: Record<string, unknown>) => Promise<boolean>;

export function useTodo(server: Item[], url: string): [Item[], Send] {
  const [ours, setOurs] = useState<{ base: Item[]; items: Item[] } | null>(null);
  const all = ours?.base === server ? ours.items : server;
  const keep = (items: Item[] | null) => setOurs(items === null ? null : { base: server, items });
  const send: Send = async (args) => {
    const ticked = args.action === "update" && Array.isArray(args.items) && args.items.length === 1 ? (args.items[0] as Partial<Item>) : null;
    if (ticked?.state !== undefined) {
      keep(all.map((i) => (i.id === ticked.id ? { ...i, state: ticked.state ?? i.state } : i)));
    }
    const out = await View.post(url, args);
    if (out.ok !== true) {
      note(text_of(out.error, "Could not change the list."));
    }
    keep(out.ok === true ? (out.todo as Item[]) : null);
    return out.ok === true;
  };
  return [all, send];
}

export function todo_left(items: Item[]): number {
  return items.filter((i) => i.state !== "done").length;
}

function grouped(items: Item[]): Array<[string | null, Item[]]> {
  const groups = new Map<string | null, Item[]>();
  for (const i of items) {
    groups.set(i.topic, [...(groups.get(i.topic) ?? []), i]);
  }
  return [...groups];
}

function Edit({ item, send, done }: { item: Item; send: Send; done: () => void }): ReactNode {
  const [text, setText] = useState(item.text);
  const [topic, setTopic] = useState(item.topic ?? "");
  const save = async () => {
    if (text.trim() === "") {
      return;
    }
    const same = text.trim() === item.text && topic.trim() === (item.topic ?? "");
    if (same || (await send({ action: "update", items: [{ id: item.id, text, topic }] }))) {
      done();
    }
  };
  const key = (ev: KeyboardEvent) => ev.key === "Escape" && done();
  return (
    <form className="todo-edit" onSubmit={(ev) => { ev.preventDefault(); void save(); }} onKeyDown={key}>
      <input className="field" value={text} maxLength={500} aria-label="The item" autoFocus onChange={(ev) => setText(ev.target.value)} />
      <div>
        <input className="field" value={topic} maxLength={40} placeholder="Topic" aria-label="Its topic" onChange={(ev) => setTopic(ev.target.value)} />
        <button type="button" className="round small" aria-label="Remove" title="Remove" onClick={() => void send({ action: "remove", ids: [item.id] })}><TrashIcon size={18} /></button>
        <button type="button" className="pillbtn" onClick={done}>Cancel</button>
        <button type="submit" className="pillbtn go" disabled={text.trim() === ""}>Save</button>
      </div>
    </form>
  );
}

function Row({ item, send, topic }: { item: Item; send: Send; topic: boolean }): ReactNode {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return <Edit item={item} send={send} done={() => setEditing(false)} />;
  }
  const done = item.state === "done";
  return (
    <div className={"todo " + item.state}>
      <button type="button" className="tick" aria-pressed={done} aria-label={done ? "Done: " + item.text : item.state === "doing" ? "Doing: " + item.text : "Open: " + item.text} onClick={() => void send({ action: "update", items: [{ id: item.id, state: done ? "open" : "done" }] })}>
        <i>{done ? <CheckIcon size={14} weight="bold" /> : null}</i>
      </button>
      <button type="button" className="todo-text" aria-label={"Edit: " + item.text} onClick={() => setEditing(true)}>
        <span>{item.text}</span>
        {topic && item.topic !== null ? <small>{item.topic}</small> : null}
      </button>
    </div>
  );
}

function Add({ send }: { send: Send }): ReactNode {
  const [text, setText] = useState("");
  const add = async () => {
    if (text.trim() !== "" && (await send({ action: "add", items: [{ text }] }))) {
      setText("");
    }
  };
  return (
    <form className="todo-add" onSubmit={(ev) => { ev.preventDefault(); void add(); }}>
      <input className="field" value={text} maxLength={500} placeholder="Add an item" aria-label="Add an item" enterKeyHint="done" onChange={(ev) => setText(ev.target.value)} />
      <button type="submit" className="round small go" aria-label="Add" disabled={text.trim() === ""}><PlusIcon size={18} weight="bold" /></button>
    </form>
  );
}

export function TodoList({ items, send }: { items: Item[]; send: Send }): ReactNode {
  const open = items.filter((i) => i.state !== "done");
  const done = items.filter((i) => i.state === "done");
  return (
    <div className="todos">
      {open.length === 0 ? <p className="lede py-1 text-[0.875rem]">{done.length === 0 ? "Nothing on it. The steps of the work go here, and what you leave for later." : "All done."}</p> : null}
      {grouped(open).map(([topic, group]) => (
        <div key={topic ?? ""} role="group" aria-label={topic ?? "No topic"}>
          {topic === null ? null : <h3>{topic}</h3>}
          {group.map((i) => <Row key={i.id} item={i} send={send} topic={false} />)}
        </div>
      ))}
      <Add send={send} />
      {done.length === 0 ? null : (
        <details className="todo-done">
          <summary><CaretRightIcon size={13} weight="bold" />Done<span className="count">{done.length}</span></summary>
          {done.map((i) => <Row key={i.id} item={i} send={send} topic />)}
        </details>
      )}
    </div>
  );
}
