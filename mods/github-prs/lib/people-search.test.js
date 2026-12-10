// Run: node lib/people-search.test.js
// The search finds a PR by its people too, once the details are in: author, reviewers, and who wrote last on a thread.
import assert from "node:assert";
import { narrow } from "./search.js";

const none = { people: 0, bots: 0, mine: 0, by: [], botsBy: [] };
const pr = (number, title, focus) => ({ number, title, repo: "acme/web", url: `u${number}`, headRef: `feat/${number}`, reasons: [], ...(focus ? { focus } : {}) });
const data = {
  review: [pr(1, "Fix login", { author: "bob", reviewers: [{ login: "alice" }], threads: none })],
  mine: [
    pr(2, "Add charts", { author: "alice", reviewers: [{ login: "carol-k" }, { login: "acme/web-team" }], threads: none }),
    pr(3, "Docs", { author: "alice", reviewers: [], threads: { ...none, people: 1, by: ["dave"], bots: 1, botsBy: ["review-bot"] } }),
    pr(4, "No details yet"),
  ],
  other: [], fix: 0, ready: 0,
};
const nums = (s) => [...s.review, ...s.mine, ...s.other].map((p) => p.number);
assert.deepEqual(nums(narrow(data, "bob")), [1]);            // the author
assert.deepEqual(nums(narrow(data, "carol")), [2]);          // part of a reviewer's login
assert.deepEqual(nums(narrow(data, "web-team")), [2]);       // a team
assert.deepEqual(nums(narrow(data, "dave")), [3]);           // wrote last on an open thread
assert.deepEqual(nums(narrow(data, "review-bot")), [3]);
assert.deepEqual(nums(narrow(data, "alice docs")), [3]);     // a person and a title word together
assert.deepEqual(nums(narrow(data, "details")), [4]);        // a row without details still matches its title
console.log("ok");
