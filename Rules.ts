// Rules
// =====
// Which tool calls ask the owner first (Gate): a rule names tools by glob
// and, if any, a regular expression that what the call does must match:
// its acts, not what it only reads (Acts), or, for a rule that reads, all
// its arguments. Free of the server's modules, so Settings in the browser
// reads them too.

import { Acts, REPO } from "./Acts.ts";
import { rec } from "./Json.ts";

export type Rule = { what: string; tools: string; args: string; reads?: true };

export const SCRATCH = "<scratch>";

const RULES = 50;
const TEXT  = 2000;

const BROWSER = "*__*browser*, *__*navigate*, *__*click*, *__*fill*, *__*type*, *__*press*, *__*submit*, *__*form*";
const ACTS    = BROWSER + ", !*__*navigate*, !*__*snapshot*, !*__*screenshot*";
const READS   = "!*__get*, !*__*_get*, !*__list*, !*__*_list*, !*__read*, !*__*_read*, !*__search*, !*__*_search*, !*__fetch*, !*__*_fetch*";

// a comment tool of a social network, a publication or a chat: a post or
// a message, where one of a code host or a tracker isn't
const SOCIAL  = ["facebook", "instagram", "linkedin", "reddit", "youtube", "tiktok", "twitter", "x", "bluesky", "mastodon", "threads", "hackernews", "producthunt", "medium", "substack", "devto", "slack", "discord", "telegram", "whatsapp", "teams"].map((s) => "mcp__" + s + "__*comment*, *_" + s + "__*comment*").join(", ") + ", " + READS;

// what a browser act is aimed at or fills in, in English and Portuguese:
// a send or post button's whole label, as a line or a quoted value (not
// a request's method); buy words anywhere. Bun's String.raw escapes
// letters past ASCII, so those are in plain strings
const LABEL = (names: string) => String.raw`(^|\n|(?<!\bmethod\s*[:=]\s*)["'=>])\s*((the|o)\s+)?(` + names + String.raw`)\s*(button|` + "botão|botao" + String.raw`)?\s*($|\n|["'\]<])`;
const SENDS = LABEL(String.raw`send|send now|send(\s+(the|a|this))?\s+(message|email|reply)|reply|reply all|forward|enviar|enviar agora|enviar(\s+a)?\s+mensagem|responder|responder a todos|encaminhar`);
const POSTS = LABEL(String.raw`post|post now|publish|publish now|tweet|postar|publicar|publicar agora`);
const PAYS  = String.raw`(?<!\bgit\s+)checkout|check[ _-]out\b|place[ _-](your[ _-])?order|\bbuy\b|\bpay\b|buy[ _-]now|pay[ _-]now|purchase|payment|card[ _-]?number|\bcvc\b|\bcvv\b|complete[ _-](your[ _-])?(order|purchase)|confirm[ _-](your[ _-])?(order|purchase|payment)|finalizar[ _-]((a|o)[ _-])?(compra|pedido)|\bcomprar\b|fechar[ _-]pedido|fazer[ _-]pedido|concluir[ _-]((a|o)[ _-])?(compra|pedido)|ir[ _-]para[ _-]o[ _-]pagamento|\bpagar\b|confirmar[ _-]((a|o)[ _-])?(compra|pedido|pagamento)|` + "n[uú]mero[ _-]do[ _-]cart[aã]o|c[oó]digo[ _-]de[ _-]seguran[cç]a";

const HOME = String.raw`(~|\$HOME|\$\{HOME\}|/home/[^/\s"']+|/Users/[^/\s"']+|/root)`;

// a folder of projects: one folder under home (two in a hidden one), not
// one of credentials, settings or an app's data, nor climbing out of it;
// a project is a folder in it (a cd may go into one), and a path in a
// project is one in such a folder
const PROJECTS = String.raw`(?![^\s;&|]*\.\.)` + HOME + String.raw`/((?!\.|(Library|snap)(?=$|[/\s"']))[^/\s"';&|*?[{]+|(?!\.(ssh|gnupg|aws|config|local|montroop|mozilla|kube|docker|password-store|var|pki|thunderbird|claude|codex)(?=$|[/\s"']))\.[^/\s"';&|*?[{]+/[^/\s"';&|*?[{]+)`;
const PROJECT  = PROJECTS + String.raw`/[^/\s"';&|*?[{]`;
const IN_PROJECT = PROJECTS + String.raw`/[^/\s"';&|*?[{]+/[^/\s"';&|]`;

