// Run: node lib/reviewers.test.js
import assert from "node:assert";
import { UNDO_MS, argvFor, canAskAgain, canRemove, enqueue, isLogin, parsePeople, peopleQuery, recentIn, slots, suggest, undo, withPending } from "./reviewers.js";

// gh's arguments: one REST call; a team goes by its slug.
const pr = { url: "https://github.com/acme/web/pull/7", repo: "acme/web", number: 7 };
assert.deepEqual(argvFor({ ...pr, op: "add", login: "bob" }), ["api", "--silent", "-X", "POST", "repos/acme/web/pulls/7/requested_reviewers", "-f", "reviewers[]=bob"]);
assert.deepEqual(argvFor({ ...pr, op: "again", login: "bob" }).slice(2, 4), ["-X", "POST"]);
assert.deepEqual(argvFor({ ...pr, op: "remove", login: "acme/web-team" }), ["api", "--silent", "-X", "DELETE", "repos/acme/web/pulls/7/requested_reviewers", "-f", "team_reviewers[]=web-team"]);

// The queue: a change waits UNDO_MS; the last click on the same person wins; undo only while it waits.
let q = enqueue([], pr, "remove", "carol", 1000);
assert.equal(q.length, 1);
assert.equal(q[0].due, 1000 + UNDO_MS);
assert.equal(q[0].sent, false);
q = enqueue(q, pr, "again", "carol", 2000);                       // changed mind: replaces the waiting remove
assert.deepEqual(q.map((e) => e.op), ["again"]);
q = enqueue(q, { ...pr, url: "https://github.com/acme/web/pull/8", number: 8 }, "add", "carol", 2000); // another PR: kept apart
assert.equal(q.length, 2);
assert.equal(undo(q, q[0].id).length, 1);
const sent = [{ ...q[0], sent: true }];
assert.equal(undo(sent, sent[0].id).length, 1);                    // too late: it's gone out

// withPending: what the rows show while a change waits, and after it is sent.
const revs = [{ login: "bob", team: false, state: "APPROVED" }, { login: "carol", team: false, state: "PENDING" }, { login: "acme/web-team", team: true, state: "PENDING" }];
const at = (op, login, isSent = false) => ({ id: `${op}:${login}`, url: pr.url, repo: "acme/web", number: 7, op, login, due: 0, sent: isSent });
const view = (...queue) => withPending(revs, queue, pr.url).map((r) => `${r.login}:${r.state}${r.was ? "<" + r.was : ""}${r.queued ? "(" + r.queued.op + ")" : ""}`);
assert.deepEqual(view(), ["bob:APPROVED", "carol:PENDING", "acme/web-team:PENDING"]);
assert.deepEqual(view(at("remove", "carol")), ["bob:APPROVED", "carol:PENDING(remove)", "acme/web-team:PENDING"]);
assert.deepEqual(view(at("remove", "carol", true)), ["bob:APPROVED", "acme/web-team:PENDING"]);
assert.deepEqual(view(at("again", "bob")), ["bob:APPROVED(again)", "carol:PENDING", "acme/web-team:PENDING"]);
assert.deepEqual(view(at("again", "bob", true)), ["bob:PENDING<APPROVED", "carol:PENDING", "acme/web-team:PENDING"]);
assert.deepEqual(view(at("add", "dave")), ["bob:APPROVED", "carol:PENDING", "acme/web-team:PENDING", "dave:PENDING(add)"]);
assert.deepEqual(view(at("add", "dave", true)), ["bob:APPROVED", "carol:PENDING", "acme/web-team:PENDING", "dave:PENDING"]);
assert.deepEqual(view(at("remove", "zed")), ["bob:APPROVED", "carol:PENDING", "acme/web-team:PENDING"]); // nobody to remove: no row
assert.deepEqual(withPending(revs, [{ ...at("add", "dave"), url: "other" }], pr.url).length, 3); // another PR's change
assert.equal(withPending(revs, [], pr.url)[0] === revs[0], false);   // copies: the details stay as fetched

// What a row offers.
assert.equal(canRemove({ state: "PENDING" }), true);
assert.equal(canRemove({ state: "APPROVED" }), false);              // a review that's in can't be taken back
assert.equal(canAskAgain({ team: false, state: "CHANGES_REQUESTED" }), true);
assert.equal(canAskAgain({ team: false, state: "PENDING" }), false);
assert.equal(canAskAgain({ team: true, state: "COMMENTED" }), false);

// Suggestions: recent reviewers in the repo first, no author or current reviewers, prefix matches first.
const data = { review: [], other: [], mine: [
  { repo: "acme/web", focus: { reviewers: [{ login: "carol", team: false }, { login: "acme/web-team", team: true }] } },
  { repo: "acme/web", focus: { reviewers: [{ login: "carol", team: false }, { login: "bob", team: false }] } },
  { repo: "acme/api", focus: { reviewers: [{ login: "erin", team: false }] } },
  { repo: "acme/web" },
] };
assert.deepEqual(recentIn(data, "acme/web"), ["carol", "bob"]);
assert.deepEqual(recentIn(null, "acme/web"), []);
const people = ["zoe", "dave", "Bob", "alice", "caroline", "mabel"];
assert.deepEqual(suggest("", ["carol", "bob"], people, ["alice", "bob"]), ["carol", "caroline", "dave", "mabel", "zoe"]);
assert.deepEqual(suggest("CA", ["carol"], people, []), ["carol", "caroline"]);
assert.deepEqual(suggest("be", [], people, []), ["mabel"]);           // "Bob" has no "be"; "mabel" contains it
assert.deepEqual(suggest("a", [], people, []), ["alice", "caroline", "dave", "mabel"]); // "alice" starts with it; "Bob" has none
assert.equal(suggest("", [], Array.from({ length: 20 }, (_, i) => `u${i}`), []).length, 6);
// Enter asks the first suggestion, so a login typed in full must be first, even when a recent reviewer starts with it.
assert.deepEqual(suggest("bob", ["bobby"], ["bob", "abob"], []), ["bob", "bobby", "abob"]);
assert.deepEqual(suggest("BOB", ["bobby"], ["Bob"], []), ["Bob", "bobby"]);
assert.deepEqual(suggest("bo", ["bobby"], ["bob"], []), ["bobby", "bob"]);  // nothing typed in full: recent first

// A typed login: a user or org/slug.
assert.equal(isLogin("bob-2"), true);
assert.equal(isLogin("acme/web-team"), true);
assert.equal(isLogin("bob smith"), false);
assert.equal(isLogin("-bob"), false);
assert.equal(isLogin(""), false);

// The people query quotes the names; the reply is read defensively.
assert.ok(peopleQuery("acme/web").includes('repository(owner: "acme", name: "web")'));
assert.deepEqual(parsePeople({ data: { repository: { assignableUsers: { nodes: [{ login: "bob" }, null, { login: "" }] } } } }), ["bob"]);
assert.deepEqual(parsePeople(null), []);

assert.deepEqual([0, 1, 2, 3, 9].map(slots), [2, 2, 3, 4, 4]);
console.log("ok");
