"use strict";
// Storage config unit tests (no database or Telegram needed).
// Run: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const { validateBotToken, validateChatId, maskToken } = require("../lib/config");

test("validateBotToken accepts BotFather-shaped tokens only", () => {
  assert.equal(validateBotToken("123456789:AAEokxampleTokenValue1234567890"), true);
  assert.equal(validateBotToken("111111:short"), false);
  assert.equal(validateBotToken("not-a-token"), false);
  assert.equal(validateBotToken(""), false);
  assert.equal(validateBotToken(undefined), false);
  assert.equal(validateBotToken(" 123456789:AAEokxampleTokenValue1234567890 "), true);
});

test("validateChatId accepts Telegram numeric ids", () => {
  assert.equal(validateChatId("-1001234567890"), true);
  assert.equal(validateChatId("123456789"), true);
  assert.equal(validateChatId("-100"), false);
  assert.equal(validateChatId("channel-name"), false);
  assert.equal(validateChatId(""), false);
});

test("maskToken never exposes the usable secret", () => {
  const token = "123456789:AAEokxampleTokenValue1234567890";
  const masked = maskToken(token);
  assert.ok(masked.startsWith("123456789:"));
  assert.ok(masked.endsWith("7890"));
  assert.equal(masked.includes("AAEokxample"), false);
  assert.equal(masked.length < token.length, true);
});
