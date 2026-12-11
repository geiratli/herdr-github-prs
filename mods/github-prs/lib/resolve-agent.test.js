// Run: node lib/resolve-agent.test.js
// The agent "Resolve conflicts" starts: Claude Code on Sonnet, not its default model.
import assert from "node:assert";
import { RESOLVE_MODEL, resolveAgent } from "./focus.js";

const agent = (key, name, run, installed = true) => ({ key, name, run, installed });
const claude = agent("claude", "Claude Code", ["claude"]);
const codex = agent("codex", "Codex", ["codex", "--no-daemon"]);

assert.equal(RESOLVE_MODEL, "sonnet");
// Claude Code installed: it runs on Sonnet, even when another agent comes first in the list.
assert.deepEqual(resolveAgent([codex, claude]), { name: "Claude Code (Sonnet)", run: ["claude", "--model", "sonnet"], key: "claude" });
// The list's own entry stays as it is: the row menu's plain "Claude Code" keeps the default model.
assert.deepEqual(claude.run, ["claude"]);
// Claude Code not installed: the first installed agent, unchanged.
assert.deepEqual(resolveAgent([{ ...claude, installed: false }, codex]), { name: "Codex", run: ["codex", "--no-daemon"], key: "codex" });
// No agent installed: none.
assert.equal(resolveAgent([{ ...claude, installed: false }]), null);
assert.equal(resolveAgent([]), null);
