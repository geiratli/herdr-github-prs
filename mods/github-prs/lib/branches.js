// Impure: the GitHub Desktop-style picker's git work. Pick a repo from your git folders, pick a branch,
// and it opens as a Herdr space nested under the repo's (each branch in its own worktree).
import { exec, run, notify, spaces, panes, home, appHome, shared, setShared } from "herdr";
import { parseBranches, parseRepos, parseWorktrees, pullPlan, slugFromRemote, spaceCwd, spaceFor, worktreePath } from "./repo.js";
import { KEY_WORKTREES, currentLogin, prefs, rootsOf } from "./actions.js";
import { branchOf, leadTask, shipTask } from "./ship.js";

const MOD = "github-prs";
export const KEY_BRANCH_REQ = `${MOD}.branch-request`; // the picker asks the bar (which lives on) to open a branch

const git = async (cwd, args, timeout) => {
  const r = await exec("git", args, { cwd, timeout });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr || r.stdout || "").trim() };
};
const fail = (title, body) => notify({ title, body: String(body).slice(0, 400), level: "error", timeout: 20000 });

// Where to look for repos: the git folders set in ⚙ for this account, else ~/Documents/GitHub.
export const repoRoots = () => { const r = rootsOf(currentLogin()); return r.length ? r : [`${home()}/Documents/GitHub`]; };

export async function listRepos() {
  const r = await exec("sh", [`${appHome()}/mods/${MOD}/helpers/repos.sh`, ...repoRoots()], { timeout: 60000 });
  if (r.code !== 0) throw new Error((r.stderr || "listing repos failed").trim());
  return parseRepos(r.stdout);
}

async function worktreesOf(main) {
  const list = await git(main, ["worktree", "list", "--porcelain"]);
  if (!list.ok) throw new Error(list.err || "git worktree list failed");
  return parseWorktrees(list.out);
}

export async function listBranches(main) {
  const [refs, wts] = await Promise.all([
    git(main, ["for-each-ref", "--format=%(refname)%09%(committerdate:unix)%09%(upstream:track)", "refs/heads", "refs/remotes/origin"]),
    worktreesOf(main),
  ]);
  if (!refs.ok) throw new Error(refs.err || "git for-each-ref failed");
  return parseBranches(refs.out, wts, main);
}

// Like Desktop's "Fetch origin": updates the remote branches (and ahead/behind) without touching any checkout.
// False when the repo has no origin remote (nothing to fetch).
export async function fetchOrigin(main) {
  if (!(await git(main, ["remote", "get-url", "origin"])).ok) return false;
  const r = await git(main, ["fetch", "--prune", "origin"], 180_000);
  if (!r.ok) throw new Error(r.err || "git fetch failed");
  return true;
}

// Fetch, retrying once: the picker's own background fetch may still hold origin's ref locks.
// True: fetched; false: no origin; null: the fetch failed.
async function fetchFresh(main) {
  try { return await fetchOrigin(main); }
  catch { await new Promise((r) => exec("sleep", ["2"]).then(r, r)); return fetchOrigin(main).catch(() => null); }
}

// Fast-forward a checkout to its upstream when that loses nothing (clean, no local-only commits); else say why not.
async function pullLatest(path, label) {
  const up = await git(path, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]);
  if (!up.ok) return notify({ title: `${label}: not updated`, body: "The branch has no upstream to pull from.", level: "warning", timeout: 8000 });
  const counts = await git(path, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]);
  const [ahead, behind] = counts.out.split(/\s+/).map(Number);
  const status = await git(path, ["status", "--porcelain", "--untracked-files=no"]);
  const plan = pullPlan({ upstream: up.out, ahead, behind, dirty: status.out ? status.out.split("\n").length : 0 });
  if (!plan) return notify({ title: `${label}: already up to date`, level: "success", timeout: 4000 });
  if (plan !== "pull") return notify({ title: `${label}: not updated`, body: plan, level: "warning", timeout: 10000 });
  const r = await git(path, ["merge", "--ff-only", "@{upstream}"], 120_000);
  if (!r.ok) return fail(`${label}: pull failed`, r.err);
  notify({ title: `${label}: pulled ${behind} new commit${behind === 1 ? "" : "s"}`, level: "success", timeout: 5000 });
}

// The space showing a checkout, or a new one there. Unnamed, so Herdr names it after the folder and nests worktrees.
function show(path, all, focus = true) {
  const s = spaceFor(path, all, spaces(), panes());
  if (s) { if (focus) run("space.select", { id: s.id }); return; }
  run("space.new", { folder: path, ...(focus ? {} : { focus: false }) });
}

