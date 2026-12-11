// Run: node lib/search.test.js
import assert from "node:assert";
import { cleanKey, narrow, navigable, startKey, typed } from "./search.js";

const pr = (number, title, repo, headRef, reasons = [], ready = false) => ({ number, title, repo, headRef, url: `u${number}`, reasons, ready });
const data = {
  review: [pr(1, "Fix login redirect", "acme/web", "fix/login")],
  mine: [pr(2, "Add search to the card", "acme/herdr", "feat/search", [], true), pr(3, "Bump deps", "acme/web", "deps", ["CI failing"])],
  other: [pr(1201, "Client skills", "other/flow", "skills")],
  fix: 1,
  ready: 1,
};
const nums = (d) => [d.review, d.mine, d.other].map((l) => l.map((p) => p.number));

assert.deepEqual(narrow(data, ""), data);                             // no query: every PR
assert.deepEqual(narrow(data, "   "), data);
assert.deepEqual(nums(narrow(data, "web")), [[1], [3], []]);          // repo
assert.deepEqual(nums(narrow(data, "search card")), [[], [2], []]);   // title words, all of them
assert.deepEqual(nums(narrow(data, "card search")), [[], [2], []]);   // in any order
assert.deepEqual(nums(narrow(data, "LOGIN")), [[1], [], []]);         // case ignored
assert.deepEqual(nums(narrow(data, "1201")), [[], [], [1201]]);       // number, with or without #
assert.deepEqual(nums(narrow(data, "#1201")), [[], [], [1201]]);
assert.deepEqual(nums(narrow(data, "#1")), [[1], [], [1201]]);
assert.deepEqual(nums(narrow(data, "feat/")), [[], [2], []]);         // branch
assert.deepEqual(nums(narrow(data, "nothing here")), [[], [], []]);
assert.equal(narrow(data, "web").fix, 1);                             // "to fix" and "ready" count the shown rows only
assert.equal(narrow(data, "web").ready, 0);
assert.equal(narrow(data, "herdr").fix, 0);
assert.equal(narrow(data, "herdr").ready, 1);

const k = (key, extra = {}) => ({ key, modifiers: {}, ...extra });
assert.equal(typed("", k("a", { key_char: "a" })), "a");
assert.equal(typed("pr", k("3", { key_char: "#", modifiers: { shift: true } })), "pr#");
assert.equal(typed("x", k("2", { key_char: "@", modifiers: { alt: true } })), "x@");
assert.equal(typed("", k("d", { key_char: "ð" })), "ð");
assert.equal(typed("a", k("space", { key_char: " " })), "a ");
assert.equal(typed("a", k("space")), "a ");                           // no key_char: the key name stands in
assert.equal(typed("a", k("q")), "aq");
assert.equal(typed("a", k("b", { modifiers: { alt: true } })), null); // alt with nothing typed: a shortcut
assert.equal(typed("a", k("a", { key_char: "a", modifiers: { platform: true } })), null); // cmd-a
assert.equal(typed("a", k("c", { key_char: "c", modifiers: { control: true } })), null);
for (const key of ["up", "down", "left", "right", "enter", "escape", "tab"]) assert.equal(typed("a", k(key)), null);
assert.equal(typed("a", k("tab", { key_char: "\t" })), null);
assert.equal(typed("a", k("escape", { key_char: "\u001b" })), null);
assert.equal(typed("ab", k("backspace")), "a");
assert.equal(typed("añ", k("backspace")), "a");
assert.equal(typed("a\u{1F600}", k("backspace")), "a");              // a whole emoji, not half of one
assert.equal(typed("", k("backspace")), null);                        // nothing to delete: not a filter key

const finished = [{ path: "/wt/a", label: "repo#10", state: "CLOSED" }];
assert.deepEqual(navigable(data, finished, false).map((x) => [x.kind, x.key]), [
  ["clean", cleanKey(finished[0])],
  ["pr", "u1"], ["pr", "u2"], ["pr", "u3"], ["pr", "u1201"],
]);
assert.deepEqual(navigable(data, finished, true).map((x) => [x.kind, x.key]), [
  ["pr", "u1"], ["pr", "u2"], ["pr", "u3"], ["pr", "u1201"],
]);
assert.deepEqual(navigable(null, finished, false).map((x) => x.key), [cleanKey(finished[0])]);

// Opening selects the PR checked out in the space you came from, else the first PR (never a cleanup row), else the first row.
const rows = navigable(data, finished, false);
assert.equal(startKey(rows, { slug: "acme/web", branch: "deps" }), "u3");
assert.equal(startKey(rows, { slug: "acme/web", branch: "main" }), "u1");          // no PR for that branch
assert.equal(startKey(rows, { slug: "acme/herdr", branch: "deps" }), "u1");        // same branch name, other repo
assert.equal(startKey(rows, null), "u1");
assert.equal(startKey(navigable({ ...data, other: [{ ...data.other[0], cross: true }] }, [], false), { slug: "other/flow", branch: "pr-1201" }), "u1201"); // a fork's worktree
assert.equal(startKey(navigable(null, finished, false), null), cleanKey(finished[0]));
assert.equal(startKey([], null), null);
console.log("ok");
