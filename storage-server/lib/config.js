// Bot/channel configuration, stored in Postgres so it can be changed from
// the admin page at runtime — no env edits, no redeploy.
//
// Precedence: a saved row in storage_config wins. Only when that row is
// still empty do TELEGRAM_BOT_TOKENS / TELEGRAM_CHAT_IDS env vars seed it
// (one time, on first boot), so existing env-based setups keep working.
const { TelegramPool } = require("./telegram");
const { HttpError } = require("./http");

const BOT_TOKEN_RE = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;
const CHAT_ID_RE = /^-?\d{5,}$/; // channels look like -1001234567890

const state = { tokens: [], chatIds: [], pool: null, db: null };

function validateBotToken(token) {
  return typeof token === "string" && BOT_TOKEN_RE.test(token.trim());
}

function validateChatId(chatId) {
  return typeof chatId === "string" && CHAT_ID_RE.test(chatId.trim());
}

// "123456:AAE…xyz" -> "123456:…wxyz" (never returns the usable secret)
function maskToken(token) {
  const t = String(token || "");
  const id = t.split(":")[0] || "?";
  return `${id}:…${t.slice(-4)}`;
}

function splitEnv(v) {
  return (v || "").split(",").map((s) => s.trim()).filter(Boolean);
}

function rebuildPool() {
  state.pool = state.tokens.length && state.chatIds.length ? new TelegramPool(state.tokens, state.chatIds) : null;
  return state.pool;
}

async function persist() {
  await state.db.query(
    `UPDATE storage_config SET bot_tokens = $1, chat_ids = $2, updated_at = NOW() WHERE id = 1`,
    [state.tokens, state.chatIds]
  );
  rebuildPool();
}

async function init(db) {
  state.db = db;
  const { rows } = await db.query("SELECT bot_tokens, chat_ids FROM storage_config WHERE id = 1");
  let tokens = rows[0]?.bot_tokens || [];
  let chatIds = rows[0]?.chat_ids || [];
  if (!tokens.length && !chatIds.length) {
    tokens = splitEnv(process.env.TELEGRAM_BOT_TOKENS || process.env.TELEGRAM_BOT_TOKEN).filter(validateBotToken);
    chatIds = splitEnv(process.env.TELEGRAM_CHAT_IDS || process.env.TELEGRAM_CHAT_ID).filter(validateChatId);
    if (tokens.length || chatIds.length) {
      state.tokens = tokens;
      state.chatIds = chatIds;
      await persist();
      console.log(`Seeded storage config from env: ${tokens.length} bot(s), ${chatIds.length} channel(s)`);
      return state;
    }
  }
  state.tokens = tokens;
  state.chatIds = chatIds;
  rebuildPool();
  return state;
}

function getPool() {
  return state.pool;
}

function publicConfig() {
  return {
    bots: state.tokens.map((t) => ({ id: t.split(":")[0], masked: maskToken(t) })),
    chatIds: [...state.chatIds],
    telegramReady: !!state.pool,
    botCount: state.tokens.length,
    channelCount: state.chatIds.length,
  };
}

async function addBot(token) {
  const t = String(token || "").trim();
  if (!validateBotToken(t)) throw new HttpError(400, "Bot token doesn't look like a BotFather token (digits:letters)");
  if (state.tokens.includes(t)) throw new HttpError(409, "That bot is already added");
  state.tokens.push(t);
  await persist();
  return publicConfig();
}

async function removeBot(id) {
  const before = state.tokens.length;
  state.tokens = state.tokens.filter((t) => t.split(":")[0] !== String(id));
  if (state.tokens.length === before) throw new HttpError(404, "Bot not found");
  await persist();
  return publicConfig();
}

async function addChannel(chatId) {
  const c = String(chatId || "").trim();
  if (!validateChatId(c)) throw new HttpError(400, "Channel id must look like -1001234567890");
  if (state.chatIds.includes(c)) throw new HttpError(409, "That channel is already added");
  state.chatIds.push(c);
  await persist();
  return publicConfig();
}

async function removeChannel(chatId) {
  const before = state.chatIds.length;
  state.chatIds = state.chatIds.filter((c) => c !== String(chatId));
  if (state.chatIds.length === before) throw new HttpError(404, "Channel not found");
  await persist();
  return publicConfig();
}

// Replace the whole config (used by the admin page's bulk save).
async function replaceConfig({ botTokens, chatIds }) {
  const tokens = (botTokens || []).map((t) => String(t).trim()).filter(Boolean);
  const chats = (chatIds || []).map((c) => String(c).trim()).filter(Boolean);
  for (const t of tokens) if (!validateBotToken(t)) throw new HttpError(400, `Invalid bot token: ${maskToken(t)}`);
  for (const c of chats) if (!validateChatId(c)) throw new HttpError(400, `Invalid channel id: ${c}`);
  state.tokens = [...new Set(tokens)];
  state.chatIds = [...new Set(chats)];
  await persist();
  return publicConfig();
}

// Ask Telegram who a token belongs to. Throws (with .status 400) if invalid.
async function telegramBotInfo(token) {
  const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
  const json = await res.json().catch(() => ({}));
  if (!json?.ok) throw new HttpError(400, `Telegram rejected that token: ${json?.description || `HTTP ${res.status}`}`);
  return { id: json.result.id, username: json.result.username, name: json.result.first_name };
}

module.exports = {
  init, getPool, publicConfig, addBot, removeBot, addChannel, removeChannel,
  replaceConfig, validateBotToken, validateChatId, maskToken, telegramBotInfo,
};
