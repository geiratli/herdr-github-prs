// Run: node lib/focus.test.js
import assert from "node:assert";
import { ago, baseOf, chunks, detailsQuery, parseDetails, replyOf, reviewersOf, riskOf, shortBranch, threadsOf, withFocus } from "./focus.js";
import { summarize } from "./model.js";

const user = (login) => ({ __typename: "User", login });
const bot = (login) => ({ __typename: "Bot", login });
const thread = (author, isResolved = false) => ({ isResolved, comments: { nodes: [{ author }] } });

// Reviewers: one entry each; a pending request wins and keeps the earlier verdict; bots, the author and drafts are left out.
const d = {
  author: { login: "alice" },
  latestReviews: { nodes: [
    { author: user("bob"), state: "APPROVED" },
    { author: user("carol"), state: "COMMENTED" },
    { author: bot("review-bot"), state: "COMMENTED" },
    { author: user("alice"), state: "COMMENTED" },   // the author answering a thread
    { author: user("erin"), state: "PENDING" },      // erin's unsent draft review
    { author: null, state: "APPROVED" },
    { author: user("fay"), state: "DISMISSED" },
  ] },
  reviewRequests: { nodes: [
    { requestedReviewer: user("carol") },            // asked again after commenting
    { requestedReviewer: user("dave") },
    { requestedReviewer: { __typename: "Team", slug: "web", organization: { login: "acme" } } },
    { requestedReviewer: null },                     // a reviewer GitHub no longer shows
  ] },
};
assert.deepEqual(reviewersOf(d), [
  { login: "bob", team: false, state: "APPROVED" },
  { login: "acme/web", team: true, state: "PENDING" },
  { login: "carol", team: false, state: "PENDING", was: "COMMENTED" },
  { login: "dave", team: false, state: "PENDING" },
  { login: "fay", team: false, state: "DISMISSED" },
]);
assert.deepEqual(reviewersOf({}), []);
assert.deepEqual(reviewersOf({ latestReviews: { nodes: [{ author: user("bob"), state: "CHANGES_REQUESTED" }] }, reviewRequests: { nodes: [{ requestedReviewer: user("ann") }] } }).map((r) => r.login), ["bob", "ann"]); // changes asked first

// Threads: open ones only, by who wrote last.
const t = threadsOf({ reviewThreads: { nodes: [
  thread(user("bob")), thread(user("bob")), thread(user("carol")),
  thread(bot("review-bot")), thread(bot("review-bot")),
  thread(user("alice")),
  thread(user("dave"), true),                        // resolved: not counted
  thread(null),                                      // a deleted account: a person
  null,
] } }, "alice");
assert.deepEqual(t, { people: 4, bots: 2, mine: 1, by: ["bob", "carol"], botsBy: ["review-bot"] });
assert.deepEqual(threadsOf({}, "alice"), { people: 0, bots: 0, mine: 0, by: [], botsBy: [] });
assert.equal(threadsOf({ reviewThreads: { nodes: [thread(user("alice"))] } }, null).people, 1); // unknown viewer: never "mine"

// Small readers.
assert.equal(shortBranch("release-branch-2026-12-11"), "release 12-11");
assert.equal(shortBranch("main"), "main");
assert.equal(shortBranch("release-branch-next"), "release-branch-next");
assert.equal(riskOf([{ name: "area: ui" }, { name: "risk: 2 behaviour" }]), "risk 2");
assert.equal(riskOf([{ name: "risk:low" }]), "risk low");
assert.equal(riskOf([{ name: "risky" }, { name: "ui" }]), null);
assert.equal(riskOf(undefined), null);
const now = Date.parse("2026-12-10T12:00:00Z");
assert.equal(ago("2026-12-10T11:20:00Z", now), "40 min");
assert.equal(ago("2026-12-10T07:00:00Z", now), "5 h");
assert.equal(ago("2026-12-07T11:00:00Z", now), "3 d");
assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
assert.deepEqual(chunks([], 2), []);
assert.ok(detailsQuery(["PR_a", "PR_b"]).includes('nodes(ids: ["PR_a","PR_b"])'));
assert.deepEqual(parseDetails([{ data: { viewer: { login: "alice" }, nodes: [{ id: "PR_a" }, null] } }, null, { data: { nodes: [{ id: "PR_b" }] } }]),
  { me: "alice", byId: { PR_a: { id: "PR_a" }, PR_b: { id: "PR_b" } } });

