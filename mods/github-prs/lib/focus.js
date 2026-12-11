// Pure: what each row adds so you can see where to spend your time: the base branch, open review threads,
// reviewers and their verdicts, and for a review you were asked for, its author, size, risk label and age.
//
// The four searches (helpers/prs.sh) stay light: they only gained each PR's `id`. These details come from one
// more query by id (detailsQuery), because asking for them inside the searches cost 54 points per search
// (216 per refresh, ~4,300 of the 5,000 an hour at a 3-minute refresh), while 18 PRs by id cost 10 (measured 2026-12-10).
// No details (the query failed or hasn't answered yet) leaves every row exactly as before: `withFocus` adds nothing.

// Ids per query. 18 cost 10 points, so 50 cost about 28; GitHub's limit is 100. Smaller asks also stay clear of
// the ~10 s gateway timeout that turned one big search into HTTP 502 (see helpers/prs.sh).
export const DETAIL_CHUNK = 50;

export const chunks = (list, n = DETAIL_CHUNK) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// One query for up to DETAIL_CHUNK PR ids. `viewer` says who "you" are, for whose turn a thread is.
// Ids are GitHub node ids (letters, digits, _ and -), so JSON quoting is enough to put them in the query.
// mergeStateStatus, viewerCanUpdateBranch and mergeable cost no points (12 PRs: the same cost with or without them, measured 2026-12-10).
export const detailsQuery = (ids) => `{ viewer { login } nodes(ids: ${JSON.stringify(ids)}) { ... on PullRequest { id baseRefName createdAt additions deletions author { login }
  mergeStateStatus viewerCanUpdateBranch mergeable
  labels(first: 10) { nodes { name } }
  reviewRequests(first: 20) { nodes { requestedReviewer { __typename ... on User { login } ... on Team { slug organization { login } } ... on Mannequin { login } } } }
  latestReviews(first: 20) { nodes { author { __typename login } state } }
  reviewThreads(first: 50) { nodes { isResolved comments(last: 1) { nodes { author { __typename login } url } } } } } } }`;

// The replies of one refresh's detail queries → { me, byId }. Empty or failed parts are skipped.
export const parseDetails = (replies) => {
  const byId = {};
  let me = null;
  for (const r of replies) {
    me ??= r?.data?.viewer?.login ?? null;
    for (const n of r?.data?.nodes ?? []) if (n?.id) byId[n.id] = n;
  }
  return { me, byId };
};

// A verdict per reviewer, drawn as a badge on the avatar. DISMISSED is an approval or change request someone took back.
const VERDICTS = new Set(["APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED"]);
const RANK = { CHANGES_REQUESTED: 0, APPROVED: 1, PENDING: 2, COMMENTED: 3, DISMISSED: 4 }; // the most telling avatars first

// People asked to review and people who reviewed, one entry each. A pending request wins, because it is the current ask:
// the earlier verdict stays as `was`. Bots (they show as open threads instead), the PR's author, a draft review of
// your own (state PENDING) and empty nodes are left out. A team is named "org/slug", as `gh pr edit --add-reviewer` takes it.
export const reviewersOf = (d) => {
  const out = new Map();
  for (const r of d?.latestReviews?.nodes ?? []) {
    const a = r?.author;
    if (!a?.login || a.__typename === "Bot" || a.login === d.author?.login || !VERDICTS.has(r.state)) continue;
    out.set(a.login, { login: a.login, team: false, state: r.state });
  }
  for (const q of d?.reviewRequests?.nodes ?? []) {
    const r = q?.requestedReviewer;
    const team = r?.__typename === "Team";
    const login = team ? (r.organization?.login && r.slug ? `${r.organization.login}/${r.slug}` : null) : r?.login;
    if (!login || r.__typename === "Bot") continue;
    const before = out.get(login)?.state;
    out.set(login, { login, team, state: "PENDING", ...(before ? { was: before } : {}) });
  }
  return [...out.values()].sort((a, b) => RANK[a.state] - RANK[b.state] || a.login.localeCompare(b.login));
};

