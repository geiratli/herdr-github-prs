// Pure: the card's board view. Every listed PR and Jira ticket sits in one column, by the stage it is at.
import { cleanKey } from "./search.js";

// Left to right as a PR moves on. The `optional` columns are hidden while empty; the least urgent come last, as a
// narrow window can push those off screen. `yours`: the column waits on you, so its count is tinted as on the chip; `go`: good news,
// green. Together the tinted columns of my PRs hold what the chip counts as "your move".
export const STAGES = [
  { id: "todo", name: "To do", optional: true }, // these two: Jira tickets with no PR yet (lib/jira.js)
  { id: "doing", name: "In progress", optional: true },
  { id: "asked", name: "To review", yours: true },
  { id: "ask", name: "Needs a reviewer", yours: true },
  { id: "wait", name: "In review" },
  { id: "fix", name: "To address", yours: true },
  { id: "merge", name: "Ready to merge", yours: true, go: true },
  { id: "draft", name: "Drafts", optional: true },
  { id: "other", name: "Also involving me", optional: true },
  { id: "clean", name: "To clean up", optional: true },
];

// The stage of one of my PRs, from whose turn it is (lib/focus.js turnOf). Before the details load, from its status alone.
const BY_RANK = { 3: "merge", 4: "ask" }; // turnOf's other ranks are all things to address
export const stageOf = (p) => {
  const turn = p.focus?.turn;
  if (p.draft) return "draft";
  if (!turn) return p.reasons?.length ? "fix" : p.ready ? "merge" : "wait";
  return turn.group === "wait" ? "wait" : BY_RANK[turn.rank] ?? "fix";
};

// All the columns, each with its `items` as lib/search.js navigable makes them. Order within a column: the lists' own.
export const columnsOf = (data, finished) => {
  const pr = (p) => ({ kind: "pr", key: p.url, item: p });
  const items = (id) => id === "asked" ? data.review.map(pr) : id === "other" ? data.other.map(pr)
    : id === "clean" ? finished.map((w) => ({ kind: "clean", key: cleanKey(w), item: w }))
    : id === "todo" || id === "doing" ? (data.tickets ?? []).filter((t) => t.stage === id).map((t) => ({ kind: "ticket", key: `ticket:${t.key}`, item: t }))
    : data.mine.filter((p) => stageOf(p) === id).map(pr);
  return STAGES.map((s) => ({ ...s, items: items(s.id) }));
};

// The key an arrow selects: ↑/↓ go round within the column, ←/→ to the nearest column with cards, at the same height.
export const arrowKey = (cols, key, dir) => {
  const filled = cols.filter((c) => c.items.length);
  const c = filled.findIndex((col) => col.items.some((x) => x.key === key));
  if (c < 0) return filled[0]?.items[0].key ?? null;
  const items = filled[c].items;
  const i = items.findIndex((x) => x.key === key);
  if (dir === "up" || dir === "down") return items[(i + (dir === "down" ? 1 : items.length - 1)) % items.length].key;
  const to = filled[c + (dir === "right" ? 1 : -1)]?.items ?? items;
  return to[Math.min(i, to.length - 1)].key;
};
