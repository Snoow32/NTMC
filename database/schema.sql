PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS guild_settings (
  guild_id TEXT PRIMARY KEY,

  audit_active INTEGER NOT NULL DEFAULT 0
    CHECK (audit_active IN (0, 1)),

  audit_channel_id TEXT,

  audit_delete_after INTEGER NOT NULL DEFAULT 0
    CHECK (audit_delete_after >= 0),

  welcome_channel_id TEXT,

  autorole_user_role_id TEXT,

  autorole_user_active INTEGER NOT NULL DEFAULT 0
    CHECK (autorole_user_active IN (0, 1)),

  autorole_bot_role_id TEXT,

  autorole_bot_active INTEGER NOT NULL DEFAULT 0
    CHECK (autorole_bot_active IN (0, 1)),

  music_channel_id TEXT,

  pubg_news_active INTEGER NOT NULL DEFAULT 0
    CHECK (pubg_news_active IN (0, 1)),

  pubg_news_channel_id TEXT,

  pubg_news_last_news_id TEXT,

  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE IF NOT EXISTS blocked_channels (
  guild_id TEXT NOT NULL,

  channel_id TEXT NOT NULL,

  PRIMARY KEY (
    guild_id,
    channel_id
  ),

  FOREIGN KEY (guild_id)
    REFERENCES guild_settings(guild_id)
    ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS autokick_rules (
  guild_id TEXT NOT NULL,

  user_id TEXT NOT NULL,

  target_id TEXT NOT NULL,

  active INTEGER NOT NULL DEFAULT 1
    CHECK (active IN (0, 1)),

  PRIMARY KEY (
    guild_id,
    user_id,
    target_id
  ),

  FOREIGN KEY (guild_id)
    REFERENCES guild_settings(guild_id)
    ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS pubg_rank_players (
  guild_id TEXT NOT NULL,

  account_id TEXT NOT NULL,

  nick TEXT NOT NULL COLLATE NOCASE,

  added_at TEXT,

  added_by TEXT,

  PRIMARY KEY (
    guild_id,
    account_id
  ),

  UNIQUE (
    guild_id,
    nick
  ),

  FOREIGN KEY (guild_id)
    REFERENCES guild_settings(guild_id)
    ON DELETE CASCADE
);


CREATE INDEX IF NOT EXISTS idx_blocked_channels_guild
  ON blocked_channels(guild_id);


CREATE INDEX IF NOT EXISTS idx_autokick_rules_guild_active
  ON autokick_rules(
    guild_id,
    active
  );


CREATE INDEX IF NOT EXISTS idx_pubg_rank_players_guild_nick
  ON pubg_rank_players(
    guild_id,
    nick
  );

-- Notificações de status: independentes das listas do configManager.
-- CREATE IF NOT EXISTS também atualiza instalações existentes sem recriar dados.
CREATE TABLE IF NOT EXISTS bot_status_channels (
  guild_id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_status_runtime (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  run_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('running', 'clean', 'failed')),
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);