// the temporary folders and the cache folder
const TEMP    = String.raw`(/tmp|/var/tmp|` + HOME + String.raw`/\.cache)`;
const FREE    = new RegExp("^(<scratch>|" + TEMP + ")(?=/|$)");

// a path that starts outside a project, the scratch folder, the temporary
// folders and the cache folder, or climbs with .. (past a link, any may
// lead out)
const CLIMBS  = String.raw`\.\.(?=$|[\s/"';&|)])`;
const OUTSIDE = String.raw`(?!<scratch>|/dev/(null|stdout|stderr)\b|` + TEMP + String.raw`(?=$|[\s/"';&|)])(?![^\s;&|]*/\.\.)|` + IN_PROJECT + String.raw`)(/|~|` + CLIMBS + String.raw`|\.\/` + CLIMBS + String.raw`|[^\s/;&|"'<>]+(/[^\s;&|"'<>]*)?/` + CLIMBS + String.raw`|\$HOME|\$\{HOME\}|\$env:|[A-Za-z]:[\\/])`;

// where a command's name stands after another on its line (NEXT): after a
// pipe, a list's operator, a bracket or backtick, a keyword or !, a
// wrapper (and its options) or find's -exec, or opening a quote, as a
// script to run; past the variables it's given and the folder it's in.
// CMD also at a line's start
const AFTER   = String.raw`[;&|(){}\x60]\s*|[\s(=]["']\s*|\b(then|do|else|if|elif|while|until)\s+|!\s+|\b(sudo|doas|pkexec|run0|systemd-run|env|nohup|time|exec|command|builtin|nice|ionice|timeout|stdbuf|watch|strace|xargs|parallel|setsid|unbuffer|npx|bunx|chronic|flock|busybox|unshare)\b[^\n;&|]*?\s|\s-(exec|execdir|ok|okdir)\s+`;
const GIVEN   = String.raw`[ \t]*([A-Za-z_]\w*=("[^"\n]*"|'[^'\n]*'|(\\\s|\S)*)[ \t]+)*(\S*/)?`;
const CMD     = String.raw`(^|\n|` + AFTER + ")" + GIVEN;
const NEXT    = "(" + AFTER + ")" + GIVEN;
const DELETES = String.raw`(rm|rmdir|unlink|shred|trash-put|rimraf|Remove-Item|del)`;

// a database's client, and what in it deletes data. A test or scratch
// database, as the client's words before its quoted ones name it: in the
// scratch folder or /tmp, in memory, named for tests, on this computer by
// its host; or a file of the project, when no cd led out of the projects
// and the scratch folder
const DB      = String.raw`\b(psql|pgcli|sqlite3?|mysql|mariadb|duckdb|mongosh|mongo|redis-cli|clickhouse(-client)?|sqlcmd|cockroach)\b`;
const WIPES   = String.raw`\b(drop\s+(table|database|schema|collection)|truncate(\s+table)?\s+["'\x60]?\w+|delete\s+from|flushall|flushdb|dropDatabase)\b|\.(drop\s*\(\s*\)|deleteMany\s*\()`;
const TEST_DB = DB + String.raw`((\s+[^\s"']+)*?(?<!\s(-[Uuh]|--user(name)?|--host))(\s+["']?(\w+://[^\s"'/]*/)?|[=/])((<scratch>|/tmp)/[^\s"']*\.(db|sqlite\d?|duckdb)\b|:memory:|\w*_test\b|test_\w)|(\s+[^\s"']+)*?(\s(-h|--host)[\s=]+|\s["']?\w+://([^\s"'/@]*@)?)(localhost|127\.0\.0\.1)(?=[\s"':/]|$))`;
const PROJECT_DB = String.raw`((?!\b(cd|pushd)\s+["']?(?!` + PROJECT + ")" + OUTSIDE + String.raw`)[^\n])*?\bsqlite3?(\s+-[^\s"']+)*\s+["']?(?![/~$<-]|\.\.)[\w.]`;