// Open review threads by who wrote last. `people` and `bots` wait on you; `mine` (your last word) waits on them.
// Top-level comments are left out: they can't be resolved, and nearly all of them are bot reports.
export const threadsOf = (d, me) => {
  const t = { people: 0, bots: 0, mine: 0, by: [], botsBy: [] };
  const add = (list, login) => { if (login && !list.includes(login)) list.push(login); };
  for (const th of d?.reviewThreads?.nodes ?? []) {
    if (!th || th.isResolved) continue;
    const a = th.comments?.nodes?.at(-1)?.author;
    if (me && a?.login === me) t.mine++;
    else if (a?.__typename === "Bot") { t.bots++; add(t.botsBy, a.login); }
    else { t.people++; add(t.by, a?.login); } // a deleted account has no author: still a person
  }
  return t;
};

// Where a click on the thread chip goes: the last comment of the first open thread the chip counts. A person's last
// word comes first, then a bot's, then yours, as in threadsOf, so the click lands on what waits for an answer.
// Null when no open thread has a link.
export const threadLink = (d, me) => {
  const last = (d?.reviewThreads?.nodes ?? []).filter((th) => th && !th.isResolved).map((th) => th.comments?.nodes?.at(-1)).filter((c) => c?.url);
  const order = (c) => (me && c.author?.login === me ? 2 : c.author?.__typename === "Bot" ? 1 : 0);
  return last.map((c, i) => [c, i]).sort((a, b) => order(a[0]) - order(b[0]) || a[1] - b[1])[0]?.[0].url ?? null;
};

// Weekly release branches named "release-branch-YYYY-MM-DD" read as "release MM-DD"; any other name is kept as is.
export const shortBranch = (name) => {
  const m = /^release-branch-\d{4}-(\d\d)-(\d\d)$/.exec(name ?? "");
  return m ? `release ${m[1]}-${m[2]}` : name ?? "";
};

// A label like "risk: 2 behaviour" or "risk:low" reads as "risk 2" or "risk low". No such label: null.
export const riskOf = (labels) => {
  for (const l of labels ?? []) {
    const m = /^risk\b\s*:?\s*(\S+)/i.exec(l?.name ?? "");
    if (m) return `risk ${m[1]}`;
  }
  return null;
};

// How long ago, in the largest whole unit: "40 min", "5 h", "3 d".
export const ago = (iso, now = Date.now()) => {
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60000));
  return min < 60 ? `${min} min` : min < 24 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / (24 * 60))} d`;
};

// The most common base per repo, among the PRs that have details. That base is drawn dim; any other stands out.
const usualBases = (prs) => {
  const count = new Map();
  for (const p of prs) {
    const per = count.get(p.repo) ?? new Map();
    per.set(p.base, (per.get(p.base) ?? 0) + 1);
    count.set(p.repo, per);
  }
  return new Map([...count].map(([repo, per]) => [repo, [...per].sort((a, b) => b[1] - a[1])[0][0]]));
};

// Where a PR merges. A base that is the branch of another listed PR by the same author is a stack: it merges after
// that PR. The same author, because a release PR (a bot's, from the release branch into main) also has the release
// branch as its head, and every PR into that branch would read as stacked on it. Forks never count as the PR below:
// a fork's branch name says nothing about this repo's branches. `heads`: "repo\tbranch" → { number, author }.
export const baseOf = (p, heads, usual) => {
  const below = heads.get(`${p.repo}\t${p.base}`);
  const under = below && below.number !== p.number && below.author && below.author === p.author ? below.number : null;
  if (under) return { kind: "stack", text: `on #${under}`, tip: `Stacked on #${under} (${p.base}): it merges after #${under}` };
  return { kind: p.base === usual.get(p.repo) ? "usual" : "other", text: `→ ${shortBranch(p.base)}`, tip: `Merges into ${p.base}` };
};