// Open `b` (from listBranches) of `repo` (from listRepos):
// - the branch the repo folder is on → the repo's own space
// - a branch with a worktree → that worktree's space
// - otherwise a new worktree (a branch only on origin gets a local branch tracking it) in a new space.
// Then it fetches origin, so the chip's ↓N shows what there is to pull; it never pulls on its own
// (an agent may be working in that checkout).
// The repo's own space is opened first so the branch nests under it.
export async function openBranch(repo, b) {
  const label = `${repo.name} · ${b.name}`;
  try {
    let wts = await worktreesOf(repo.path);
    const all = () => wts.map((w) => w.path);
    let at = b.current ? repo.path : wts.find((w) => w.branch === b.name)?.path;
    if (!at) {
      at = worktreePath(home(), repo.name, b.name, prefs().worktreeDir);
      notify({ title: `Checking out ${label}`, body: at, level: "info", timeout: 5000 });
      const add = b.local
        ? ["worktree", "add", at, b.name]
        : ["worktree", "add", "--track", "-b", b.name, at, `origin/${b.name}`];
      const r = await git(repo.path, add, 600_000);
      if (!r.ok) return fail(`Can't check out ${label}`, r.err);
      wts = await worktreesOf(repo.path).catch(() => [...wts, { path: at, branch: b.name }]);
    }
    // The space first, so the click feels instant; then what's new on origin.
    if (at !== repo.path) show(repo.path, all(), false);
    show(at, all());
    if ((await fetchFresh(repo.path)) === null) notify({ title: `${label}: couldn't fetch origin`, body: "Opened as it is locally.", level: "warning", timeout: 8000 });
  } catch (e) {
    fail(`Can't open ${label}`, e?.message ?? e);
  }
}

// ---------- ship a Jira ticket ----------

export const KEY_SHIPS = `${MOD}.ships`; // ticket key → { path, branch, slug }: checkouts made for a ticket that has no PR yet;
// or { path, lead: true, at, subs: { sub-task key: branch } }: the folder of the lead agent on a ticket with sub-tasks
export const ships = () => shared(KEY_SHIPS) ?? {};

// A new branch and worktree for the ticket, from origin's default branch, and `agent` in it with shipTask. `reviewer`: the
// agent that reviews its PR. The base must be fresh, so without a fetch it stops. True once the agent is started.
export async function shipTicket(ticket, repo, agent, reviewer) {
  const label = `${ticket.key} in ${repo.name}`;
  try {
    notify({ title: `Starting ${label}`, body: "Getting the latest from origin and making a worktree.", level: "info", timeout: 5000 });
    const fetched = await fetchFresh(repo.path);
    if (!fetched) return void fail(`Can't ship ${label}`, fetched === false ? "The repo has no origin remote, so there is nowhere for a PR." : "Couldn't fetch origin.");
    const head = () => git(repo.path, ["rev-parse", "--abbrev-ref", "origin/HEAD"]);
    let base = await head();
    if (!base.ok) { await git(repo.path, ["remote", "set-head", "origin", "--auto"], 60_000); base = await head(); }
    if (!base.ok) return void fail(`Can't ship ${label}`, "Couldn't tell origin's default branch.");
    const branch = branchOf(ticket);
    const path = worktreePath(home(), repo.name, branch, prefs().worktreeDir);
    const add = await git(repo.path, ["worktree", "add", "--no-track", "-b", branch, path, base.out], 600_000);
    if (!add.ok) return void fail(`Can't ship ${label}`, add.err); // an earlier try's branch is kept, never reused or reset
    setShared(KEY_SHIPS, { ...ships(), [ticket.key]: { path, branch, slug: repo.slug } });
    run("space.new", { folder: path, argv: agent.run, task: shipTask({ ticket, repo: repo.name, branch, base: base.out, path, ask: prefs().shipAsk, reviewer: reviewer.run, login: prefs().account }) });
    return true;
  } catch (e) {
    fail(`Can't ship ${label}`, e?.message ?? e);
  }
}

// A lead agent for a ticket with sub-tasks, in a folder of its own: it makes the worktrees and starts an agent per repo.
export async function shipStory(ticket, subs, agent, reviewer) {
  try {
    const repos = await listRepos();
    if (!repos.length) return void fail(`Can't ship ${ticket.key}`, "No repos found. Set your git folders in ⚙.");
    const dir = prefs().worktreeDir;
    const path = worktreePath(home(), "stories", branchOf(ticket), dir);
    const made = await exec("mkdir", ["-p", path]);
    if (made.code !== 0) return void fail(`Can't ship ${ticket.key}`, made.stderr);
    setShared(KEY_SHIPS, { ...ships(), [ticket.key]: { path, lead: true, at: Date.now(), subs: Object.fromEntries(subs.map((s) => [s.key, branchOf(s)])) } });
    run("space.new", { folder: path, argv: agent.run, task: leadTask({ ticket, subs, repos, trees: worktreePath(home(), "r", "b", dir).slice(0, -4), path, ask: prefs().shipAsk, builder: agent.run, reviewer: reviewer.run, login: prefs().account }) });
  } catch (e) {
    fail(`Can't ship ${ticket.key}`, e?.message ?? e);
  }
}