export const ASK: Rule[] = [
  { what: "Send a message, email or post as you", tools: "*__*send*, *__*reply*, *__*forward*, *__post, *__post_*, *__*_post, *__*_post_*, *__*postmessage*, *__*add_message*, *__*create_message*, *__*messages_create*, *__*publish*, *__*tweet*, !*__*create*draft*, !*__*update*draft*, !*__*save*draft*, !*__*browser_forward, !*__*navigate_forward, !*__*port_forward*, !*__*send_keys*, !*__send_to_user, !*__*http_*, !*__*comment*, !*__*deploy*, !*__t3_*, " + READS, args: "" },
  { what: "Send a message, email or post as you", tools: SOCIAL, args: "" },
  { what: "Send a message, email or post as you", tools: ACTS, args: SENDS },
  { what: "Send a message, email or post as you", tools: ACTS + ", !*__*type*, !*__*fill*, !*__*select*", args: POSTS },
  { what: "Send a message, email or post as you", tools: "shell", args: String.raw`\b(sendmail|mutt|msmtp|swaks)\b|\bmailx?\s+(-s\b|(-\S+\s+)*[\w.+-]+@)|\bcurl\b[^\n]*(hooks\.slack\.com/|slack\.com/api/chat\.postMessage|discord(app)?\.com/api/webhooks/|api\.telegram\.org/bot\S*/send)` },
  { what: "Pay or buy something", tools: "*__pay*, *__*_pay*, *__*payment*, *__*purchase*, *__*checkout*, *__buy*, *__*_buy*, *__order*, *__*_order*, *__*charge*, *__*transfer*, !*__*git_checkout*, !*__t3_*, " + READS, args: "" },
  { what: "Pay or buy something", tools: ACTS, args: PAYS },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: CMD + DELETES + String.raw`\b[^;&|\n]*[ \t]["']?` + OUTSIDE },
  { what: "Delete a git repository or a folder that holds one", tools: "shell", args: CMD + "(" + DELETES + String.raw`|find)\b[^;&|\n]*[ \t]["']?` + REPO + String.raw`(?=$|[\s"';&|)])` },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: String.raw`\b(cd|pushd|Set-Location)\s+["']?(?!` + PROJECT + ")" + OUTSIDE + String.raw`[^\n]*?` + NEXT + DELETES + String.raw`\b[^;&|\n]*[ \t]["']?(?!<scratch>|[-/~]|\$HOME|\$env:|[A-Za-z]:[\\/])[^\s;&|]` },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: String.raw`\bfind\s+["']?(?!` + PROJECT + String.raw`[^\n;&|]*?\s-(i?name|type|i?path|i?regex|mindepth|newer|mtime|mmin|size)\b)` + OUTSIDE + String.raw`[^\n]*\s(-delete\b|-(exec|execdir|ok|okdir)\s+((\S*/)?(rm|rmdir|unlink|shred|trash-put)\b|(\S*/)?(ba|z|da|k)?sh\s+-c\s+["'][^"'\n]*\b(rm|rmdir|unlink|shred)\b))|\b(gh|glab)\s+repo\s+delete\b|\bgh\s+api\b(?=[^\n;&|]*\s(-X|--method)[\s=]*DELETE\b)[^\n;&|]*\srepos/[^/\s]+/[^/\s]+["']?(\s|$)|\b(terraform|tofu)\s+(destroy|apply\b[^\n;&|]*\s-destroy)\b|\bpulumi\s+destroy\b|\baws\s+s3\s+(rb\b|rm\b[^\n;&|]*\s--recursive)|\b(gsutil\s+(-m\s+)?rm|gcloud\s+storage\s+rm)\b[^\n;&|]*\s(-r|--recursive)\b|\baz\s+group\s+delete\b|\bkubectl\s+delete\s+(namespace|ns|pvc?|persistentvolume(claim)?s?)\b|\b(docker|podman)\s+(volume\s+(rm|prune)|system\s+prune\b[^\n;&|]*\s--volumes)\b|\b(docker[\s-]compose|podman[\s-]compose)\s+down\b[^\n;&|]*\s(-v|--volumes)\b` },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: String.raw`(^|\n)(?=[^\n]*[\s"'=(]((?<!\b(cd|pushd|Set-Location)\s+["']?)|(?!` + PROJECT + "))" + OUTSIDE + String.raw`)[^\n]*\bxargs\b[^\n|;&]*\b(rm|rmdir|unlink|shred|trash-put)\b|\b(unlink|rmtree|rm_rf)\s*\(?\s*(glob\s*\(\s*|[\w.]+\s*\(\s*)?["'\x60]` + OUTSIDE + String.raw`|\b(unlinkSync|rmdir|rmdirSync|removedirs|os\.remove|rmSync|rm|rm_r)\s*\(\s*([\w.]+\s*\(\s*)?["'\x60]` + OUTSIDE + String.raw`|\bPath(\.home\(\)|\s*\(\s*["']` + OUTSIDE + String.raw`)[^\n]*?\.\s*(unlink|rmdir)\s*\(` },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: CMD + String.raw`rsync\b(?=[^\n;&|]*\s--del(ete[\w-]*)?\b)[^\n;&|]*\s["']?(` + OUTSIDE + String.raw`|[\w.-]+(@[\w.-]+)?:)[^\s;&|]*["']?(\s+-\S+)*(\s+\d*[<>](?!scratch>)\S*)*\s*($|\n|[;&|])|` + CMD + String.raw`truncate\b[^\n;&|]*\s["']?` + OUTSIDE + "|" + CMD + String.raw`dd\b[^\n;&|]*\bof=["']?` + OUTSIDE + "|" + CMD + String.raw`cp\b[^\n;&|]*\s/dev/null\s+["']?` + OUTSIDE + "|" + CMD + String.raw`(:|true)\s*>>?\s*["']?` + OUTSIDE },
  { what: "Delete files or data outside a project or the scratch folder", tools: "*__*delete*, *__*remove_file*, *__*remove_dir*, *__*remove_folder*, *__*remove_path*, *__*trash*, *__*destroy*, *__*drop*, *__*purge*, *__*erase*, *__*wipe*, !*__*dropdown*, !*__*delete*branch*, !*__github__delete_file, !*__*scheduled_task*, !*__t3_*, " + READS, args: String.raw`(^|\n)(?!<scratch>|` + TEMP + String.raw`(?=/|$)(?![^\n]*/\.\.)|` + IN_PROJECT + String.raw`(?![^\n]*/\.\.))` },
  { what: "Delete database data", tools: "shell", args: String.raw`(^|\n)(?=[^\n]*` + DB + String.raw`)(?![^\n]*` + TEST_DB + String.raw`)(?![^\n]*\bPGHOST=["']?(localhost|127\.0\.0\.1)(?=[\s"'])(?![^\n]*\s(-h|--host)[\s=]))(?!` + PROJECT_DB + String.raw`)[\s\S]*?(` + WIPES + ")|" + CMD + String.raw`(dropdb|mysqladmin\b[^\n;&|]*\sdrop)\b(?![^\n;&|]*(\w_test\b|\btest_\w|\s(-h|--host)[\s=]+(localhost|127\.0\.0\.1)(?=[\s"':/;&|]|$)))((?<!\bPGHOST=["']?(localhost|127\.0\.0\.1)["']?\s+([A-Za-z_]\w*=\S*\s+)*(dropdb|mysqladmin\b[^\n;&|]*\sdrop))|(?=[^\n;&|]*\s(-h|--host)[\s=]))` },
  { what: "Delete database data", tools: "*__*sql*, *__*query*", args: WIPES },
  { what: "Force push to a main branch", tools: "shell", args: CMD + String.raw`git\s+(-[Cc]\s+("[^"\n]*"|'[^'\n]*'|\S+)\s+|--[\w-]+(=\S+)?\s+)*push\b((?=[^\n|;&]*\s(--force(-with-lease)?(?![\w-])|--delete\b|-[a-zA-Z]*[fd][a-zA-Z]*\b|[+:]))(?=[^\n|;&]*([\s+:]["']?(refs/heads/)?(main|master|staging)(?=$|[\s;&|)"'\x60])|\s--all\b|refs/heads/\*))|[^\n|;&]*\s--mirror\b)|\bgh\s+api\b(?=[^\n;&|]*\s(-X|--method)[\s=]*DELETE\b)[^\n;&|]*git/refs/heads/(main|master|staging)\b` },
];

