// Run: node lib/board.test.js
import assert from "node:assert";
import { arrowKey, columnsOf, stageOf } from "./board.js";
import { turnOf } from "./focus.js";

const none = { people: 0, bots: 0, mine: 0, by: [], botsBy: [] };
const bob = (state) => ({ login: "bob", team: false, state });
const pr = (url, extra = {}, focus = {}) => {
  const p = { url, draft: false, ci: "SUCCESS", decision: null, ready: false, reasons: [], ...extra, focus: { threads: none, reviewers: [bob("PENDING")], ...focus } };
  return { ...p, focus: { ...p.focus, turn: turnOf(p) } };
};

const wait = pr("wait");
const approvedCi = pr("ci", { decision: "APPROVED", ci: "PENDING" }, { reviewers: [bob("APPROVED")] });
const ask = pr("ask", {}, { reviewers: [] });
const again = pr("again", {}, { reviewers: [bob("COMMENTED")] });
const changes = pr("changes", { decision: "CHANGES_REQUESTED" });
const conflict = pr("conflict", { ready: true }, { merge: { state: "DIRTY" } });
const answer = pr("answer", {}, { threads: { ...none, people: 1, by: ["carol"] } });
const bot = pr("bot", {}, { threads: { ...none, bots: 1 } });
const merge = pr("merge", { ready: true });
const behind = pr("behind", { decision: "APPROVED" }, { merge: { state: "BEHIND" } });
const draft = pr("draft", { draft: true, ci: "FAILURE" });
const mine = [wait, approvedCi, ask, again, changes, conflict, answer, bot, merge, behind, draft];
assert.deepEqual(mine.map(stageOf), ["wait", "wait", "ask", "ask", "fix", "fix", "fix", "fix", "merge", "merge", "draft"]);

// Before the details load: the status alone.
const plain = (extra) => stageOf({ draft: false, ready: false, reasons: [], ...extra });
assert.deepEqual([plain({}), plain({ reasons: ["CI failing"] }), plain({ ready: true }), plain({ draft: true, reasons: ["CI failing"] })], ["wait", "fix", "merge", "draft"]);

// Every PR lands in exactly one column, and the tinted columns of my PRs add up to the chip's "your move".
const cols = columnsOf({ review: [{ url: "r" }], mine, other: [{ url: "o" }] }, [{ path: "/w" }]);
assert.deepEqual(cols.flatMap((c) => c.items.map((x) => x.key)).sort(), [...mine.map((p) => p.url), "r", "o", "clean:/w"].sort());
assert.equal(cols.filter((c) => c.yours && c.id !== "asked").reduce((n, c) => n + c.items.length, 0), mine.filter((p) => p.focus.turn.group === "move").length);

// Arrows: round within a column, sideways past empty columns, stopping at the ends.
const col = (...keys) => ({ items: keys.map((key) => ({ key })) });
const board = [col("a1", "a2", "a3"), col(), col("b1", "b2")];
assert.equal(arrowKey(board, "a3", "down"), "a1");
assert.equal(arrowKey(board, "a1", "up"), "a3");
assert.equal(arrowKey(board, "a3", "right"), "b2"); // a shorter column: its last card
assert.equal(arrowKey(board, "b1", "right"), "b1");
assert.equal(arrowKey(board, "b2", "left"), "a2");
assert.equal(arrowKey(board, "gone", "down"), "a1");
assert.equal(arrowKey([col()], "gone", "down"), null);
console.log("ok");
