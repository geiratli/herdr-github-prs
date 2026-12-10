// Reviewer changes from the row menu: ask for a review, ask again, or take a request back.
// Pure: main.js keeps the queue, sends what is due, and draws `withPending`'s list.
//
// A change waits UNDO_MS in a queue before it is sent, so a slip can be undone: a review request sends the
// reviewer an email at once, and GitHub has no way to take that back. After the wait it goes out as GitHub's REST
// call for review requests. The same call asks again someone who has reviewed, so one shape serves all three changes.

export const UNDO_MS = 5000;
export const MAX_SUGGEST = 6;

// Reviewer rows the menu shows before it scrolls: room for the list plus one, at least 2 (for suggestions), at most 4.
export const slots = (n) => Math.min(4, Math.max(2, n + 1));

// gh's arguments for one change. A team ("org/slug") is asked by its slug: the org is the repo's.
export const argvFor = ({ repo, number, op, login }) => {
  const team = login.includes("/");
  return ["api", "--silent", "-X", op === "remove" ? "DELETE" : "POST", `repos/${repo}/pulls/${number}/requested_reviewers`,
    "-f", team ? `team_reviewers[]=${login.split("/")[1]}` : `reviewers[]=${login}`];
};

// A new change for `pr`. A change still waiting for the same person on the same PR is replaced: the last click wins.
// op: "add" (a new reviewer), "again" (ask someone who reviewed to review again), "remove" (take a request back).
export const enqueue = (queue, pr, op, login, now) => [
  ...queue.filter((e) => e.sent || e.url !== pr.url || e.login !== login),
  { id: `${now}:${pr.url}:${login}`, url: pr.url, repo: pr.repo, number: pr.number, op, login, due: now + UNDO_MS, sent: false },
];

// Undo works only while the change waits; once sent, it's GitHub's.
export const undo = (queue, id) => queue.filter((e) => e.id !== id || e.sent);

// The reviewers as they will be: a waiting change marks its row (`queued`, for the Undo), a sent one shows its result
// until the next details fetch, which then has it. Rows a change adds come last, in the order they were asked.
export const withPending = (reviewers, queue, url) => {
  const out = reviewers.map((r) => ({ ...r }));
  for (const e of queue.filter((x) => x.url === url)) {
    const i = out.findIndex((r) => r?.login === e.login);
    if (!e.sent) {
      if (i >= 0) out[i] = { ...out[i], queued: e };
      else if (e.op !== "remove") out.push({ login: e.login, team: e.login.includes("/"), state: "PENDING", queued: e });
    } else if (e.op === "remove") { if (i >= 0) out[i] = null; }
    else if (i < 0) out.push({ login: e.login, team: e.login.includes("/"), state: "PENDING" });
    else if (out[i].state !== "PENDING") out[i] = { login: out[i].login, team: out[i].team, state: "PENDING", was: out[i].state };
  }
  return out.filter(Boolean);
};

// What a reviewer row can do: take back a request still open, or ask again someone whose review is in.
export const canRemove = (r) => r.state === "PENDING";
export const canAskAgain = (r) => !r.team && r.state !== "PENDING";

// People who review in this repo: the reviewers of the listed PRs there, the most frequent first. Teams and bots
// are left out; you can still type a team as "org/slug".
export const recentIn = (data, repo) => {
  const count = new Map();
  for (const p of data ? [...data.review, ...data.mine, ...data.other] : []) {
    if (p.repo !== repo) continue;
    for (const r of p.focus?.reviewers ?? []) if (!r.team) count.set(r.login, (count.get(r.login) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([login]) => login);
};

// The add field's suggestions: recent reviewers first, then everyone who can be asked (alphabetical), without the
// author and the people already on the list. A login typed in full comes first, since Enter asks the first one;
// then logins that start with the typed text, then those that contain it.
export const suggest = (query, recent, people, exclude) => {
  const q = query.trim().toLowerCase();
  const seen = new Set(exclude.map((x) => x.toLowerCase()));
  const out = [];
  for (const login of [...recent, ...[...people].sort((a, b) => a.localeCompare(b))]) {
    const k = login.toLowerCase();
    if (seen.has(k) || !k.includes(q)) continue;
    seen.add(k);
    out.push(login);
  }
  const rank = (l) => (l.toLowerCase() === q ? 0 : l.toLowerCase().startsWith(q) ? 1 : 2);
  return out.map((l, i) => [l, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([l]) => l).slice(0, MAX_SUGGEST);
};

// A typed login gh can ask: a user, or a team as "org/slug". Anything else would only fail at GitHub.
export const isLogin = (s) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\/[A-Za-z0-9._-]+)?$/.test(s);

// Everyone who can be asked to review in a repo: GitHub's "assignable users" (people with write access).
// 100 is GitHub's page limit; in a bigger org, a login typed in full still works.
export const peopleQuery = (repo) => {
  const [owner, name] = repo.split("/");
  return `query { repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { assignableUsers(first: 100) { nodes { login } } } }`;
};
export const parsePeople = (reply) => (reply?.data?.repository?.assignableUsers?.nodes ?? []).map((n) => n?.login).filter(Boolean);
