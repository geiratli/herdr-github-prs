// Run: node lib/version.test.js
// The card offers any GitHub release newer than main.js's VERSION. A release that forgot to bump it would be offered
// again after every update, so VERSION must match the newest released section of CHANGELOG.md.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const version = /^const VERSION = "([^"]+)";/m.exec(read("../main.js"))?.[1];
const released = /^## v(\d+\.\d+\.\d+) - \d{4}-\d{2}-\d{2}$/m.exec(read("../../../CHANGELOG.md"))?.[1];
assert.ok(version, "main.js has no VERSION");
assert.ok(released, "CHANGELOG.md has no released section");
assert.equal(version, released, "bump VERSION in main.js to the newest CHANGELOG.md release");
