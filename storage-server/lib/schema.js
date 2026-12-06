// Storage server tables: stored files + the bot/channel configuration.
// Config lives in the database (not env vars) so bots and channels can be
// added/removed from the admin page with no redeploy.
async function ensureSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS files (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      app_id TEXT NOT NULL DEFAULT 'default',
      name TEXT NOT NULL,
      mime TEXT NOT NULL DEFAULT 'application/octet-stream',
      size BIGINT NOT NULL,
      sha256 TEXT,
      version TEXT,
      notes TEXT,
      downloads BIGINT NOT NULL DEFAULT 0,
      chunks JSONB NOT NULL,
      kind TEXT NOT NULL DEFAULT 'file',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS files_app_created_idx ON files (app_id, created_at DESC, id)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS files_created_idx ON files (created_at DESC, id)`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS storage_config (
      id INT PRIMARY KEY CHECK (id = 1),
      bot_tokens TEXT[] NOT NULL DEFAULT '{}',
      chat_ids TEXT[] NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  await pool.query(`INSERT INTO storage_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
}

module.exports = { ensureSchema };