export namespace Rules {

  // the rules config.json gives, or why they can't be read; none given: ASK
  export function read(x: unknown): Rule[] | string {
    if (x === undefined || x === null) {
      return ASK;
    }
    if (!Array.isArray(x) || x.length > RULES) {
      return "Give a list of up to " + RULES + " rules";
    }
    const out: Rule[] = [];
    for (const [k, r] of x.entries()) {
      const [what, tools, args, reads] = rec(r) ? [r.what, r.tools, r.args ?? "", r.reads === undefined ? false : r.reads] : [];
      const line = (t: unknown): t is string => typeof t === "string" && t.length <= TEXT && !/[\x00-\x1f\x7f]/.test(t);
      if (!line(what) || what.trim() === "" || !line(tools) || globs(tools).length === 0 || !line(args)) {
        return "Rule " + (k + 1) + " needs what it is, the tools it's for, and the arguments, if any, on one line each";
      }
      if (typeof reads !== "boolean") {
        return "Rule " + (k + 1) + "'s reads is true or false";
      }
      const why = bad(args);
      if (why !== null) {
        return "Rule " + (k + 1) + "'s arguments are no regular expression: " + why;
      }
      out.push({ what: what.trim(), tools: tools.trim(), args: args.trim(), ...(reads && args.trim() !== "" ? { reads: true as const } : {}) });
    }
    return out;
  }

