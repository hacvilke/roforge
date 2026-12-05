import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Isolate data + secret BEFORE importing app code (config reads env at import).
const authDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "roforge-auth-test-"));
process.env.ROFORGE_DATA_DIR = authDataDir;
after(() => fs.rmSync(authDataDir, { recursive: true, force: true }));
process.env.ROFORGE_SECRET = "unit-test-secret";
process.env.ROFORGE_TOKEN_TTL_MS = "3600000";

const { login, verifyToken, issueToken } = await import("../src/auth.js");
const { config } = await import("../src/config.js");

test("login creates a user and returns a valid token", () => {
  const out = login("alice", "password123");
  assert.ok(out.token.startsWith("rf1."));
  assert.equal(out.username, "alice");
  const verified = verifyToken(out.token);
  assert.ok(verified);
  assert.equal(verified.username, "alice");
});

test("login with wrong password for existing user fails", () => {
  login("alice", "password123");
  assert.throws(() => login("alice", "wrongpass99"), /Invalid username or password/);
});

test("username format is enforced", () => {
  assert.throws(() => login("a", "password123"), /Username/);
  assert.throws(() => login("bad name!", "password123"), /Username/);
});

test("password length is bounded before synchronous scrypt", () => {
  assert.throws(() => login("bob", "short"), /Password/);
  assert.throws(() => login("bob", "x".repeat(1025)), /Password/);
});

test("special object-property usernames are stored and checked as own keys", () => {
  for (const username of ["__proto__", "constructor", "prototype"]) {
    const out = login(username, "password123");
    assert.equal(verifyToken(out.token).username, username);
  }
});

test("user credential file is owner-only on POSIX", () => {
  if (process.platform === "win32") return;
  const stat = fs.statSync(path.join(authDataDir, "users.json"));
  assert.equal(stat.mode & 0o077, 0);
});

test("tampered token is rejected", () => {
  const { token } = login("carol", "password123");
  const parts = token.split(".");
  // flip a character in the signature
  parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  assert.equal(verifyToken(parts.join(".")), null);
});

test("forged payload with valid-looking format is rejected", () => {
  const payload = Buffer.from(JSON.stringify({ u: "mallory", iat: 0, exp: Date.now() + 999999999 })).toString("base64url");
  assert.equal(verifyToken(`rf1.${payload}.deadbeef`), null);
});

test("expired token is rejected", () => {
  const oldTtl = config.tokenTtlMs;
  config.tokenTtlMs = -1000;
  const { token } = login("dave", "password123");
  config.tokenTtlMs = oldTtl;
  assert.equal(verifyToken(token), null);
});

test("issueToken and verifyToken roundtrip", () => {
  const t = issueToken("erin");
  assert.equal(verifyToken(t).username, "erin");
});
