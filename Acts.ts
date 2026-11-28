// Acts
// ====
// What a tool call does, as the texts the rules' regular expressions read
// (Rules), so that a call is judged by what it would change, not by words
// it only reads. Of a shell command, the commands that can change
// something, one per line, with what's piped into them; a browser command
// among them (agent-browser) also as the browser tool it stands for. Of a
// browser tool, nothing when it only reads. Any other tool, or a command
// this can't parse, is judged by all its arguments. Free of the server's
// modules, as Rules is.

import { rec } from "./Json.ts";

// read: it only looks, so only a rule that reads judges it
type Act = { tool: string; text: string; read?: true };

// a shell command as read: words of parts, so that a variable can be told
// from text quoted as it was written; note, a comment after it
type Part = { k: "text"; s: string; raw: string } | { k: "var"; name: string; raw: string } | { k: "sub"; seq: Seq; raw: string };
type Word = { parts: Part[]; raw: string };
type Redir = { op: string; to: Word; body: string | null };
type Cmd = { k: "cmd"; words: Word[]; redirs: Redir[]; note: string };
type Group = { k: "group"; seq: Seq; raw: string; redirs: Redir[] };
type Seq = (Cmd | Group)[][];

// a variable's text: shown where it's used; known: written out in the
// command itself, not left to the shell to fill in
type Var = { shown: string; known: boolean };

// files: what the call wrote to each file, null where it changed one in a way
// that can't be read; fetched: those it downloaded
type State = { vars: Map<string, Var>; cd: string[]; back: string[]; files: Map<string, string | null>; fetched: Set<string> };

// what one command in a pipeline does: line, as it's judged; does: it can
// change something; out, lines of the commands it runs in turn (bash -c,
// a subshell), and runs: some of those can, so what's piped into it counts
type Done = { line: string | null; does: boolean; runs: boolean; out: string[]; acts: Act[] };

// words before a command that only lead into it, as a subshell may follow
const LEAD   = /(time|!|if|then|elif|else|do|while|until)(?=[ \t])/y;
const PARENS = /\(\s*\)/y;
const REDIR  = /(\d*)(&>>|&>|>>|>\||>&|<<<|<<-|<<|<>|<&|>|<)/y;
const NAME   = /\$([A-Za-z_]\w*|[0-9@*#?$!-])/y;

const RESERVED = new Set(["if", "then", "elif", "else", "fi", "do", "done", "while", "until", "{", "}", "!", "time"]);

// commands that change nothing but what they print
const QUIET = new Set([
  "grep", "egrep", "fgrep", "rg", "ag", "ack", "cat", "head", "tail", "cut", "tr", "sort", "uniq", "wc", "nl", "column", "jq",
  "echo", "printf", "sleep", "true", "false", ":", "ls", "pwd", "date", "test", "[", "[[", "basename", "dirname", "realpath",
  "readlink", "which", "type", "file", "stat", "du", "df", "diff", "cmp", "comm", "md5sum", "sha1sum", "sha256sum", "od",
  "hexdump", "xxd", "strings", "seq", "expr", "printenv", "id", "whoami", "hostname", "uname", "ps", "pgrep", "free", "uptime",
  "wait", "set", "shift", "exit", "return", "break", "continue",
]);

// commands that run the rest of their words as a command
const WRAPS = new Set(["sudo", "doas", "env", "nohup", "exec", "command", "builtin", "setsid", "unbuffer", "stdbuf", "nice", "ionice", "timeout", "xargs", "npx", "bunx"]);

// a wrapper's options that take a value
const VALUED: Record<string, Set<string>> = {
  sudo: new Set(["-u", "-g", "-C", "-D", "-h", "-p", "-U", "-r", "-t", "-R", "-T"]),
  doas: new Set(["-u", "-C"]),
  env: new Set(["-u", "-C", "--unset", "--chdir"]),
  nice: new Set(["-n", "--adjustment"]),
  ionice: new Set(["-c", "-n", "-p", "--class", "--classdata"]),
  stdbuf: new Set(["-i", "-o", "-e"]),
  timeout: new Set(["-s", "-k", "--signal", "--kill-after"]),
  xargs: new Set(["-I", "-n", "-P", "-d", "-L", "-s", "-a", "-E", "--max-args", "--max-procs", "--delimiter", "--arg-file", "--max-lines"]),
};

const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "ash"]);

const DOWNLOADS = new Set(["curl", "wget", "aria2c", "fetch", "iwr", "irm", "Invoke-WebRequest", "Invoke-RestMethod"]);

const INTERPRETERS = /^(python[\d.]*|perl|ruby|node|php|bun|deno)$/;

// git's and gh's options given a message, a title, a body or notes
const MESSAGE = /^(-[a-zA-Z]*m|--message|-t|--title|-b|--body|--notes)$/;

// files that run, by their name: shell scripts, shell startup files, git
// hooks and CI workflows, make and task files, scheduled and started
// services
const RUNNABLE = /(^|\/)(\.git\/hooks\/[^/]+|\.github\/workflows\/[^/]+|\.gitlab-ci\.yml|\.envrc|\.(bash|zsh|ksh)rc|\.(bash_)?profile|\.bash_log(in|out)|\.z(profile|shenv|login)|[Mm]akefile|GNUmakefile|[Jj]ustfile|crontab|package\.json|(autostart|cron\.\w+|init\.d|profile\.d)\/[^/]+|[^/]+\.(sh|bash|zsh|ksh|fish|command|ps1|bat|cmd|service|timer|desktop))$/;

