// Run: node lib/turn.test.js
// Whose turn each of my PRs is (lib/focus.js turnOf), the groups it makes, and how search and the quick filters read them.
import assert from "node:assert";
import { turnOf, withFocus } from "./focus.js";
import { narrow } from "./search.js";

const r = (login, state) => ({ login, team: false, state });
const none = { people: 0, bots: 0, mine: 0, by: [], botsBy: [] };
const pr = (extra = {}, focus = {}) => ({ draft: false, ci: "SUCCESS", decision: null, ready: false, ...extra, focus: { threads: none, reviewers: [r("bob", "PENDING")], ...focus } });
const step = (p) => { const x = turnOf(p); return `${x.group}:${x.step}`; };

// What blocks the merge comes first, then a merge, then asking for a review, then bot threads.
assert.equal(step(pr({ decision: "CHANGES_REQUESTED", ci: "FAILURE" })), "move:Address changes");
assert.equal(step(pr({ ci: "FAILURE" })), "move:Fix CI");
assert.equal(step(pr({ ci: "ERROR" })), "move:Fix CI");
assert.equal(step(pr({}, { threads: { ...none, people: 1, by: ["carol"] } })), "move:Answer carol");
assert.equal(step(pr({}, { threads: { ...none, people: 3, by: ["carol", "dave"] } })), "move:Answer 3 threads");
assert.equal(step(pr({ ready: true, decision: "APPROVED" })), "move:Merge");
assert.equal(turnOf(pr({ ready: true })).go, true);                          // good news is drawn green
assert.equal(turnOf(pr({ ci: "FAILURE" })).go, undefined);
assert.equal(turnOf(pr({}, { threads: { ...none, bots: 2, botsBy: ["review-bot"] } })).quiet, true); // bot threads: yours, but drawn grey
assert.equal(turnOf(pr({}, { threads: { ...none, people: 1, by: ["carol"] } })).quiet, undefined);
assert.equal(turnOf(pr({ ci: "FAILURE" })).quiet, undefined);
assert.equal(step(pr({}, { reviewers: [] })), "move:Add a reviewer");
assert.equal(step(pr({}, { reviewers: [r("bob", "COMMENTED")] })), "move:Ask for a review"); // nobody left to wait on
assert.equal(step(pr({}, { threads: { ...none, bots: 2, botsBy: ["review-bot"] } })), "move:Answer bot (2)");
// Then waiting on someone else.
assert.equal(step(pr({ decision: "APPROVED", ci: "PENDING" }, { reviewers: [r("bob", "APPROVED")] })), "wait:CI running, then merge");
assert.equal(step(pr()), "wait:Waiting on bob");
assert.equal(step(pr({}, { reviewers: [r("bob", "PENDING"), r("acme/web", "PENDING")] })), "wait:Waiting on 2 reviewers");
assert.equal(step(pr({}, { reviewers: [r("bob", "APPROVED"), r("carol", "PENDING")] })), "wait:Waiting on carol");
// A draft is a draft, whatever else is true; it still says when CI fails.
assert.equal(step(pr({ draft: true, ci: "FAILURE" })), "draft:Fix CI");
assert.equal(step(pr({ draft: true }, { reviewers: [] })), "draft:");
// A person's thread outranks a merge: answer before you merge.
assert.ok(turnOf(pr({}, { threads: { ...none, people: 1, by: ["carol"] } })).rank < turnOf(pr({ ready: true })).rank);

// withFocus groups my PRs, your moves first, only in the "attention" sort; recency stays within a group.
const node = (number, extra = {}) => ({ number, id: `PR_${number}`, repo: "acme/web", url: `u${number}`, title: `t${number}`, headRef: `feat/${number}`, cross: false,
  draft: false, ci: "SUCCESS", decision: null, ready: false, reasons: [], updated: "", ...extra });
const data = { review: [], other: [], fix: 1, ready: 1, mine: [
  node(1, { draft: true }),                                  // draft
  node(2),                                                   // waiting on bob
  node(3, { ci: "FAILURE", reasons: ["CI failing"] }),       // your move: Fix CI
  node(4),                                                   // no details: waits
  node(5, { ready: true }),                                  // your move: Merge
  node(6),                                                   // your move: Answer carol
] };
const d = (id, extra = {}) => ({ id, baseRefName: "main", reviewRequests: { nodes: [{ requestedReviewer: { __typename: "User", login: "bob" } }] }, ...extra });
const details = { me: "alice", byId: { PR_1: d("PR_1"), PR_2: d("PR_2"), PR_3: d("PR_3"), PR_5: d("PR_5"),
  PR_6: d("PR_6", { reviewThreads: { nodes: [{ isResolved: false, comments: { nodes: [{ author: { __typename: "User", login: "carol" } }] } }] } }) } };
const f = withFocus(data, details, 0, "attention");
assert.deepEqual(f.mine.map((p) => p.number), [3, 6, 5, 2, 4, 1]);
assert.equal(f.grouped, true);
assert.equal(f.move, 3);
assert.equal(f.answer, 1);
const recent = withFocus(data, details, 0, "recent");
assert.deepEqual(recent.mine.map((p) => p.number), [1, 2, 3, 4, 5, 6]);   // other sorts keep their order
assert.equal(recent.grouped, false);
assert.equal(recent.mine[2].focus.turn.step, "Fix CI");                  // the step still shows

// narrow: drafts fold away only with nothing typed and no quick filter; the counts still hold them.
const folded = narrow(f, "", null, true);
assert.deepEqual(folded.mine.map((p) => p.number), [3, 6, 5, 2, 4]);
assert.equal(folded.folded, 1);
assert.deepEqual(narrow(f, "", null, false).mine.map((p) => p.number), [3, 6, 5, 2, 4, 1]);
assert.deepEqual(narrow(f, "t1", null, true).mine.map((p) => p.number), [1]); // a search reaches a folded draft
assert.equal(narrow(f, "", "mine", true).folded, 0);                    // so does a quick filter
const answer = narrow(f, "", "answer", true);
assert.deepEqual(answer.mine.map((p) => p.number), [6]);
assert.equal(answer.answer, 1);
assert.deepEqual(answer.review, []);
const failingDraft = withFocus({ ...data, mine: [node(7, { draft: true, ci: "FAILURE", reasons: ["CI failing"] })] }, { me: "alice", byId: { PR_7: d("PR_7") } }, 0, "attention");
assert.equal(narrow(failingDraft, "", null, true).fix, 1);              // "1 to fix" even while its draft is folded away
// Without details nothing new appears: no fold, no answer count.
const plain = narrow(data, "", null, true);
assert.deepEqual(plain.mine.map((p) => p.number), [1, 2, 3, 4, 5, 6]);
assert.equal("answer" in plain || "folded" in plain, false);
console.log("ok");
