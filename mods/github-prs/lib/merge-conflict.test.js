// Run: node lib/merge-conflict.test.js
// A conflict GitHub knows before it settles the state, and an agent sent into a checkout you may already use.
import assert from "node:assert";
import { detailsQuery, fixOf, resolveTask, withFocus } from "./focus.js";
import { summarize } from "./model.js";

assert.match(detailsQuery(["PR_1"]), /\bmergeable\b/);

const node = (number) => ({ id: `PR_${number}`, number, title: "t", url: `u${number}`, isDraft: false, headRefName: `feat/${number}`, isCrossRepository: false, reviewDecision: null,
  repository: { nameWithOwner: "acme/web" }, commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] }, updatedAt: "2026-12-01" });
const data = summarize({ data: { review: { nodes: [node(1)] }, mine: { nodes: [node(2), node(3)] }, involved: { nodes: [] }, reviewed: { nodes: [] } } });
const det = (n, author, state, mergeable, can) => ({ id: `PR_${n}`, baseRefName: "main", author: { login: author }, mergeStateStatus: state, mergeable, viewerCanUpdateBranch: can });
const f = withFocus(data, { me: "alice", byId: {
  PR_1: det(1, "bob", "UNKNOWN", "CONFLICTING", true),   // bob's, GitHub still working out the state, conflict known
  PR_2: det(2, "alice", "UNKNOWN", "CONFLICTING", true), // yours, the same
  PR_3: det(3, "alice", "UNKNOWN", "UNKNOWN", false),    // yours, nothing known yet
} });
const mine = (n) => f.mine.find((p) => p.number === n);

// CONFLICTING reads as DIRTY: your PR gets "Resolve conflicts", and bob's gets no "Update branch" though GitHub allows one.
assert.equal(mine(2).focus.merge.state, "DIRTY");
assert.equal(mine(2).focus.turn.step, "Resolve conflicts");
assert.equal(fixOf(mine(2)), "resolve");
assert.equal(f.review[0].focus.merge.state, "DIRTY");
assert.equal(fixOf(f.review[0]), null);
// Nothing known: no fix, and the step as before.
assert.equal(mine(3).focus.merge.state, "UNKNOWN");
assert.equal(fixOf(mine(3)), null);
assert.notEqual(mine(3).focus.turn.step, "Resolve conflicts");

// The agent stops on uncommitted work and takes the branch's newest commits before it merges the base.
const task = resolveTask(mine(2));
assert.match(task, /If git status shows uncommitted changes, stop and report them\./);
assert.match(task, /git pull --ff-only/);
assert.ok(task.indexOf("git pull --ff-only") < task.indexOf("git merge origin/main"));