// Whose turn one of your PRs is, and the next step, from its details: "move" (yours to do), "wait" (on someone else)
// or "draft". `rank` orders your moves: what blocks the merge first, a merge next, bot threads last (often noise).
// Nobody asked and nobody approved means the next step is yours too: to ask for a review.
// `fix`: a step the card can do with one press (fixOf, below): "resolve" or "update".
export const turnOf = (p) => {
  const { threads: th, reviewers } = p.focus;
  const failing = p.ci === "FAILURE" || p.ci === "ERROR";
  // `go`: good news, drawn green. `quiet`: bot threads, yours to answer but often noise, so drawn grey.
  const move = (rank, step) => ({ group: "move", rank, step, ...(rank === 3 ? { go: true } : {}), ...(rank === 5 ? { quiet: true } : {}) });
  const wait = (step) => ({ group: "wait", rank: 9, step });
  const pending = reviewers.filter((r) => r.state === "PENDING");
  // Conflicts come before everything: GitHub Actions don't run on a PR with conflicts, and a review reads a diff that will change.
  const dirty = p.focus.merge?.state === "DIRTY";
  if (p.draft) return { group: "draft", rank: 9, step: dirty ? "Resolve conflicts" : failing ? "Fix CI" : "", ...(dirty ? { fix: "resolve" } : {}) };
  if (dirty) return { ...move(-1, "Resolve conflicts"), fix: "resolve" };
  if (p.decision === "CHANGES_REQUESTED") return move(0, "Address changes");
  if (failing) return move(1, "Fix CI");
  if (th.people) return move(2, th.by.length === 1 ? `Answer ${th.by[0]}` : `Answer ${th.people} threads`);
  // BEHIND: the base requires an up-to-date branch, so GitHub refuses the merge until it is updated. Only once approved:
  // before that an update goes stale, as a weekly release branch moves on each push to main (14 of 51 open PRs on one repo).
  if (p.focus.merge?.state === "BEHIND" && p.decision === "APPROVED") return { ...move(3, "Update branch"), fix: "update" };
  if (p.ready) return move(3, "Merge");
  if (!reviewers.length) return move(4, "Add a reviewer");
  if (!pending.length && p.decision !== "APPROVED") return move(4, "Ask for a review");
  if (th.bots) return move(5, `Answer bot (${th.bots})`);
  if (p.decision === "APPROVED") return wait("CI running, then merge"); // approved and not ready: CI still running
  if (pending.length) return wait(pending.length === 1 ? `Waiting on ${pending[0].login}` : `Waiting on ${pending.length} reviewers`);
  return wait(th.mine ? "Waiting on replies" : "Waiting");
};
const GROUP = { move: 0, wait: 1, draft: 2 };

// The one fix a row's button runs, or null. "resolve": your own PR has conflicts, and an agent in its checkout merges the
// base in and pushes. Never on someone else's PR (no turn): that would push a conflict fix into their branch.
// "update": GitHub can merge the base in with no conflict, on anyone's PR, as its own "Update branch" does.
// viewerCanUpdateBranch finds a PR that is behind, not mergeStateStatus BEHIND: GitHub reads some behind PRs as BLOCKED
// (6 of 22 on one repo, 2026-12-10). It is false once the branch is up to date.
export const fixOf = (p) => {
  const m = p.focus?.merge;
  if (!m) return null;
  if (m.state === "DIRTY") return p.focus.turn ? "resolve" : null;
  return m.canUpdate ? "update" : null;
};

// The agent that "resolve" starts: Claude Code on Sonnet when it is installed, else the first installed agent as it is.
// Sonnet, not Claude Code's default model: merging a base in is routine work (his call, 2026-12-10). → { name, run, key } or null.
export const RESOLVE_MODEL = "sonnet";
export const resolveAgent = (agents) => {
  const claude = agents.find((a) => a.installed && a.key === "claude");
  if (claude) return { name: `${claude.name} (Sonnet)`, run: [...claude.run, "--model", RESOLVE_MODEL], key: claude.key };
  const first = agents.find((a) => a.installed);
  return first ? { name: first.name, run: first.run, key: first.key } : null;
};

