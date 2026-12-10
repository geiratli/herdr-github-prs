// Run: node lib/merge-fix.test.js
// How a PR stands against its base (lib/focus.js): the next step it makes, the button a row offers (fixOf), and the
// first message of the agent that resolves conflicts (resolveTask).
import assert from "node:assert";
import { detailsQuery, fixOf, resolveTask, turnOf, withFocus } from "./focus.js";
import { summarize } from "./model.js";

const none = { people: 0, bots: 0, mine: 0, by: [], botsBy: [] };
const bob = { login: "bob", team: false, state: "PENDING" };
const merge = (state, canUpdate = false) => ({ state, canUpdate, base: "release-2" });
const pr = (extra = {}, focus = {}) => ({ repo: "acme/web", number: 7, draft: false, ci: "SUCCESS", decision: null, ready: false, ...extra, focus: { threads: none, reviewers: [bob], ...focus } });
const step = (p) => { const x = turnOf(p); return `${x.group}:${x.step}`; };
const dirty = { merge: merge("DIRTY", true) };
const behind = { merge: merge("BEHIND", true) };

assert.match(detailsQuery(["PR_1"]), /mergeStateStatus viewerCanUpdateBranch/);

// Conflicts come first: before changes asked, failing CI and a person's thread.
assert.equal(step(pr({ decision: "CHANGES_REQUESTED", ci: "FAILURE" }, { ...dirty, threads: { ...none, people: 1, by: ["carol"] } })), "move:Resolve conflicts");
assert.equal(turnOf(pr({}, dirty)).fix, "resolve");
assert.ok(turnOf(pr({}, dirty)).rank < turnOf(pr({ decision: "CHANGES_REQUESTED" })).rank); // sorts above "Address changes"
// A draft with conflicts says so too, before "Fix CI".
assert.equal(step(pr({ draft: true, ci: "FAILURE" }, dirty)), "draft:Resolve conflicts");
assert.equal(turnOf(pr({ draft: true }, dirty)).fix, "resolve");
assert.equal(step(pr({ draft: true, ci: "FAILURE" }, behind)), "draft:Fix CI");
assert.equal(turnOf(pr({ draft: true, ci: "FAILURE" }, behind)).fix, undefined);

// Out of date: the step only once approved, in place of "Merge" or "CI running, then merge", and green.
assert.equal(step(pr({ decision: "APPROVED", ci: "PENDING" }, { ...behind, reviewers: [{ ...bob, state: "APPROVED" }] })), "move:Update branch");
assert.equal(step(pr({ decision: "APPROVED", ready: true }, behind)), "move:Update branch");
assert.equal(turnOf(pr({ decision: "APPROVED", ready: true }, behind)).go, true);
assert.equal(turnOf(pr({ decision: "APPROVED", ready: true }, behind)).fix, "update");
// Before approval the step stays: the base moves on, so an early update goes stale.
assert.equal(step(pr({}, behind)), "wait:Waiting on bob");
assert.equal(step(pr({}, { ...behind, reviewers: [] })), "move:Add a reviewer");
// A person's thread still comes first.
assert.equal(step(pr({ decision: "APPROVED" }, { ...behind, threads: { ...none, people: 1, by: ["carol"] } })), "move:Answer carol");
// No state yet (UNKNOWN right after a push, or none at all): as before.
assert.equal(step(pr({ decision: "APPROVED", ready: true }, { merge: merge("UNKNOWN", true) })), "move:Merge");
assert.equal(step(pr({ decision: "APPROVED", ready: true })), "move:Merge");

// The row's button. Your own PR has a turn; someone else's has none, so it never gets a conflict fix pushed to its branch.
const mine = (focus) => { const p = pr({}, focus); return { ...p, focus: { ...p.focus, turn: turnOf(p) } }; };
const theirs = (focus) => pr({}, focus);
assert.equal(fixOf(mine(dirty)), "resolve");
assert.equal(fixOf(theirs(dirty)), null);
assert.equal(fixOf(mine(behind)), "update");
assert.equal(fixOf(theirs(behind)), "update");
assert.equal(fixOf(theirs({ merge: merge("BLOCKED", true) })), "update"); // GitHub reads some behind PRs as BLOCKED
assert.equal(fixOf(theirs({ merge: merge("CLEAN", false) })), null);        // up to date
assert.equal(fixOf(theirs({})), null);                                      // no state: no button
assert.equal(fixOf({ repo: "acme/web", number: 7 }), null);                 // no details at all

// The agent's first message: one line, the base by name, a merge, a push without asking, never a rebase.
const task = resolveTask(mine(dirty));
assert.ok(!task.includes("\n"));
assert.match(task, /^acme\/web#7 has merge conflicts with release-2\. /);
assert.match(task, /git merge origin\/release-2\./);
assert.match(task, /push it without asking/);
assert.match(task, /Never rebase or force-push/);

// withFocus reads both fields into `merge`, and leaves the key out when GitHub sent no state.
const node = (number) => ({ id: `PR_${number}`, number, title: "t", url: `u${number}`, isDraft: false, headRefName: `feat/${number}`, isCrossRepository: false, reviewDecision: "APPROVED",
  repository: { nameWithOwner: "acme/web" }, commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] }, updatedAt: "2026-12-01" });
const data = summarize({ data: { review: { nodes: [node(1)] }, mine: { nodes: [node(2), node(3)] }, involved: { nodes: [] }, reviewed: { nodes: [] } } });
const approvedBy = (login) => ({ nodes: [{ author: { __typename: "User", login }, state: "APPROVED" }] });
const f = withFocus(data, { me: "alice", byId: {
  PR_1: { id: "PR_1", baseRefName: "main", author: { login: "bob" }, mergeStateStatus: "BLOCKED", viewerCanUpdateBranch: true },
  PR_2: { id: "PR_2", baseRefName: "main", author: { login: "alice" }, mergeStateStatus: "BEHIND", viewerCanUpdateBranch: true, latestReviews: approvedBy("bob") },
  PR_3: { id: "PR_3", baseRefName: "main", author: { login: "alice" }, latestReviews: approvedBy("bob") },
} });
assert.deepEqual(f.review[0].focus.merge, { state: "BLOCKED", canUpdate: true, base: "main" });
assert.equal(fixOf(f.review[0]), "update");
const byNum = (n) => f.mine.find((p) => p.number === n);
assert.equal(byNum(2).focus.turn.step, "Update branch");
assert.equal(byNum(3).focus.merge, undefined);
assert.equal(byNum(3).focus.turn.step, "Merge");
