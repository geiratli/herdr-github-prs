// Pure: the card's type-to-search. The card keeps the keyboard and builds the query from its own key
// presses, because a text field would take ← and →, which open a PR's action menu.
import { fuzzy } from "./repo.js";

export const cleanKey = (w) => `clean:${w.path}`;

// Navigable rows in the order the card shows them: cleanup rows first (when not narrowed), then review, mine, other.
export const navigable = (data, finished, narrowed) => [
  ...(!narrowed ? (finished ?? []).map((w) => ({ kind: "clean", key: cleanKey(w), item: w })) : []),
  ...(data ? [...data.review, ...data.mine, ...data.other].map((p) => ({ kind: "pr", key: p.url, item: p })) : []),
];

// What a query is matched against. Every typed word must appear, in any order, case ignored (fuzzy).
const words = (p) => `${p.title} ${p.repo} #${p.number} ${p.headRef ?? ""}`;

// The card's lists cut down to the PRs that match; `fix` and `ready` are counted again, so the pills match the rows.
// `only` is a quick filter from a section's pill: "review", "mine", "other" (that section), "fix" (my PRs to fix), "ready" (my ready PRs).
export const narrow = (data, query, only = null) => {
  const keep = (name, list) => (!only || only === name || ((only === "fix" || only === "ready") && name === "mine") ? fuzzy(list, query, words) : []);
  const mine = keep("mine", data.mine).filter((p) => (only !== "fix" || p.reasons?.length) && (only !== "ready" || p.ready));
  return {
    ...data,
    review: keep("review", data.review),
    mine,
    other: keep("other", data.other),
    fix: mine.filter((p) => p.reasons?.length).length,
    ready: mine.filter((p) => p.ready).length,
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
