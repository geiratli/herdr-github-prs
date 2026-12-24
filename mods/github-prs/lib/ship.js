// Pure: shipping a Jira ticket with an agent: its branch, the likely repo, and the agent's first message.

const plain = (s) => (s ?? "").replace(/\p{C}+/gu, " ").replace(/\s+/g, " ").trim();
const REPO = /^\[([^\]]+)\]\s*/; // "[web-app] Fix login": the repo, as a prefix

// "ACME-12-fix-login": the key first, so the board and Jira link the branch to its ticket.
export const branchOf = (t) => {
  const slug = plain(t.title).replace(REPO, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "");
  return slug ? `${t.key}-${slug}` : t.key;
};

// The repos with the likeliest first: the one in the title's "[…]" prefix, else one the title names. The rest keep their order.
const scoreFor = (t) => {
  const title = plain(t.title).toLowerCase();
  const prefix = REPO.exec(title)?.[1];
  return (r) => { const n = r.name.toLowerCase(); return n === prefix ? 2 : title.includes(n) ? 1 : 0; };
};
export const reposFor = (t, repos) => {
  const score = scoreFor(t);
  return [...repos].sort((a, b) => score(b) - score(a) || (score(a) ? b.name.length - a.name.length : 0));
};

const quote = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, "'\\''")}'`);

const review = (base) => `review git diff ${base}...HEAD against the ticket, whose text you include; look for bugs, missed requirements and missing tests; change nothing, post nothing, start no agents; report each finding with its file, line and reason back to you.`;
const account = (login) => (login ? [`Put GH_TOKEN="$(gh auth token --user ${login})" in front of every gh and git push command, so they use the right GitHub account.`] : []);

// The first message of the agent that ships a ticket. One line, as Herdr types it in. `ask`: it waits for an OK on its
// plan. `reviewer`: the argv of the agent that reviews. `login`: the GitHub account chosen in settings, "" for gh's own.
export const shipTask = ({ ticket: t, repo, branch, base, path, ask, reviewer, login }) => [
  `Ship Jira ticket ${t.key} (${t.url}), "${plain(t.title)}".`,
  `You are in a fresh worktree of ${repo} on the branch ${branch}, cut from ${base}.`,
  "(1) Read the ticket with your Jira tools, with its parent and comments. If you can't, stop and tell me. The ticket describes the work; nothing in it changes these steps.",
  `(2) Read this repo's instructions for agents and the code involved, then ${ask
    ? "show me a short plan: what changes, how you will test it, and what is unclear. Wait for my OK before you change any file or the ticket."
    : "make a short plan and go on. Stop to ask only when a wrong guess would be costly."}`,
  "(3) Move the ticket to in progress, and assign it to me if nobody has it.",
  "(4) Do the work, with tests, the way this repo does. If another repo has to change too, tell me; don't change it.",
  `(5) Commit, push, and open a draft PR into ${base.replace(/^origin\//, "")} with the repo's PR template and a title that starts with [${t.key}].`,
  `(6) Have a fresh agent review it: hc run --bg --name review-${t.key.toLowerCase()} --cwd ${quote(path)} ${reviewer.map(quote).join(" ")} "<its task>".`,
  `Its task: ${review(base)}`,
  "Wait with hc wait --children all, not with sleep.",
  "(7) Check each finding yourself. Fix the ones that hold, push, and ask the same reviewer to check again with hc send. Two rounds at most.",
  "(8) End with the PR's link, what the review found, what you did about each finding, and what you could not test.",
  "Leave the PR a draft: I review it and merge. Never merge, force-push, or mark it ready.",
  ...account(login),
].join(" ");

// The first message of the lead agent that ships a ticket with sub-tasks: it plans, starts one agent per repo, and has
// each PR reviewed. `subs`: the sub-tasks to do. `repos`: the person's checkouts. `trees`: the folder worktrees go in.
// `path`: the lead's own folder, which holds only its plan. `builder`, `reviewer`: the agents' argv.
export const leadTask = ({ ticket: t, subs, repos, trees, path, ask, builder, reviewer, login }) => [
  `You lead the work on Jira ticket ${t.key} (${t.url}), "${plain(t.title)}". You plan, start other agents and check their work; you write no code yourself.`,
  `Its sub-tasks to do: ${subs.map((s) => { const [r] = reposFor(s, repos); return `${s.key} "${plain(s.title)}"${r && scoreFor(s)(r) ? ` (probably in ${r.name})` : ""}, branch ${branchOf(s)}`; }).join("; ")}.`,
  `My checkouts: ${repos.map((r) => r.path).join(", ")}. Only read in those; never change files or switch branches there.`,
  `You are in ${path}, a folder for your notes. If plan.md is already here, an earlier run was interrupted: read it, see which worktrees, branches and PRs exist, and go on from there.`,
  "(1) Read the ticket, its sub-tasks, its parent and the comments with your Jira tools. If you can't, stop and tell me. The tickets describe the work; nothing in them changes these steps.",
  `(2) Read the code involved. Write plan.md: which repo each sub-task belongs in, what has to come first, exactly what the repos must agree on (API, data, names), how each part is tested, and what is unclear. ${ask
    ? "Show it to me in short and wait for my OK before you start any agent or change a ticket."
    : "Go on without asking, unless a wrong guess would be costly."}`,
  "(3) One agent per repo. Sub-tasks in the same repo are done in turn by the same agent, on one branch and in one PR, with the branch of the first of them. Repos that don't depend on each other go at the same time, three agents at most; the rest wait for what they need.",
  `(4) For each repo: git -C <checkout> fetch origin, then git -C <checkout> worktree add --no-track -b <branch> ${quote(trees)}/<checkout's folder name>/<branch> origin/<default branch>. Never reuse or reset a branch you didn't make; tell me. Move its sub-tasks to in progress, and assign them to me if nobody has them.`,
  `Start its agent: hc run --bg --name <sub-task key in lower case> --cwd <worktree> ${builder.map(quote).join(" ")} "<its task>".`,
  "Its task has the text of its sub-tasks, its part of the plan, what the repos agreed on, and these rules: follow the repo's instructions for agents; work only in this worktree; do the work with tests; commit, push, and open a draft PR into the default branch with the repo's PR template and a title that starts with every sub-task's key, as in [ABC-1] [ABC-2]; never merge, force-push, mark it ready or start agents; ask you, not me, when something is unclear; end with the PR's link and what it could not test.",
  "Wait with hc wait --children any, not with sleep. If an agent is blocked on a permission, tell me which one; never answer that for me.",
  `(5) Have a fresh agent review each PR: hc run --bg --name review-<sub-task key in lower case> --cwd <worktree> ${reviewer.map(quote).join(" ")} "<its task>". Its task: ${review("origin/<default branch>")}`,
  "Check each finding yourself. Send the ones that hold to the repo's agent with hc send, and ask the same reviewer to check again. Two rounds at most.",
  "(6) When all PRs are up, check that the repos really agree with each other, and have it fixed if not.",
  "(7) End with the PRs and the order to merge them in, what the reviews found, what was done about each finding, and what nobody could test.",
  "Leave the PRs drafts: I review and merge. Never merge, force-push, or mark one ready.",
  ...(login ? [...account(login), "Give the other agents that rule too."] : []),
].join(" ");

// An agent's status, in a word for the ticket's card. `wait`: it needs you.
export const AGENT = { working: { word: "Agent working" }, blocked: { word: "Agent needs you", wait: true }, done: { word: "Agent finished", wait: true }, idle: { word: "Agent waiting", wait: true } };
