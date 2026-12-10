// Run: node lib/model.test.js
import assert from "node:assert";
import { allowed, isNewer, isReady, parseList, summarize } from "./model.js";

const pr = (o) => ({ number: 1, title: "t", url: "u" + (o.number ?? 1), isDraft: false, headRefName: "b", isCrossRepository: false, reviewDecision: null, repository: { nameWithOwner: "o/r" },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] }, ...o });
const out = summarize({ data: {
  review: { nodes: [pr({ number: 1 }), pr({ number: 2, isDraft: true }), {}] },
  mine: { nodes: [
    pr({ number: 3 }),
    pr({ number: 4, reviewDecision: "CHANGES_REQUESTED" }),
    pr({ number: 5, commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] } }),
    pr({ number: 6, reviewDecision: "CHANGES_REQUESTED", commits: { nodes: [] } }),
  ] },
  involved: { nodes: [pr({ number: 7 }), pr({ number: 8 })] },
  reviewed: { nodes: [pr({ number: 8 }), pr({ number: 9 })] },
} });
assert.deepEqual(out.review.map((p) => p.number), [1]);               // draft and empty node dropped
assert.deepEqual(out.mine.map((p) => p.number), [4, 5, 6, 3]);        // all mine, needing action first
assert.deepEqual(out.mine[1].reasons, ["CI failing"]);
assert.equal(out.fix, 3);
assert.equal(out.ready, 0);
assert.deepEqual(out.other.map((p) => p.number), [7, 8, 9]);          // #8 matched twice, listed once
assert.deepEqual(summarize(null), { review: [], mine: [], other: [], fix: 0, ready: 0 }); // gh failed: no crash
const f = { include: ["Acme"], exclude: ["acme/secret"] };
assert.ok(allowed("acme/widgets", f) && !allowed("acme/secret", f) && !allowed("other/x", f));
assert.ok(allowed("acme-labs/x", { exclude: ["acme"] }) && !allowed("acme/x", { exclude: ["acme"] })); // org match is not a prefix match
assert.ok(allowed("o/r") && allowed("o/r", { include: [] }));
assert.deepEqual(parseList(" a/b, c  d,,"), ["a/b", "c", "d"]);
assert.deepEqual(summarize({ data: { review: { nodes: [pr({ number: 1 })] } } }, { exclude: ["o"] }).review, []);
const t = (n, repo, updated, extra = {}) => pr({ number: n, repository: { nameWithOwner: repo }, updatedAt: updated, ...extra });
const reply = { data: { mine: { nodes: [t(1, "b/x", "2026-01-03"), t(2, "a/y", "2026-01-01"), t(3, "b/x", "2026-01-02", { reviewDecision: "CHANGES_REQUESTED" })] } } };
assert.deepEqual(summarize(reply).mine.map((p) => p.number), [3, 1, 2]);              // attention: needing action first, then recent
assert.deepEqual(summarize(reply, undefined, "recent").mine.map((p) => p.number), [1, 3, 2]); // pure recency
assert.deepEqual(summarize(reply, undefined, "repo").mine.map((p) => p.number), [2, 1, 3]);   // a/y, then b/x newest first
assert.ok(isNewer("v0.2.0", "0.1.0") && isNewer("v0.1.10", "0.1.9") && isNewer("1.0.0", "0.9.9"));
assert.ok(!isNewer("v0.1.0", "0.1.0") && !isNewer("v0.0.9", "0.1.0") && !isNewer("v0.2.0-beta", "0.1.0") && !isNewer(null, "0.1.0")); // same, older, odd tags: no

assert.ok(isReady({ draft: false, decision: "APPROVED", ci: "SUCCESS" }));
assert.ok(isReady({ draft: false, decision: "APPROVED", ci: null }));
assert.ok(!isReady({ draft: true, decision: "APPROVED", ci: "SUCCESS" }));
assert.ok(!isReady({ draft: false, decision: "APPROVED", ci: "PENDING" }));
assert.ok(!isReady({ draft: false, decision: "APPROVED", ci: "FAILURE" }));
assert.ok(!isReady({ draft: false, decision: "REVIEW_REQUIRED", ci: "SUCCESS" }));
const readyReply = { data: { mine: { nodes: [
  t(1, "a/x", "2026-01-03"),
  t(2, "a/x", "2026-01-01", { reviewDecision: "APPROVED" }),
  t(3, "a/x", "2026-01-02", { reviewDecision: "CHANGES_REQUESTED" }),
  t(4, "a/x", "2026-01-04", { reviewDecision: "APPROVED", isDraft: true }),
] } } };
const readyOut = summarize(readyReply);
assert.equal(readyOut.ready, 1);
assert.deepEqual(readyOut.mine.map((p) => p.number), [3, 2, 4, 1]); // fix first, then ready to merge, then recent
console.log("ok");
