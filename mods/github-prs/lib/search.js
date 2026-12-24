// Pure: the card's type-to-search. The card keeps the keyboard and builds the query from its own key
// presses, because a text field would take ← and →, which open a PR's action menu.
import { ticketWords } from "./jira.js";
import { branchFor, fuzzy } from "./repo.js";

export const cleanKey = (w) => `clean:${w.path}`;

// Navigable rows in the order the card shows them: cleanup rows first (when not narrowed), then review, mine, other.
export const navigable = (data, finished, narrowed) => [
  ...(!narrowed ? (finished ?? []).map((w) => ({ kind: "clean", key: cleanKey(w), item: w })) : []),
  ...(data ? [...data.review, ...data.mine, ...data.other].map((p) => ({ kind: "pr", key: p.url, item: p })) : []),
];

// The row the card selects as it opens: the PR checked out in the space you came from (its origin repo and branch;
// a fork's worktree is on pr-<n>), else the first PR, else the first row. `here`: shownCheckout's { slug, branch }.
export const startKey = (list, here) => {
  const at = here?.slug && here.branch && list.find((x) => x.kind === "pr" && x.item.repo?.toLowerCase() === here.slug && branchFor(x.item) === here.branch);
  return (at || list.find((x) => x.kind === "pr") || list[0])?.key ?? null;
};

// What a query is matched against. Every typed word must appear, in any order, case ignored (fuzzy).
// The people count too, once the details are in: who opened the PR, who reviews it, and who wrote last on an open
// thread. A name is often what you remember of a PR.
const people = (p) => (p.focus ? [p.focus.author, ...p.focus.reviewers.map((r) => r.login), ...p.focus.threads.by, ...p.focus.threads.botsBy] : []);
const words = (p) => `${p.title} ${p.repo} #${p.number} ${p.headRef ?? ""} ${people(p).filter(Boolean).join(" ")}`;

// The card's lists cut down to the PRs that match; `fix`, `ready` and `answer` are counted again, so the pills match the rows.
// `only` is a quick filter from a section's pill: "review", "mine", "other" (that section), "fix" (my PRs to fix), "ready" (my ready PRs),
// "answer" (my PRs where a person wrote last on an open thread).
// `fold` hides my drafts (the card's folded Drafts group) unless a search or a quick filter is on, so a search still finds them.
// `folded` says how many it hid; the counts include them, so "2 to fix" stays true when the failing PRs are drafts.
const MINE_FILTERS = new Set(["fix", "ready", "answer"]);
export const narrow = (data, query, only = null, fold = false) => {
  const keep = (name, list) => (!only || only === name || (MINE_FILTERS.has(only) && name === "mine") ? fuzzy(list, query, words) : []);
  const answers = (p) => !!p.focus?.threads.people;
  const all = keep("mine", data.mine).filter((p) => (only !== "fix" || p.reasons?.length) && (only !== "ready" || p.ready) && (only !== "answer" || answers(p)));
  const hide = fold && !query.trim() && !only;
  const mine = hide ? all.filter((p) => p.focus?.turn?.group !== "draft") : all;
  return {
    ...data,
    review: keep("review", data.review),
    mine,
    other: keep("other", data.other),
    ...(data.tickets ? { tickets: fuzzy(data.tickets, query, ticketWords) } : {}), // the board only, which has no quick filters
    fix: all.filter((p) => p.reasons?.length).length,
    ready: all.filter((p) => p.ready).length,
    ...(data.answer != null ? { answer: all.filter(answers).length, folded: all.length - mine.length } : {}),
  };
};

// The query after one key press, or null when the key isn't typing (an arrow, Enter, Esc, a cmd or ctrl chord).
// key_char is what the key types, shift and alt included ("#", or "@" on layouts that need alt for it).
// Without one, a one-letter key name stands in.
export const typed = (query, e) => {
  const m = e.modifiers ?? {};
  if (m.control || m.platform) return null;
  if (e.key === "backspace") return query ? [...query].slice(0, -1).join("") : null;
  const ch = e.key_char ?? (m.alt ? "" : e.key === "space" ? " " : [...e.key].length === 1 ? e.key : "");
  return ch && !/\p{C}/u.test(ch) ? query + ch : null; // \p{C}: tab, escape and other control characters
};
