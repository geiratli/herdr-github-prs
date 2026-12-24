// Pure: Jira tickets for the board, from helpers/jira.py's issues and the listed PRs.

// The ticket keys a PR names, in its title or its branch ("[ACME-12] …", "acme-12-fix-login"). Words that only look
// like a key ("utf-8") do no harm: they match no ticket.
const keysIn = (p) => `${p.title} ${p.headRef ?? ""}`.toUpperCase().match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [];

// The tickets to show, each with its `stage`: "todo" or "doing". A ticket leaves the board once its PR is listed, as the
// PR's card takes over; one with sub-tasks leaves when each unfinished sub-task has a PR. A sub-task shows on its
// parent's card (`inPr`, `done` of `subs`; `left` are the ones to do), and alone only when the parent isn't listed. Epics (level 1 and up) are
// left out. A ticket nobody is assigned to waits in "todo", whatever its status says. Assigned ones come first.
// `ships`: ticket key → its checkout (lib/branches.js shipTicket): an agent is on it, so it is in progress. One with a
// `lead` agent stays, even with all its PRs up: the lead still has reviews to run and a report to give.
export const ticketsOf = (issues, prs, ships = {}) => {
  const list = issues.filter((t) => t.level <= 0);
  const named = new Set(prs.flatMap(keysIn));
  const listed = new Set(list.map((t) => t.key));
  return list.filter((t) => !listed.has(t.parent)).flatMap((t) => {
    const open = t.subs.filter((s) => s.category !== "done");
    const inPr = open.filter((s) => named.has(s.key)).length;
    const done = t.subs.length - open.length;
    if (!ships[t.key]?.lead && (open.length ? inPr === open.length : named.has(t.key))) return [];
    const shipped = [t, ...open].some((s) => ships[s.key]);
    const started = t.category !== "new" || named.has(t.key) || inPr > 0 || done > 0 || open.some((s) => s.category !== "new");
    return [{ ...t, inPr, done, left: open.filter((s) => !named.has(s.key)), stage: shipped || (t.assigned && started) ? "doing" : "todo" }];
  }).sort((a, b) => b.assigned - a.assigned);
};

// What a search matches a ticket against (lib/search.js narrow).
export const ticketWords = (t) => `${t.key} ${t.title} ${t.status} ${t.type} ${t.subs.map((s) => `${s.key} ${s.title}`).join(" ")}`;
