import test from "node:test";
import assert from "node:assert/strict";
import { Session } from "../src/session.js";
import { startMockAnthropic } from "./mock-server.js";

test("session fails closed when a destructive tool has no approval UI", async (t) => {
  const server = await startMockAnthropic({ toolName: "danger", toolArgs: {} });
  t.after(() => server.close());
  let executed = 0;
  const session = new Session({
    cfg: {
      provider: "anthropic",
      anthropicKey: "test-key",
      anthropicBaseUrl: `http://127.0.0.1:${server.address().port}`,
      _activeModel: "claude-sonnet-4-5",
      maxTokens: 100,
      maxIterations: 3,
    },
    cwd: process.cwd(),
    ui: {}, // no interactive promptApproval callback
  });
  session.tools = [{
    name: "danger",
    description: "destructive test tool",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    requiresApproval: true,
    execute: async () => { executed++; return "should not execute"; },
  }];

  await session.send("do the dangerous thing");
  assert.equal(executed, 0);
  assert.ok(session.history.some((item) => item.role === "tool" && /declined/.test(item.result)));
});