// agent-browser: its global options that take a value
const GLOBAL = new Set([
  "--session", "--cdp", "--profile", "--state", "--headers", "--proxy", "--proxy-bypass", "--user-agent", "--executable-path",
  "--extension", "--init-script", "--enable", "--args", "--namespace", "--device", "-p", "--provider", "--screenshot-dir",
  "--screenshot-quality", "--screenshot-format", "--max-output", "--idle-timeout", "--engine", "--model", "--config",
  "--action-policy", "--confirm-actions", "--download-path", "--color-scheme", "--input-mode", "--restore-save",
  "--restore-check-url", "--restore-check-text", "--restore-check-fn", "--session-name", "--cdp-headers", "--ca-cert",
  "--allowed-domains", "--capture", "--hide-scrollbars",
]);

// agent-browser's commands that change nothing on a page or a site
const PAGE_READS = new Set([
  "open", "goto", "navigate", "read", "snapshot", "screenshot", "pdf", "get", "is", "wait", "scroll", "scrollintoview", "hover",
  "focus", "highlight", "back", "forward", "reload", "tab", "session", "close", "done", "connect", "console", "errors", "diff",
  "trace", "profiler", "record", "vitals", "a11y", "pushstate", "skills", "help", "sweep", "profiles", "install", "upgrade",
  "doctor", "dashboard", "stream", "inspect", "react", "removeinitscript", "deny", "--help", "-h", "--version", "-V",
]);

// agent-browser's commands that only look, given these first words
const PAGE_READS_BY: Record<string, Set<string>> = {
  set: new Set(["viewport", "device", "geo", "offline", "media"]),
  network: new Set(["requests", "har"]),
  cookies: new Set(["", "get"]),
  storage: new Set(["local", "session"]),
  clipboard: new Set(["read", "copy"]),
  mouse: new Set(["move", "wheel"]),
  auth: new Set(["list", "show"]),
  flow: new Set(["steps", "list"]),
  webmcp: new Set(["list", "result"]),
  plugin: new Set(["", "list", "show"]),
};

// browser tools that change nothing on a page or a site
const TOOL_READS = /^(snapshot|take_snapshot|screenshot|take_screenshot|find|navigate.*|go_?to|go_back|go_forward|back|forward|reload|tabs?(_.*)?|(new|select|close)_page|list.*|get.*|read.*|console.*|network_requests|wait.*|verify.*|hover|highlight|hide_highlight|resize.*|generate_locator|pdf.*|start_.*|stop_.*|annotate|emulate.*|route_list|cookie_(get|list)|(local|session)storage_(get|list)|storage_state|video_.*|close|install|scroll.*|search.*|performance.*|gif_.*)$/i;

const SCRIPT = /^(evaluate.*|run_code.*|javascript.*|execute_?script|eval)$/i;