// Base: a stack, the repo's usual base (dim), or another base (stands out).
const heads = new Map([["acme/web\tfeat/one", { number: 10, author: "alice" }], ["acme/web\trelease-branch-2026-12-11", { number: 99, author: "release-bot" }]]);
const usual = new Map([["acme/web", "main"]]);
assert.deepEqual(baseOf({ repo: "acme/web", number: 11, base: "feat/one", author: "alice" }, heads, usual), { kind: "stack", text: "on #10", tip: "Stacked on #10 (feat/one): it merges after #10" });
assert.equal(baseOf({ repo: "acme/web", number: 11, base: "feat/one", author: "bob" }, heads, usual).kind, "other"); // someone else's branch: not your stack
assert.equal(baseOf({ repo: "acme/web", number: 12, base: "release-branch-2026-12-11", author: "alice" }, heads, usual).text, "→ release 12-11"); // the release PR's branch is no stack
assert.equal(baseOf({ repo: "acme/web", number: 12, base: "main" }, heads, usual).kind, "usual");
assert.equal(baseOf({ repo: "acme/web", number: 13, base: "release-branch-2026-12-11" }, heads, usual).text, "→ release 12-11");
assert.equal(baseOf({ repo: "acme/web", number: 13, base: "release-branch-2026-12-11" }, heads, usual).kind, "other");
assert.equal(baseOf({ repo: "acme/api", number: 14, base: "feat/one", author: "alice" }, heads, usual).kind, "other"); // same branch name, other repo: no stack

// withFocus on summarize's lists: rows with details gain `focus`; the rest, and everything without details, stay as they were.
const node = (number, extra = {}) => ({ id: `PR_${number}`, number, title: `t${number}`, url: `u${number}`, isDraft: false, headRefName: `feat/${number}`, isCrossRepository: false, reviewDecision: null,
  repository: { nameWithOwner: "acme/web" }, commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] }, updatedAt: `2026-12-0${number % 9 + 1}`, ...extra });
const reply = { data: { review: { nodes: [node(1)] }, mine: { nodes: [node(2), node(3), node(4, { isCrossRepository: true, headRefName: "main" })] }, involved: { nodes: [] }, reviewed: { nodes: [] } } };
const data = summarize(reply);
assert.equal(withFocus(data, null), data);                         // no details: the same object, so the card draws as before
assert.equal(withFocus(null, { byId: {} }), null);
const det = { me: "alice", byId: {
  PR_1: { id: "PR_1", baseRefName: "main", createdAt: "2026-12-08T12:00:00Z", additions: 1102, deletions: 18, author: { login: "bob" }, labels: { nodes: [{ name: "risk: 2 behaviour" }] } },
  PR_2: { id: "PR_2", baseRefName: "main", author: { login: "alice" }, reviewThreads: { nodes: [thread(user("carol"))] } },
  PR_3: { id: "PR_3", baseRefName: "feat/2", author: { login: "alice" } }, // stacked on #2
  // PR_4: no details (a failed chunk): drawn as before
} };
const f = withFocus(data, det, now);
assert.deepEqual(f.review[0].focus, {
  base: { kind: "usual", text: "→ main", tip: "Merges into main" },
  threads: { people: 0, bots: 0, mine: 0, by: [], botsBy: [] },
  reviewers: [], author: "bob", size: { add: 1102, del: 18 }, risk: "risk 2", age: "2 d",
});
const byNum = (n) => f.mine.find((p) => p.number === n);
assert.equal(byNum(2).focus.threads.people, 1);
assert.equal(byNum(3).focus.base.text, "on #2");
assert.equal(byNum(4).focus, undefined);
assert.equal(data.mine.find((p) => p.number === 2).focus, undefined); // the input is not changed

// gh exits 1 when GitHub adds `errors` (one id it can't resolve), but stdout still holds the rest.
const partial = { code: 1, stdout: JSON.stringify({ data: { viewer: { login: "alice" }, nodes: [null, { id: "PR_b" }] }, errors: [{ type: "NOT_FOUND" }] }), stderr: "gh: Could not resolve" };
assert.deepEqual(replyOf(partial).data.nodes[1], { id: "PR_b" });
assert.equal(replyOf({ code: 1, stdout: "", stderr: "HTTP 502" }), null);
assert.equal(replyOf({ code: 0, stdout: "{\"errors\":[{}]}" }), null);    // no data at all
assert.equal(replyOf(null), null);
console.log("ok");
