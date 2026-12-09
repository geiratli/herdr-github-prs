// Run: node lib/quick-filter.test.js
import assert from "node:assert";
import { narrow } from "./search.js";

const pr = (number, title, repo, reasons = []) => ({ number, title, repo, headRef: "b", url: `u${number}`, reasons });
const data = {
  review: [pr(1, "Fix login redirect", "acme/web")],
  mine: [pr(2, "Add search", "acme/herdr"), pr(3, "Bump deps", "acme/web", ["CI failing"]), pr(4, "Web docs", "acme/web", ["changes requested"])],
  other: [pr(5, "Client skills", "acme/flow")],
  fix: 2,
};
const nums = (d) => [d.review, d.mine, d.other].map((l) => l.map((p) => p.number));

assert.deepEqual(nums(narrow(data, "", null)), [[1], [2, 3, 4], [5]]);   // no quick filter: everything
assert.deepEqual(nums(narrow(data, "", "review")), [[1], [], []]);       // one section only
assert.deepEqual(nums(narrow(data, "", "mine")), [[], [2, 3, 4], []]);
assert.deepEqual(nums(narrow(data, "", "other")), [[], [], [5]]);
assert.deepEqual(nums(narrow(data, "", "fix")), [[], [3, 4], []]);       // my PRs that need a fix
assert.equal(narrow(data, "", "fix").fix, 2);
assert.equal(narrow(data, "", "review").fix, 0);                         // "to fix" counts the shown rows only
assert.deepEqual(nums(narrow(data, "web", "fix")), [[], [3, 4], []]);    // the search and the quick filter both apply
assert.deepEqual(nums(narrow(data, "docs", "fix")), [[], [4], []]);
assert.deepEqual(nums(narrow(data, "web", "mine")), [[], [3, 4], []]);
assert.deepEqual(nums(narrow(data, "search", "fix")), [[], [], []]);
console.log("ok");
