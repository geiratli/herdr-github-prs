// Run: node lib/thread-link.test.js
// Where a click on the thread chip goes: the last comment of the first open thread the chip counts.
import assert from "node:assert";
import { detailsQuery, threadLink, withFocus } from "./focus.js";

const user = (login) => ({ __typename: "User", login });
const bot = (login) => ({ __typename: "Bot", login });
const thread = (author, url, isResolved = false) => ({ isResolved, comments: { nodes: [{ author, url }] } });
const d = (...threads) => ({ reviewThreads: { nodes: threads } });

// A person's last word first, then a bot's, then yours; the list order breaks a tie.
assert.equal(threadLink(d(thread(bot("review-bot"), "u-bot"), thread(user("alice"), "u-mine"), thread(user("bob"), "u-bob"), thread(user("carol"), "u-carol")), "alice"), "u-bob");
assert.equal(threadLink(d(thread(user("alice"), "u-mine"), thread(bot("review-bot"), "u-bot")), "alice"), "u-bot");
assert.equal(threadLink(d(thread(user("alice"), "u-mine")), "alice"), "u-mine");
// Resolved threads, a missing url and a deleted account (no author: a person, as threadsOf counts it).
assert.equal(threadLink(d(thread(user("bob"), "u-old", true), thread(user("carol"), undefined), thread(null, "u-ghost")), "alice"), "u-ghost");
assert.equal(threadLink(d(thread(user("bob"), "u-old", true)), "alice"), null);
assert.equal(threadLink({}, "alice"), null);
assert.equal(threadLink(d(null), "alice"), null);
// The details query asks for the url.
assert.ok(detailsQuery(["PR_a"]).includes("author { __typename login } url"));

// withFocus adds `link` only when there is one.
const node = (number) => ({ id: `PR_${number}`, number, repo: "acme/web", url: `u${number}`, headRef: `feat/${number}`, cross: false, draft: false, ci: "SUCCESS", decision: null, ready: false, reasons: [] });
const data = { review: [], other: [], fix: 0, ready: 0, mine: [node(1), node(2)] };
const f = withFocus(data, { me: "alice", byId: { PR_1: { id: "PR_1", ...d(thread(user("bob"), "https://github.com/acme/web/pull/1#discussion_r9")) }, PR_2: { id: "PR_2" } } }, 0);
assert.equal(f.mine.find((p) => p.number === 1).focus.link, "https://github.com/acme/web/pull/1#discussion_r9");
assert.equal("link" in f.mine.find((p) => p.number === 2).focus, false);
console.log("ok");