// what in a script changes a page, a site or a computer: an act on an
// element (a click, a submit, events, typing, form values), a request, or
// code it can't see into; opening a page doesn't
const CHANGES = [
  /\.\s*(click|dblclick|submit|requestSubmit|dispatchEvent|setInputFiles|selectOption|setChecked|dragTo|dragAndDrop|pressSequentially|insertText|execCommand|sendBeacon|setAttribute|removeAttribute|toggleAttribute|setItem|removeItem)\b/,
  /\.\s*(fill|type|press|check|uncheck|tap|clear|on[a-z]+)\s*\(/,
  /\b(mouse|keyboard|touchscreen)\s*\.\s*\w+\s*\(/,
  /\bnew\s+\w*Event\b/,
  /\.\s*(value|checked|selected|selectedIndex|textContent|innerText|innerHTML|outerHTML|files|cookie)\s*([-+*/|&]|\?\?|\|\||&&)?=(?!=)/,
  /\b(fetch|XMLHttpRequest|WebSocket|EventSource|eval|Function|require|import|postMessage|axios)\s*\(/,
  /\bsetTimeout\s*\(\s*["'`]|\$\s*\.\s*(post|ajax)\b|\bchild_process\b|\b(fs|process|Deno|Bun)\s*\./,
  /\][\s)]*\(/,
];

function changes(js: string): boolean {
  return CHANGES.some((re) => re.test(js));
}

function strings(x: unknown): string[] {
  return Array.isArray(x) ? x.flatMap(strings) : rec(x) ? Object.values(x).flatMap(strings) : typeof x === "string" ? [x] : typeof x === "number" ? [String(x)] : [];
}

class Unread extends Error {}

// the shell command's syntax: commands, pipelines, subshells, quotes,
// variables, substitutions, redirections and heredocs; Unread for what it
// doesn't know (case, arithmetic commands) or a command left unfinished
function parse(src: string): Seq {
  let i = 0;
  // a comment counts for the commands on its line (one a |, && or || runs
  // on into), or, alone on a line, for those on the next
  let said = "";
  let next = "";
  let row: Cmd[] = [];
  let joined = false;
  const heredocs: { redir: Redir; end: string; tabs: boolean; expands: boolean }[] = [];

  const at = (s: string) => src.startsWith(s, i);
  const sticky = (re: RegExp) => {
    re.lastIndex = i;
    return re.exec(src);
  };
  const blank = () => {
    for (;;) {
      if (at("\\\n")) {
        i += 2;
      } else if (src[i] === " " || src[i] === "\t" || src[i] === "\r") {
        i++;
      } else if (src[i] === "#") {
        const start = i + 1;
        while (i < src.length && src[i] !== "\n") {
          i++;
        }
        const text = src.slice(start, i).trim();
        for (const c of row) {
          c.note = text;
        }
        next = row.length === 0 ? text : next;
      } else {
        return;
      }
    }
  };
  const newline = () => {
    i++;
    if (!joined) {
      [row, said, next] = [[], next, ""];
    }
    for (const h of heredocs.splice(0)) {
      const lines: string[] = [];
      while (i < src.length) {
        const end = src.indexOf("\n", i);
        const line = src.slice(i, end === -1 ? src.length : end);
        i = end === -1 ? src.length : end + 1;
        if ((h.tabs ? line.replace(/^\t+/, "") : line) === h.end) {
          break;
        }
        lines.push(line);
      }
      h.redir.body = lines.join("\n");
      // a heredoc with an unquoted end runs its substitutions
      if (h.expands && /\$\(|`/.test(h.redir.body)) {
        throw new Unread();
      }
    }
  };

  // commands up to the end, or to the ) or } that closes a group
  function seq(close: ")" | "}" | null): Seq {
    const out: Seq = [];
    for (;;) {
      blank();
      if (i >= src.length) {
        if (close !== null) {
          throw new Unread();
        }
        return out;
      }
      if ((close === ")" && at(")")) || (close === "}" && at("}") && /^([\s;&|)]|$)/.test(src.slice(i + 1, i + 2)))) {
        return out;
      }
      if (src[i] === ")") {
        throw new Unread();
      }
      if (src[i] === "\n") {
        newline();
      } else if (at("&&") || at("||")) {
        i += 2;
        joined = true;
      } else if (src[i] === ";" || src[i] === "&") {
        if (at(";;")) {
          throw new Unread();
        }
        i++;
      } else {
        out.push(pipe());
      }
    }
  }

  function pipe(): (Cmd | Group)[] {
    const stages = [stage()];
    for (;;) {
      blank();
      if (src[i] === "|" && !at("||")) {
        i += at("|&") ? 2 : 1;
        joined = true;
        for (blank(); src[i] === "\n"; blank()) {
          newline();
        }
        stages.push(stage());
      } else {
        return stages;
      }
    }
  }

  function stage(): Cmd | Group {
    for (blank(); sticky(LEAD) !== null; blank()) {
      i = LEAD.lastIndex;
    }
    if (at("((")) {
      throw new Unread();
    }
    const open = src[i] === "(" ? ")" : src[i] === "{" && /^[\s]/.test(src.slice(i + 1, i + 2)) ? "}" : null;
    if (open !== null) {
      const start = i;
      i++;
      const inner = seq(open);
      i++;
      const raw = src.slice(start, i);
      const after = cmd();
      return after.words.length === 0 ? { k: "group", seq: inner, raw, redirs: after.redirs } : { k: "group", seq: [...inner, [after]], raw, redirs: [] };
    }
    return cmd();
  }

  function cmd(): Cmd {
    const c: Cmd = { k: "cmd", words: [], redirs: [], note: said };
    joined = false;
    row.push(c);
    for (;;) {
      blank();
      if (i >= src.length || "\n;&|)".includes(src[i] ?? "")) {
        return c;
      }
      if (src[i] === "(") {
        if ((c.words.length === 1 || (c.words.length === 2 && c.words[0]?.raw === "function")) && sticky(PARENS) !== null) {
          i = PARENS.lastIndex;
          c.words = [];
          continue;
        }
        throw new Unread();
      }
      const redir = sticky(REDIR);
      if (redir !== null && !(src[REDIR.lastIndex] === "(" && (redir[2] === "<" || redir[2] === ">"))) {
        i = REDIR.lastIndex;
        const op = redir[2] ?? "";
        blank();
        const to = word();
        const r: Redir = { op, to, body: null };
        if (op === "<<" || op === "<<-") {
          heredocs.push({ redir: r, end: unquoted(to), tabs: op === "<<-", expands: !/['"\\]/.test(to.raw) });
        }
        c.redirs.push(r);
        continue;
      }
      const w = word();
      if (w.parts.length === 0 && w.raw === "") {
        throw new Unread();
      }
      if (c.words.length === 0 && w.raw === "case") {
        throw new Unread();
      }
      c.words.push(w);
    }
  }

  function unquoted(w: Word): string {
    return w.parts.map((p) => (p.k === "text" ? p.s : p.raw)).join("");
  }

  // a $( ) or ` ` substitution, read as a command of its own
  function sub(): Part {
    const start = i;
    if (at("$((")) {
      let depth = 0;
      for (i++; i < src.length; i++) {
        depth += src[i] === "(" ? 1 : src[i] === ")" ? -1 : 0;
        if (depth === 0) {
          i++;
          const raw = src.slice(start, i);
          // arithmetic runs nothing, unless it holds a command
          if (!raw.endsWith("))") || /;|\$\(|`/.test(raw.slice(3))) {
            throw new Unread();
          }
          return { k: "var", name: "", raw };
        }
      }
      throw new Unread();
    }
    if (at("`")) {
      let j = i + 1;
      for (; j < src.length && src[j] !== "`"; j++) {
        j += src[j] === "\\" ? 1 : 0;
      }
      if (j >= src.length) {
        throw new Unread();
      }
      const inner = src.slice(i + 1, j).replace(/\\([`$\\])/g, "$1");
      i = j + 1;
      return { k: "sub", seq: parse(inner), raw: src.slice(start, i) };
    }
    i += 2;
    const inner = seq(")");
    i++;
    return { k: "sub", seq: inner, raw: src.slice(start, i) };
  }

  function dollar(): Part {
    if (at("$(") || at("`")) {
      return sub();
    }
    const start = i;
    if (at("${")) {
      let depth = 0;
      for (i++; i < src.length; i++) {
        depth += src[i] === "{" ? 1 : src[i] === "}" ? -1 : 0;
        if (depth === 0) {
          i++;
          const inside = src.slice(start + 2, i - 1);
          if (/\$\(|`/.test(inside)) {
            throw new Unread();
          }
          return { k: "var", name: /^[A-Za-z_]\w*$/.test(inside) ? inside : "", raw: src.slice(start, i) };
        }
      }
      throw new Unread();
    }
    const name = sticky(NAME);
    if (name !== null) {
      i = NAME.lastIndex;
      return { k: "var", name: name[1] ?? "", raw: name[0] };
    }
    i++;
    return { k: "text", s: "$", raw: "$" };
  }

  function word(): Word {
    const start = i;
    const parts: Part[] = [];
    const text = (s: string, raw: string) => parts.push({ k: "text", s, raw });
    if ((at("<(") || at(">(")) && !at("<((")) {
      i += 2;
      const inner = seq(")");
      i++;
      parts.push({ k: "sub", seq: inner, raw: src.slice(start, i) });
      return { parts, raw: src.slice(start, i) };
    }
    while (i < src.length) {
      const ch = src[i] ?? "";
      if (" \t\r\n;&|<>()".includes(ch)) {
        break;
      }
      if (ch === "\\") {
        if (src[i + 1] === "\n") {
          i += 2;
        } else {
          text(src[i + 1] ?? "", src.slice(i, i + 2));
          i += 2;
        }
      } else if (ch === "'" || at("$'")) {
        const open = ch === "'" ? i : i + 1;
        let end = src.indexOf("'", open + 1);
        while (ch !== "'" && end !== -1 && src[end - 1] === "\\") {
          end = src.indexOf("'", end + 1);
        }
        if (end === -1) {
          throw new Unread();
        }
        text(src.slice(open + 1, end), src.slice(i, end + 1));
        i = end + 1;
      } else if (ch === "\"") {
        text("", "\"");
        i++;
        for (;;) {
          if (i >= src.length) {
            throw new Unread();
          }
          const c = src[i] ?? "";
          if (c === "\"") {
            text("", "\"");
            i++;
            break;
          }
          if (c === "\\" && "$`\"\\\n".includes(src[i + 1] ?? "")) {
            text(src[i + 1] === "\n" ? "" : src[i + 1] ?? "", src.slice(i, i + 2));
            i += 2;
          } else if (c === "$" || c === "`") {
            parts.push(dollar());
          } else {
            text(c, c);
            i++;
          }
        }
      } else if (ch === "$" || ch === "`") {
        parts.push(dollar());
      } else {
        text(ch, ch);
        i++;
      }
    }
    return { parts, raw: src.slice(start, i) };
  }

  const out = seq(null);
  if (heredocs.length > 0) {
    newline();
  }
  return out;
}

// the command parsed; null: it can't be read (or nests too deep to)
function parsed(src: string): Seq | null {
  try {
    return parse(src);
  } catch (err) {
    if (err instanceof Unread || err instanceof RangeError) {
      return null;
    }
    throw err;
  }
}

// what a shell command does: its commands that can change something, one
// line each, and the browser acts among them
function shell(tool: string, command: string): Act[] {
  const seq = parsed(command);
  if (seq === null) {
    return [{ tool, text: command }];
  }
  const lines: string[] = [];
  const acts: Act[] = [];
  run(seq, { vars: new Map(), cd: [], back: [], files: new Map(), fetched: new Set() }, { tool, command, lines, acts });
  return [...(lines.length === 0 ? [] : [{ tool, text: lines.join("\n") }]), ...acts];
}

type Out = { tool: string; command: string; lines: string[]; acts: Act[] };

function run(seq: Seq, st: State, out: Out): void {
  for (const stages of seq) {
    const done = stages.map((s, k) => (s.k === "group" ? group(s, st, out) : one(s, stages, k, st, out)));
    // a command that can change something is judged with what's piped into it
    const last = done.findLastIndex((d, k) => d.does || (d.runs && k > 0));
    if (last !== -1) {
      out.lines.push(st.cd.map((c) => c + "; ").join("") + done.slice(0, last + 1).flatMap((d) => (d.line === null ? [] : [d.line])).join(" | "));
    }
    for (const d of done) {
      out.lines.push(...d.out);
      out.acts.push(...d.acts);
    }
  }
}

function group(g: Group, st: State, out: Out): Done {
  const inner: Out = { ...out, lines: [], acts: [] };
  run(g.seq, { ...st, vars: new Map(st.vars), cd: [...st.cd], back: [...st.back] }, inner);
  const runs = inner.lines.length > 0 || inner.acts.some((a) => a.read !== true);
  const w = written(g.redirs, st, out, "( )", null);
  const line = w ?? g.raw;
  return { line: line === "" ? null : line, does: w !== null, runs, out: inner.lines, acts: inner.acts };
}

// the line a command or group that writes files is judged by; null: it
// writes none. Writing changes a file, so it acts, judged by where it
// writes, and, when the file runs (by its kind, as a script with #!, or
// run by name in the call), by what it writes: the text the command gives
// (kept for a later command of the call that runs it), else the whole
// call, as that may come from anywhere in it
function written(redirs: Redir[], st: State, out: Out, head: string, given: string | null): string | null {
  const files = redirs.flatMap((r) => {
    const to = value(r.to, st).v;
    return /^(>|>>|>\||&>|&>>|<>)$/.test(r.op) || (r.op === ">&" && !/^(\d+|-)$/.test(to)) ? [{ to, adds: r.op.endsWith(">>") }] : [];
  }).filter((f) => f.to !== "" && !/^\/dev\/(null|stdout|stderr|tty)$/.test(f.to));
  if (files.length === 0) {
    return null;
  }
  for (const f of files) {
    const before = f.adds ? st.files.get(path_of(f.to)) : "";
    st.files.set(path_of(f.to), before === undefined || before === null || given === null ? null : before + given);
  }
  const ran = (f: string) => new RegExp(String.raw`(^|[;&|(]\s*|\n\s*|\b(bash|sh|zsh|dash|ksh|source|exec|python3?|node|bun|deno|perl|ruby|php)\s+(-\S+\s+)*|\.\s+)\S*` + base(f).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + String.raw`(\s|$|[;&|)])`).test(out.command);
  const runs = files.some((f) => RUNNABLE.test(f.to) || ran(f.to)) || (given ?? "").startsWith("#!");
  const where = [head, ...redirs.filter((r) => r.body === null).map((r) => r.op + value(r.to, st).shown)].join(" ");
  return !runs ? where : given !== null ? where + "\n" + given : out.command;
}

function path_of(file: string): string {
  return file.replace(/^(\.\/)+/, "");
}

function give(st: State, x: { v: string; open: boolean }): void {
  const eq = x.v.indexOf("=");
  st.vars.set(x.v.slice(0, eq), { shown: x.v.slice(eq + 1), known: !x.open });
}

// a word's value, its text as shown (quoted as written, known variables
// filled in), and whether the shell fills some of it in as it runs (a
// variable the command doesn't give, a substitution's output)
function value(w: Word, st: State): { v: string; shown: string; open: boolean } {
  let [v, shown, open] = ["", "", false];
  for (const p of w.parts) {
    if (p.k === "text") {
      v += p.s;
      shown += p.raw;
      // $'' escapes spell letters the text doesn't show
      open ||= p.raw.startsWith("$'") && p.raw.includes("\\");
    } else if (p.k === "var") {
      const known = p.name === "" ? undefined : st.vars.get(p.name);
      v += known?.shown ?? p.raw;
      shown += known?.shown ?? p.raw;
      open ||= known === undefined || !known.known;
    } else {
      v += p.raw;
      shown += p.raw;
      open = true;
    }
  }
  return { v, shown, open };
}

function subs(w: Word): Seq[] {
  return w.parts.flatMap((p) => (p.k === "sub" ? [p.seq] : []));
}

function one(c: Cmd, stages: (Cmd | Group)[], k: number, st: State, out: Out): Done {
  const none: Done = { line: null, does: false, runs: false, out: [], acts: [] };
  // what a substitution runs, it runs first, in a subshell
  for (const w of [...c.words, ...c.redirs.map((r) => r.to)]) {
    for (const s of subs(w)) {
      const g = group({ k: "group", seq: s, raw: "", redirs: [] }, st, out);
      out.lines.push(...g.out);
      out.acts.push(...g.acts);
    }
  }
  const lead = <T extends { v: string }>(xs: T[]): T[] => {
    const n = xs.findIndex((x) => !RESERVED.has(x.v));
    return n === -1 ? [] : xs.slice(n);
  };
  let words = lead(c.words.map((w) => ({ w, ...value(w, st) })));
  // a function's body is judged where it's defined
  if (words[0]?.v === "function") {
    words = lead(words.slice(2));
  }
  if ((words[0]?.v === "for" || words[0]?.v === "select") && words[1] !== undefined) {
    const list = words.slice(words[2]?.v === "in" ? 3 : words.length);
    st.vars.set(words[1].v, { shown: list.map((x) => x.v).join(" "), known: words[2]?.v === "in" && list.every((x) => !x.open) });
    return none;
  }
  const assign = (x: { w: Word }) => /^[A-Za-z_]\w*=/.test(x.w.raw) && x.w.parts[0]?.k === "text";
  const given = words.filter((_, n) => words.slice(0, n + 1).every(assign));
  words = words.slice(given.length);
  if (words.length === 0) {
    for (const g of given) {
      give(st, g);
    }
    // a redirection alone empties the file it names
    const emptied = written(c.redirs, st, out, ":", "");
    return emptied === null ? none : { ...none, line: emptied, does: true };
  }
  const body = c.redirs.find((r) => r.body !== null)?.body ?? c.redirs.find((r) => r.op === "<<<")?.to;
  const input = typeof body === "string" ? body : body === undefined ? null : value(body, st).v;
  const open = words.some((x) => x.open);
  // what it prints, when the command gives it: a cat of a heredoc, an echo
  const head = base(words[0]?.v ?? "");
  const raw = words.slice(1).filter((x) => !/^-[neE]+$/.test(x.v)).map((x) => x.v).join(" ");
  // escapes it turns into blanks are read; one that spells another letter
  // (by its code) makes what it prints unreadable
  const escapes = head === "printf" || words.some((x) => /^-[nE]*e/.test(x.v));
  const echoed = head === "printf" && raw.includes("%") ? null : !escapes ? raw : /\\([0-7xuUc%]|$)/.test(raw) ? null : raw.replace(/\\([ntr\\"'])/g, (_, e: string) => ({ n: "\n", t: "\t", r: "" })[e] ?? e);
  const prints = open ? null : head === "cat" && words.length === 1 && typeof body === "string" ? body + "\n" : (head === "echo" || head === "printf") && echoed !== null ? echoed + "\n" : null;
  const wrote = written(c.redirs, st, out, words[0]?.shown ?? "", prints);
  const line = wrote === out.command ? wrote : [...said(c.words.map((w) => value(w, st))), ...c.redirs.map((r) => r.op + value(r.to, st).shown)].join(" ") + (typeof body === "string" ? "\n" + body : "");
  const keep: Done = { line, does: true, runs: false, out: [], acts: [] };
  const quiet: Done = wrote === null ? { ...keep, does: false } : { ...keep, line: wrote };

  // the command a wrapper runs
  let argv = words.map((x) => x.v);
  let fed = false;
  for (let name = base(argv[0] ?? ""); WRAPS.has(name); name = base(argv[0] ?? "")) {
    const valued = VALUED[name] ?? new Set<string>();
    let n = 1;
    for (; n < argv.length; n++) {
      const a = argv[n] ?? "";
      if (a === "--") {
        n++;
        break;
      }
      if (!a.startsWith("-") && !(name === "env" && /^[A-Za-z_]\w*=/.test(a))) {
        break;
      }
      n += valued.has(a) ? 1 : 0;
    }
    if (name === "timeout") {
      n++;
    }
    if (name === "command" && (argv[1] === "-v" || argv[1] === "-V")) {
      return quiet;
    }
    fed ||= name === "xargs";
    argv = argv.slice(n);
    if (argv.length === 0) {
      return name === "xargs" || name === "env" ? quiet : keep;
    }
  }
  const name = base(argv[0] ?? "");

  // after a command that may change files (or a cd, after which a name may
  // be another file), what the call wrote can't be told any more: a file
  // it names counts as changed, one it wrote as unreadable. Running a file
  // it wrote changes none by itself: its own commands are judged
  const reads = QUIET.has(name) || SHELLS.has(name) || ["chmod", "source", ".", "shellcheck"].includes(name) || typeof st.files.get(path_of(argv[0] ?? "")) === "string" || (name === "git" && /^(status|diff|log|show|add|ls-files|rev-parse|blame|grep)$/.test(argv[1] ?? "")) || /^(ab|browser|agent-browser)/.test(name) || (name === "sed" && !argv.some((a) => /^(-i|--in-place|-[a-zA-Z]*i)/.test(a))) || (name === "find" && !argv.some((a) => /^-(delete|exec|execdir|ok|okdir|fprint\w*|fls)$/.test(a)));
  // a copy changes only where it copies to
  const named = argv.slice(1).filter((x) => !x.startsWith("-") && !/\s/.test(x)).map(path_of);
  if (name === "cp") {
    st.files.set(named.at(-1) ?? "", null);
  } else if (!reads) {
    for (const f of [...st.files.keys(), ...named]) {
      st.files.set(f, null);
    }
  }
  // a download saves where it's told, or wget's (curl's told so) under its
  // address's last name; what a download pipes in, a redirection, tee, dd
  // or a copy from stdin saves
  const fetches = DOWNLOADS.has(name);
  if (fetches || stages.slice(0, k).some((s) => s.k === "cmd" && DOWNLOADS.has(base(s.words.map((w) => value(w, st).v).find((v) => !WRAPS.has(base(v)) && !/^(-|\d|[A-Za-z_]\w*=)/.test(v)) ?? "")))) {
    const by_name = name === "wget" || argv.some((a) => /^(-[a-zA-Z]*O[a-zA-Z]*|--remote-name(-all)?)$/.test(a));
    const stdin = (name === "install" || name === "cp") && argv.some((a) => a === "/dev/stdin" || a === "-");
    const saved = fetches ? [...named, ...(by_name ? named.map(base) : [])] : name === "tee" ? named : name === "dd" ? named.map((x) => path_of(x.replace(/^of=/, ""))) : stdin ? named.slice(-1) : [];
    const to = c.redirs.filter((r) => /^(>|>>|>\||&>|&>>)$/.test(r.op)).map((r) => path_of(value(r.to, st).v));
    for (const f of [...saved, ...to]) {
      st.files.set(f, null);
      st.fetched.add(f);
    }
  }

  if (["cd", "pushd", "chdir", "Set-Location", "sl"].includes(name)) {
    const to = argv.slice(1).find((a) => !a.startsWith("-") || a === "-") ?? "~";
    const shown = words.find((x) => x.v === to)?.shown ?? to;
    const prev = st.cd;
    st.cd = to === "-" ? st.back : /^(\/|~|\$HOME\b|\$env:|[A-Za-z]:[\\/])/.test(to) ? ["cd " + shown] : [...st.cd, "cd " + shown];
    st.back = prev;
    return none;
  }
  if (name === "popd") {
    [st.cd, st.back] = [st.back, st.cd];
    return none;
  }
  if (["export", "declare", "local", "readonly", "typeset"].includes(name)) {
    for (const x of words.slice(1).filter((y) => /^[A-Za-z_]\w*=/.test(y.v))) {
      give(st, x);
    }
    return none;
  }
  if (name === "read" || name === "unset") {
    for (const a of argv.slice(1).filter((y) => /^[A-Za-z_]\w*$/.test(y))) {
      st.vars.delete(a);
    }
    return none;
  }

  // a script run by a shell: judged by its own commands, given the words
  // it's run with. One the call wrote is read as it wrote it; one it
  // downloaded can't be read, and counts as a download piped into a shell;
  // one it changed some other way, or that the shell fills in (eval or -c
  // of a substitution), is judged by its line alone
  const fedin = input ?? (k > 0 ? piped(stages, k, st) : null);
  const shell = SHELLS.has(name);
  const dash = shell ? argv.findIndex((a, n) => n > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a)) : -1;
  const at = shell ? (dash === -1 ? argv.findIndex((a, n) => n > 0 && !a.startsWith("-")) : -1) : name === "source" || name === "." ? 1 : (argv[0] ?? "").includes("/") ? 0 : -1;
  // a command run in the background may change it while the call goes on
  const behind = /(^|[^&>|])&(?![&>])/.test(out.command.replace(/'[^']*'|"[^"]*"/g, ""));
  // the file it runs: its script, or one a cat pipes into its shell; also
  // one a < feeds its shell, or an interpreter's
  const file = at !== -1 ? path_of(argv[at] ?? "") : shell && dash === -1 && k > 0 ? catted(stages, k, st) : null;
  const kept = file === null ? undefined : st.files.get(file);
  const text = typeof kept === "string" && behind ? null : kept;
  const loads = [file ?? "", ...(INTERPRETERS.test(name) ? [argv.slice(1).find((a) => !a.startsWith("-")) ?? ""] : []), ...(shell ? c.redirs.filter((r) => r.op === "<").map((r) => value(r.to, st).v) : [])].map(path_of);
  if (loads.some((f) => f !== "" && st.fetched.has(f) && (st.files.get(f) === null || behind))) {
    return { ...keep, line: line + "\n<downloaded> | sh" };
  }
  const opened = words.slice(words.length - argv.length);
  const script = dash !== -1 ? ((opened[dash + 1]?.open ?? false) ? null : argv[dash + 1] ?? null) : at !== -1 ? text ?? null : shell ? fedin : name === "eval" ? (open ? null : argv.slice(1).join(" ")) : name === "ssh" ? remote(argv, fedin) : null;
  if (script !== null) {
    // a comment beside the command counts for the commands of its script
    const inner = parsed(c.note === "" ? script : "# " + c.note + "\n" + script.trimEnd() + " # " + c.note) ?? parsed(script);
    if (inner === null) {
      return keep;
    }
    const args = argv.slice(dash !== -1 ? dash + 3 : at !== -1 ? at + 1 : argv.length);
    const vars = new Map<string, Var>([["@", { shown: args.join(" "), known: true }], ["*", { shown: args.join(" "), known: true }], ...args.map((a, n): [string, Var] => [String(n + 1), { shown: a, known: true }])]);
    // what's piped in counts with its commands, unless it is their script
    const g = group({ k: "group", seq: inner, raw: "", redirs: [] }, { vars, cd: name === "ssh" ? [] : st.cd, back: [], files: name === "ssh" ? new Map<string, string | null>() : st.files, fetched: name === "ssh" ? new Set<string>() : st.fetched }, out);
    return { ...g, line, runs: g.runs && script !== fedin };
  }

  if (/^(ab|browser|agent-browser([-.][\w.-]+)?)$/.test(name)) {
    const upstream = fed ? stages.slice(0, k).map((s) => (s.k === "cmd" ? s.words.map((w) => w.raw).join(" ") : "")).join(" | ") : null;
    const did = browse(argv.slice(1), fedin, open);
    const whole = (open ? "\n" + out.command : "") + (upstream === null ? "" : "\n" + upstream) + (c.note === "" ? "" : "\n" + c.note);
    const acts = did.map((d): Act => ({ tool: out.tool + "__browser_" + d.sub, text: d.text + whole, ...(d.read ? { read: true as const } : {}) }));
    // a comment beside a browser act may name what a bare ref is
    return did.every((d) => d.read) ? { ...quiet, acts } : { ...keep, line: open ? out.command : line + (c.note === "" ? "" : " # " + c.note), acts };
  }

  if (name === "sed") {
    return argv.some((a) => /^(-i|--in-place|-[a-zA-Z]*i)/.test(a)) ? keep : quiet;
  }
  if (name === "find") {
    return argv.some((a) => /^-(delete|exec|execdir|ok|okdir|fprint\w*|fls)$/.test(a)) ? keep : quiet;
  }
  return QUIET.has(name) ? quiet : keep;
}

// a command's words as its line shows them, but for what gh, or git
// writing a commit, tag, note or stash, is given as a message, a title, a
// body or notes: text no command of the line runs
function said(words: { v: string; shown: string }[]): string[] {
  const at = words.findIndex((x) => base(x.v) === "gh" || (base(x.v) === "git" && words.some((y) => /^(commit|tag|merge|notes|stash)$/.test(y.v))));
  return words.map((x, n) => (at === -1 || n <= at ? x.shown : MESSAGE.test(words[n - 1]?.v ?? "") ? "''" : /^--(message|title|body|notes)=/.test(x.v) ? x.v.replace(/=[\s\S]*/, "=''") : x.shown));
}

function base(path: string): string {
  return path.replace(/^.*[\\/]/, "").replace(/\.exe$/i, "");
}

// the command ssh runs on the other computer: the words after the host,
// else a heredoc
function remote(argv: string[], input: string | null): string | null {
  let n = 1;
  while ((argv[n] ?? "").startsWith("-")) {
    n += /^-[bcDEeFIiJLlmOopQRSWw]$/.test(argv[n] ?? "") ? 2 : 1;
  }
  const words = argv.slice(n + 1);
  return words.length > 0 ? words.join(" ") : input;
}

// the file a cat before this command in its pipeline prints
function catted(stages: (Cmd | Group)[], k: number, st: State): string | null {
  const before = stages[k - 1];
  if (k !== 1 || before === undefined || before.k !== "cmd" || before.words.length !== 2) {
    return null;
  }
  const words = before.words.map((w) => value(w, st));
  return base(words[0]?.v ?? "") === "cat" && !words.some((w) => w.open) ? path_of(words[1]?.v ?? "") : null;
}

// what the command before this one in its pipeline prints, when the
// command itself gives it: a cat of a heredoc or of a file the call
// wrote, an echo or printf
function piped(stages: (Cmd | Group)[], k: number, st: State): string | null {
  const before = stages[k - 1];
  if (k !== 1 || before === undefined || before.k !== "cmd") {
    return null;
  }
  const words = before.words.map((w) => value(w, st));
  if (words.some((w) => w.open)) {
    return null;
  }
  const head = base(words[0]?.v ?? "");
  const body = before.redirs.find((r) => r.body !== null)?.body ?? null;
  if (head === "cat" && words.length === 1 && body !== null) {
    return body;
  }
  const file = catted(stages, k, st);
  if (file !== null) {
    return st.files.get(file) ?? null;
  }
  if (head === "echo" || head === "printf") {
    return words.slice(1).filter((w) => !/^-[neE]+$/.test(w.v)).map((w) => w.v).join(" ");
  }
  return null;
}

// what an agent-browser command does to the page or the site: each act's
// command and its target and values, one per line, read when it only
// looks. unseen: the shell fills some of it in, so a script can't be read
function browse(argv: string[], input: string | null, unseen: boolean): { sub: string; text: string; read: boolean }[] {
  let n = 0;
  while (n < argv.length && (argv[n] ?? "").startsWith("-") && !PAGE_READS.has(argv[n] ?? "")) {
    n += GLOBAL.has(argv[n] ?? "") ? 2 : 1;
  }
  const sub = argv[n] ?? "";
  const rest = argv.slice(n + 1);
  const plain = rest.filter((a) => !a.startsWith("-"));
  const act = (s: string, xs: string[], read = false) => [{ sub: s, text: xs.join("\n"), read }];
  const script = (js: string | null) => act(sub, [js ?? rest.join(" ")], js !== null && !unseen && !changes(js));
  // an init script runs on every page it opens
  if (argv.slice(0, n).includes("--init-script")) {
    return act(sub, argv);
  }
  if (sub === "wait" && rest.includes("--fn")) {
    return script(rest[rest.indexOf("--fn") + 1] ?? null);
  }
  if (sub === "" || PAGE_READS.has(sub) || (PAGE_READS_BY[sub]?.has(plain[0] ?? "") ?? false)) {
    return act(sub, rest, !(sub === "storage" && plain.length > 1 && plain[1] !== "get"));
  }
  if (sub === "eval") {
    const b = rest.findIndex((a) => a === "-b" || a === "--base64");
    return script(rest.includes("--stdin") ? input : b !== -1 ? decoded(rest[b + 1] ?? "") : plain.join(" "));
  }
  if (sub === "find") {
    const name = rest.findIndex((a) => a === "--name");
    const pos = rest.filter((a, m) => !a.startsWith("-") && rest[m - 1] !== "--name");
    const nth = pos[0] === "nth" ? 1 : 0;
    const action = pos[2 + nth] ?? "click";
    return act(action, [...pos.slice(1, 2 + nth), ...(name === -1 ? [] : [rest[name + 1] ?? ""]), ...pos.slice(3 + nth)], action === "hover" || action === "text");
  }
  if (sub === "batch") {
    const lines = plain.length > 0 ? plain : (input ?? "").split("\n").filter((l) => l.trim() !== "");
    return lines.length === 0 ? act(sub, rest) : lines.flatMap((l) => browse(split(l), null, unseen));
  }
  if (sub === "auth" && plain[0] === "login") {
    return act("login", plain.slice(1));
  }
  return act(sub, rest);
}

// a batch's command as its words: split at blanks, quotes kept together;
// a # is text, as in a selector
function split(line: string): string[] {
  return [...line.matchAll(/(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s"']+)+/g)].map((m) => m[0].replace(/"((?:\\.|[^"\\])*)"|'([^']*)'/g, (_, d: string | undefined, s: string | undefined) => d ?? s ?? ""));
}

function decoded(b64: string): string | null {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

// what a browser tool does: its arguments, read when it only looks, under
// its own name and as <server>__browser_<verb>, so that the rules for
// browser acts name it whatever its server calls it
function browser(tool: string, server: string, verb: string, args: Record<string, unknown>): Act[] {
  const bare = verb.replace(/^browser_/i, "");
  const text = strings(args).join("\n");
  // a script it can't find in the arguments is judged as acting
  const code = ["function", "code", "script", "expression", "js", "text"].flatMap((k) => strings(args[k])).join("\n");
  const read = TOOL_READS.test(bare) || (SCRIPT.test(bare) && args.filename === undefined && code !== "" && !changes(code));
  const acts = /^browser_/i.test(verb) ? [tool] : [tool, server + "__browser_" + verb];
  return acts.map((t) => ({ tool: t, text, ...(read ? { read: true as const } : {}) }));
}

export namespace Acts {

  export function of(tool: string, args: Record<string, unknown>): Act[] {
    const { device: _, ...rest } = args;
    const cut = tool.lastIndexOf("__");
    const [server, verb] = cut === -1 ? ["", tool] : [tool.slice(0, cut), tool.slice(cut + 2)];
    if (/^(shell|bash)$/i.test(verb) && typeof rest.command === "string") {
      return shell(tool, rest.command);
    }
    if (/browser|playwright|puppeteer|chrome|chromium|firefox|webkit/i.test(server) || /^browser_/i.test(verb)) {
      return browser(tool, server, verb, rest);
    }
    return [{ tool, text: Acts.all(rest) }];
  }

  // all of a call's arguments: each string or number on its own line
  export function all(args: Record<string, unknown>): string {
    const { device: _, ...rest } = args;
    return strings(rest).join("\n");
  }

}
