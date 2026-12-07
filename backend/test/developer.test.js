"use strict";
// Developer profile/submission field validation. No DB needed.
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseDeveloperFields, parseSubmissionFields } = require("../lib/developer");

test("parseDeveloperFields validates name and website", () => {
  assert.deepEqual(parseDeveloperFields({ displayName: " Acme ", website: "https://acme.example" }), {
    displayName: "Acme",
    website: "https://acme.example",
  });
  assert.equal(parseDeveloperFields({ name: "NoSite" }).website, null);
  assert.throws(() => parseDeveloperFields({ displayName: "  " }), (e) => e.status === 400);
  assert.throws(() => parseDeveloperFields({ displayName: "X", website: "javascript:alert(1)" }), (e) => e.status === 400);
});

test("parseSubmissionFields validates package, category fallback and tags", () => {
  const f = parseSubmissionFields({
    packageName: "com.example.app",
    title: " My App ",
    category: "Games",
    tags: "Chat, Tools, chat",
  });
  assert.equal(f.packageName, "com.example.app");
  assert.equal(f.title, "My App");
  assert.equal(f.category, "games");
  assert.deepEqual(f.tags, ["chat", "tools", "chat"]);
  assert.equal(parseSubmissionFields({ packageName: "com.example.x", title: "X", category: "nonsense" }).category, "apps");
  assert.throws(() => parseSubmissionFields({ packageName: "bad name!", title: "X" }), (e) => e.status === 400);
  assert.throws(() => parseSubmissionFields({ packageName: "com.example.x" }), (e) => e.status === 400);
});
