// Run: node lib/ship.test.js
import assert from "node:assert";
import { branchOf, reposFor, shipTask } from "./ship.js";
import { ticketsOf } from "./jira.js";

const t = (title, key = "ACME-12") => ({ key, title, url: `https://acme.example/browse/${key}` });
assert.equal(branchOf(t("[web-app] Fix login: it's “broken” / slow")), "ACME-12-fix-login-it-s-broken-slow");
assert.equal(branchOf(t("Åäö")), "ACME-12");                       // nothing left for a slug
assert.ok(branchOf(t("word ".repeat(40))).length <= 48);
assert.ok(/^[\w-]+$/.test(branchOf(t("--upload-pack=x; rm -rf ~ `id` $(id)"))));

const repos = ["api", "docs", "web", "web-app"].map((name) => ({ name }));
const order = (title) => reposFor(t(title), repos).map((r) => r.name);
assert.deepEqual(order("[web] Fix"), ["web", "api", "docs", "web-app"]);
assert.deepEqual(order("Speed up web-app"), ["web-app", "web", "api", "docs"]); // the longest name it holds
assert.deepEqual(order("Anything"), ["api", "docs", "web", "web-app"]);

const task = (extra) => shipTask({ ticket: t("Fix\nlogin\u001b[A"), repo: "web-app", branch: "ACME-12-fix-login", base: "origin/main", path: "/w/a b", ask: true, reviewer: ["claude", "--model", "x y"], login: "", ...extra });
assert.ok(!/\p{C}/u.test(task()));                                   // one line, no control characters: it is typed into a terminal
assert.ok(task().includes("Wait for my OK"));
assert.ok(!task({ ask: false }).includes("Wait for my OK"));
assert.ok(task().includes(`--cwd '/w/a b' claude --model 'x y' "`));
assert.ok(task().includes("draft PR into main"));
assert.ok(!task().includes("GH_TOKEN"));
assert.ok(task({ login: "bob" }).includes("gh auth token --user bob"));

// A shipped ticket is in progress at once, a story when one of its sub-tasks was shipped, until the PR takes over.
const issue = { ...t("Fix"), status: "To Do", category: "new", type: "Task", level: 0, assigned: false, parent: null, subs: [] };
const stage = (i, prs, ships) => ticketsOf([i], prs, ships).map((x) => x.stage);
assert.deepEqual(stage(issue, [], {}), ["todo"]);
assert.deepEqual(stage(issue, [], { "ACME-12": {} }), ["doing"]);
assert.deepEqual(stage({ ...issue, assigned: true, subs: [{ key: "ACME-13", title: "", status: "", category: "new" }] }, [], { "ACME-13": {} }), ["doing"]);
assert.deepEqual(stage(issue, [{ title: "[ACME-12] Fix" }], { "ACME-12": {} }), []);
console.log("ok");