// The first message of the agent that "resolve" starts. One line, as Herdr types it in as the agent's first message.
// It pushes without asking: the press is the go-ahead. A merge, never a rebase: a rebase needs a force-push, which
// breaks any PR stacked on this one.
// The checkout may be one you already use: it stops on uncommitted work, and takes the branch's newest commits first.
export const resolveTask = (p) => `${p.repo}#${p.number} has merge conflicts with ${p.focus.merge.base}. ` +
  "If git status shows uncommitted changes, stop and report them. Run git pull --ff-only, and stop and report if it fails. " +
  `Run git fetch origin, then git merge origin/${p.focus.merge.base}. Resolve each conflict so the changes on both sides stay. ` +
  "Run the tests for the files you touched. Commit the merge and push it without asking. Never rebase or force-push. " +
  "Then list each conflict and what you chose.";

// gh's reply as JSON, or null. `gh api graphql` exits 1 when GitHub adds `errors` (say, one PR it can't resolve),
// yet stdout still has the data for the rest, so the data counts, whatever the exit code.
export const replyOf = (r) => {
  try { const j = JSON.parse(r?.stdout ?? ""); return j?.data ? j : null; } catch { return null; }
};

// The card's lists with `focus` added to each PR that has details. With none, `data` comes back unchanged.
// Your own PRs also get a `turn`. Sorted "attention" (the default), they are grouped by it: your moves, then
// waiting, then drafts (`grouped`). `move` and `answer` count your moves and the PRs where a person wrote last.
export const withFocus = (data, details, now = Date.now(), sort = "attention") => {
  if (!data || !details?.byId) return data;
  const all = [...data.review, ...data.mine, ...data.other];
  const known = all.filter((p) => details.byId[p.id]).map((p) => ({ ...p, base: details.byId[p.id].baseRefName }));
  const heads = new Map(all.filter((p) => !p.cross && details.byId[p.id]).map((p) => [`${p.repo}\t${p.headRef}`, { number: p.number, author: details.byId[p.id].author?.login }]));
  const usual = usualBases(known);
  const add = (p) => {
    const d = details.byId[p.id];
    if (!d) return p;
    const link = threadLink(d, details.me);
    return { ...p, focus: {
      base: baseOf({ ...p, base: d.baseRefName, author: d.author?.login }, heads, usual),
      threads: threadsOf(d, details.me),
      reviewers: reviewersOf(d),
      author: d.author?.login ?? null,
      size: { add: d.additions ?? 0, del: d.deletions ?? 0 },
      risk: riskOf(d.labels?.nodes),
      age: d.createdAt ? ago(d.createdAt, now) : null,
      // How the branch stands against its base, when GitHub says: `state` is mergeStateStatus (DIRTY: conflicts; BEHIND,
      // BLOCKED, CLEAN …; UNKNOWN while GitHub works it out after a push), `canUpdate` is viewerCanUpdateBranch (behind,
      // and you may merge the base in), `base` the base branch. mergeable CONFLICTING reads as DIRTY too: GitHub can
      // know the conflict before the state (one PR read UNKNOWN and CONFLICTING, 2026-12-10).
      // Only when there is a state: no state, no key, as with `link`.
      ...(d.mergeStateStatus ? { merge: { state: d.mergeable === "CONFLICTING" ? "DIRTY" : d.mergeStateStatus,
        canUpdate: d.viewerCanUpdateBranch === true, base: d.baseRefName } } : {}),
      ...(link ? { link } : {}), // only when there is one: no link, no key
    } };
  };
  const mine = data.mine.map(add).map((p) => (p.focus ? { ...p, focus: { ...p.focus, turn: turnOf(p) } } : p));
  const grouped = sort === "attention" && mine.some((p) => p.focus);
  const order = (p) => (p.focus ? GROUP[p.focus.turn.group] * 10 + p.focus.turn.rank : GROUP.wait * 10 + 9); // a row without details waits
  return { ...data, review: data.review.map(add), other: data.other.map(add),
    mine: grouped ? [...mine].sort((a, b) => order(a) - order(b)) : mine, // stable: recency kept within a group
    grouped,
    move: mine.filter((p) => p.focus?.turn.group === "move").length,
    answer: mine.filter((p) => p.focus?.threads.people).length };
};
