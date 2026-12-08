// Driver
// ======
// What runs a model's work in a holder (Hold), whichever provider it is: a
// driver is given the job and the holder's Io, and runs until the work is
// done. The holder keeps the rest: the socket to the server, what was told
// and not acked, the log. Providers picks a job's driver.

import type { Out } from "./Agent.ts";
import type { Block } from "./AskAI.ts";
import type { Spec } from "./Machine.ts";
import type { Calling, Ev } from "./Wire.ts";

// the credential a run uses: a plan's sign-in folder, or the server's API
// key for its provider (Config's keys); id: the account's name
// (Config.claude_accounts)
type Account = { provider: string; id: string } & ({ kind: "plan"; dir: string } | { kind: "key"; dir: null });

// a run's job: the holder's folder; its account, model (an API id; "":
// the account's default, Claude Code's only), effort and speed ("": the
// model's default); its system prompt, the part every worker of its kind
// shares (it ends a cache entry) and its own; its context, which the
// provider keeps: the session it resumes, "" for a new one, the blocks a
// new one's first message starts with, before the holder's first message,
// and the brief it's told again after each compaction, "" for none;
// the folder the provider's own tools work in (null: none); write: false
// denies its edit tools; Montroop's tools, each run through io.call; the
// web searches a request may make
export type Job = {
  dir     : string;
  account : Account;
  model   : string;
  effort  : string;
  speed   : string;
  system  : string;
  own     : string;
  context : { resume: string; first: Block[]; brief: string };
  cwd     : string | null;
  write   : boolean;
  tools   : Spec[];
  web     : number;
};

// the messages for the model, each once: pending, whether one waits to be
// taken; next, the next one, waiting for it (null: closed, no more come);
// close, the run takes no more, so a message sent after goes to the next
export type Inbox = { pending: () => boolean; next: () => Promise<string | null>; close: () => void };

// emit: an event told to the server and logged; call: one of Montroop's
// tools (Job.tools), run once
export type Io = {
  emit  : (ev: Ev) => void;
  inbox : Inbox;
  call  : (call: Calling) => Promise<Out>;
};

export type End = { ok: boolean; text: string };

// what a brief told again after a compaction starts with
export const RETOLD = "Your task, as you were first given it:\n\n";

export type Driver = (job: Job, io: Io) => Promise<End>;