// The folder of the agent on a ticket: its own checkout, or its lead's when it is a sub-task a lead took on.
export const shipPath = (key) => (ships()[key] ?? Object.values(ships()).find((s) => s.lead && s.subs[key]))?.path;

// The agent in a checkout, as its pane, or undefined. Its reviewer has no pane.
export const agentIn = (path) => panes().find((p) => (p.status || p.program?.agent) && p.cwd && (p.cwd === path || p.cwd.startsWith(path + "/")));

export function showCheckout(path) {
  const agent = agentIn(path);
  if (agent) run("agent.focus", { terminal: agent.terminal }); else show(path, [path]);
}

// Forget a ticket's checkout when it is gone, or when its PR is listed: from then on it is a PR's worktree, so it is
// offered for cleanup once that PR is merged or closed (lib/actions.js finishedWorktrees).
// A lead is forgotten when its space is closed; the worktrees its agents made count as their PRs' from the start.
export async function tidyShips(prs) {
  for (const [key, s] of Object.entries(ships())) {
    if (s.lead) {
      await trackPrs(prs.filter((p) => Object.values(s.subs).includes(p.headRef)));
      const seen = panes().filter((p) => p.cwd);
      const starting = !seen.length || Date.now() - s.at < 60000; // Herdr, or the lead's space
      if (!starting && !seen.some((p) => p.cwd === s.path || p.cwd.startsWith(s.path + "/"))) forgetShip(key);
      continue;
    }
    const pr = prs.find((p) => p.headRef === s.branch && p.repo.toLowerCase() === s.slug);
    if (!pr && (await exec("sh", ["-c", '[ -d "$1" ]', "_", s.path])).code === 0) continue;
    if (pr) track(s.path, pr);
    forgetShip(key);
  }
}

const track = (path, pr) => setShared(KEY_WORKTREES, { ...(shared(KEY_WORKTREES) ?? {}), [path]: { slug: pr.repo, number: pr.number, url: pr.url, label: `${pr.repo.split("/").pop()}#${pr.number}` } });

const forgetShip = (key) => { const { [key]: _gone, ...rest } = ships(); setShared(KEY_SHIPS, rest); };

// A PR's worktree, asked of git, as a lead's agent made it. Only a linked one: the repo's own checkout is never offered for cleanup.
async function trackPrs(prs) {
  const known = new Set(Object.values(shared(KEY_WORKTREES) ?? {}).map((w) => w.url));
  const left = prs.filter((p) => !known.has(p.url));
  if (!left.length) return;
  const repos = await listRepos().catch(() => []);
  for (const pr of left) for (const repo of repos.filter((r) => r.slug === pr.repo.toLowerCase())) {
    const at = (await worktreesOf(repo.path).catch(() => [])).find((w) => w.branch === pr.headRef && w.path !== repo.path);
    if (at) track(at.path, pr);
  }
}

// ---------- pull the shown space ----------

// The shown space's checkout and how far it is from its upstream, from local refs (no fetch):
// { path, label, ahead, behind }, or null when the space isn't a git checkout on this machine.
export async function shownCheckout() {
  const s = spaces().find((x) => x.active);
  const cwd = s && !s.machine ? spaceCwd(s, panes()) : "";
  if (!cwd) return null;
  try {
    const [top, common, branch, counts, origin] = await Promise.all([
      git(cwd, ["rev-parse", "--show-toplevel"]),
      git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
      git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]),
      git(cwd, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]),
      git(cwd, ["remote", "get-url", "origin"]),
    ]);
    if (!top.ok) return null;
    const repo = common.ok ? common.out.replace(/\/\.git$/, "").split("/").pop() : top.out.split("/").pop();
    const [ahead = 0, behind = 0] = counts.ok ? counts.out.split(/\s+/).map(Number) : [];
    // slug and branch: which listed PR this checkout is (lib/search.js startKey)
    return { path: top.out, label: `${repo} · ${branch.ok ? branch.out : "detached"}`, ahead, behind,
      slug: origin.ok ? slugFromRemote(origin.out) : null, branch: branch.ok ? branch.out : null };
  } catch {
    return null;
  }
}

// The chip's ↓N: fetch origin (if there is one), then fast-forward the checkout when that's safe;
// a notification says how it went.
export async function pullCheckout(c) {
  if ((await fetchFresh(c.path)) === null) return notify({ title: `${c.label}: couldn't fetch origin`, level: "warning", timeout: 8000 });
  await pullLatest(c.path, c.label);
}