  function bad(args: string): string | null {
    try {
      new RegExp(args, "i");
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }

  function globs(tools: string): string[] {
    return tools.split(",").map((g) => g.trim()).filter((g) => g !== "" && g !== "!");
  }

  function glob(pattern: string, name: string): boolean {
    const re = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
    return new RegExp("^" + re + "$", "i").test(name);
  }

  function named(tools: string, name: string): boolean {
    const all = globs(tools);
    const [no, yes] = [all.filter((g) => g.startsWith("!")).map((g) => g.slice(1)), all.filter((g) => !g.startsWith("!"))];
    return yes.some((g) => glob(g, name)) && !no.some((g) => glob(g, name));
  }

  // an act's text as a rule's regular expression reads it: the device's
  // scratch dir (also from ~) as <scratch>, but not a dir that only starts
  // like it, nor in a value that climbs out of it with /..
  function seen(text: string, scratch: string | null): string {
    if (scratch === null || scratch === "") {
      return text;
    }
    const dir = scratch.replace(/[\\/]+$/, "");
    const home = dir.replace(/^(\/home\/[^/]+|\/Users\/[^/]+|\/root|[A-Za-z]:\\Users\\[^\\]+)(?=[\\/])/, "~");
    const inside = (d: string) => new RegExp(d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + String.raw`(?=$|\n|[\\/"']|\s*[;&|)]+(\s|$))(?![^\n]*[\\/]\.\.([\\/\s"']|$))`, "g");
    return [...new Set([dir, dir.replace(/\\/g, "/"), home, home.replace(/\\/g, "/")])].reduce((t, d) => t.replace(inside(d), SCRATCH), text);
  }

  // the folders a call deletes with all in them (Acts.felled), but for
  // those in the scratch folder, the temporary folders or the cache folder:
  // the ones the device is asked whether they are, or hold, a repository
  export function felled(tool: string, args: Record<string, unknown>, scratch: string | null): string[] {
    return Acts.felled(tool, args).filter((p) => !FREE.test(seen(p, scratch)));
  }

  // the first rule that names the call's tool, or one an act of it stands
  // for, and, if it has arguments, an act of that tool they match (a rule
  // that reads: also what only looks, and all of the call's own arguments);
  // repos: the folders it deletes whole that are, or hold, a repository
  export function match(rules: Rule[], tool: string, args: Record<string, unknown>, scratch: string | null, repos: string[] = []): Rule | null {
    const acts = Acts.of(tool, args, new Set(repos)).map((a) => ({ ...a, text: seen(a.text, scratch) }));
    const done = acts.filter((a) => a.read !== true);
    const all = [{ tool, text: seen(Acts.all(args), scratch) }, ...acts];
    const tools = [tool, ...acts.map((a) => a.tool)];
    return rules.find((r) => (r.args === "" ? tools.some((t) => named(r.tools, t)) : (r.reads === true ? all : done).some((a) => named(r.tools, a.tool) && new RegExp(r.args, "i").test(a.text)))) ?? null;
  }

  // the rule a call matches; one that no rule names and deletes folders
  // whole is matched again with those of them that are, or hold, a
  // repository, as find says
  export async function checked(rules: Rule[], tool: string, args: Record<string, unknown>, scratch: string | null, find: (felled: string[]) => string[] | Promise<string[]>): Promise<Rule | null> {
    const rule = Rules.match(rules, tool, args, scratch);
    const felled = rule === null ? Rules.felled(tool, args, scratch) : [];
    return felled.length === 0 ? rule : Rules.match(rules, tool, args, scratch, await find(felled));
  }

  // the rule a call of Montroop's tools matches (checked), its arguments
  // read with the scratch folder of the device it runs on (device: the
  // tool's own, else the one its arguments name), find asked of that
  // device (null: none named); search asks no one
  export function montroop(rules: Rule[], tool: string, args: Record<string, unknown>, device: string | null, scratch: Record<string, string>, find: (on: string | null, felled: string[]) => string[] | Promise<string[]>): Promise<Rule | null> {
    const on = device ?? (typeof args.device === "string" ? args.device : null);
    return tool === "search" ? Promise.resolve(null) : Rules.checked(rules, tool, args, on === null ? null : scratch[on] ?? null, (felled) => find(on, felled));
  }

}
