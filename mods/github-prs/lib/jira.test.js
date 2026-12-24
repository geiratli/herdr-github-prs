// Run: node lib/jira.test.js
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert";
import { ticketsOf } from "./jira.js";
import { columnsOf } from "./board.js";
import { narrow } from "./search.js";

const t = (n, category = "new", extra = {}) => ({ key: `ACME-${n}`, title: `Ticket ${n}`, status: "", category, type: "Task", url: "", level: 0, assigned: true, parent: null, subs: [], ...extra });
const sub = (n, category = "new") => ({ key: `ACME-${n}`, title: `Sub ${n}`, status: "", category });
const pr = (title, headRef = "x") => ({ title, headRef, url: title, repo: "acme/web", number: 1 });
const stages = (issues, prs = []) => Object.fromEntries(ticketsOf(issues, prs).map((x) => [x.key, x.stage]));

assert.deepEqual(stages([t(1), t(2, "indeterminate")]), { "ACME-1": "todo", "ACME-2": "doing" });
// Its PR takes over, named in the title or the branch; ACME-1 is not ACME-12.
assert.deepEqual(stages([t(1), t(2), t(12)], [pr("[ACME-12] Fix"), pr("Fix", "acme-2-fix-login")]), { "ACME-1": "todo" });
// Nobody assigned: up for grabs. Those come last. An epic is no ticket, and does not hide its children.
assert.deepEqual(Object.entries(stages([t(3, "indeterminate", { assigned: false }), t(4, "new", { parent: "ACME-9" }), t(9, "new", { level: 1 })])), [["ACME-4", "todo"], ["ACME-3", "todo"]]);

// A story: one card, until every unfinished sub-task has a PR.
const story = t(20, "new", { subs: [sub(21), sub(22), sub(23, "done")] });
const all = [story, t(21, "new", { level: -1, parent: "ACME-20" }), t(22, "new", { level: -1, parent: "ACME-20" })];
const [one, ...none] = ticketsOf(all, [pr("[ACME-21] a")]);
assert.deepEqual([one.key, one.stage, one.inPr, one.done, none.length], ["ACME-20", "doing", 1, 1, 0]);
assert.deepEqual(ticketsOf(all, [pr("[ACME-21] a"), pr("[ACME-22] b")]), []);
assert.deepEqual(stages([t(30, "new", { subs: [sub(31), sub(32)] })]), { "ACME-30": "todo" });
assert.deepEqual(stages([t(30, "new", { subs: [sub(31, "indeterminate")] })]), { "ACME-30": "doing" });
assert.deepEqual(stages([t(41, "new", { level: -1, parent: "ACME-40" })]), { "ACME-41": "todo" }); // its parent isn't listed

// On the board, and found by a search, by a sub-task's words too. Without Jira both columns are empty, so hidden.
const data = { review: [], mine: [], other: [], tickets: ticketsOf([story, t(1)], []) };
const keys = (d) => columnsOf(d, []).flatMap((c) => c.items.map((x) => `${c.id} ${x.key}`));
assert.deepEqual(keys(data), ["todo ticket:ACME-1", "doing ticket:ACME-20"]);
assert.deepEqual(keys(narrow(data, "sub 22")), ["doing ticket:ACME-20"]);
assert.deepEqual(keys({ review: [], mine: [], other: [] }), []);
// helpers/jira.py: a ticket's text keeps its formatting, and nothing in it can load or run anything.
const clean = (body, form) => JSON.parse(execFileSync("python3", ["-B", "-c",
  "import sys, json; sys.path.insert(0, sys.argv[1]); import jira; print(json.dumps(jira.text(sys.argv[2], sys.argv[3])))",
  fileURLToPath(new URL("../helpers", import.meta.url)), body, form], { encoding: "utf8" })).text;
const IMAGE = "[Image: open the ticket in Jira to see it]";
assert.equal(clean('<p onclick="x()">Hi <span data-type="mention">@bob</span>, 1 &lt; 2<script>bad()</script></p><iframe src="https://x.example"></iframe>', "html"), "<p>Hi @bob, 1 &lt; 2</p>");
assert.equal(clean('<a href="https://a.example/?x=1&amp;y=2" style="z">l</a>', "html"), '<a href="https://a.example/?x=1&amp;y=2">l</a>');
assert.equal(clean('<figure data-type="media"><img src="https://x.example/a.png"></figure><img src="https://x.example/b.png">', "html"), `<p>${IMAGE}</p>${IMAGE}`);
assert.equal(clean("see ![shot](https://x.example/a.png) <cup>", "markdown"), "see \\[Image: open the ticket in Jira to see it\\] <cup>");
console.log("ok");
