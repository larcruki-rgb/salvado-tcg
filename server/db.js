// PostgreSQL アクセス層（Neon想定）。旧better-sqlite3版から移植。
// 全関数は Promise を返す（非同期）。接続は DATABASE_URL 環境変数から。
const { Pool } = require('pg');

let pool = null;
let schemaReady = null;

function getPool() {
  if (pool) return pool;
  const cs = process.env.DATABASE_URL;
  if (!cs) throw new Error('DATABASE_URL が未設定です');
  pool = new Pool({
    connectionString: cs,
    // Neon等マネージドPostgresはSSL必須
    // ローカル開発(localhost)はSSLなし。Neon等マネージドはSSL必須
    ssl: /localhost|127\.0\.0\.1/.test(cs) ? false : { rejectUnauthorized: false },
    max: 5,
  });
  return pool;
}

async function q(text, params) {
  const p = getPool();
  await ensureSchema();
  return p.query(text, params);
}

// スキーマは初回アクセス時に一度だけ作成
function ensureSchema() {
  if (schemaReady) return schemaReady;
  // 失敗した時は控えを捨てる。捨てないと、起動時にDBへ繋げなかった場合、DBが復旧した後も「失敗した結果」を使い回して、再起動するまで何も読めなくなる
  schemaReady = initSchema().catch(e => { schemaReady = null; throw e; });
  return schemaReady;
}

async function initSchema() {
  const p = getPool();
  await p.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      display_name TEXT,
      created_at TIMESTAMPTZ DEFAULT now(),
      last_login_at TIMESTAMPTZ DEFAULT now(),
      auth_provider TEXT,
      auth_external_id TEXT,
      auth_token TEXT
    );

    CREATE TABLE IF NOT EXISTS app_master (
      app_id TEXT PRIMARY KEY,
      app_name TEXT,
      config TEXT
    );

    CREATE TABLE IF NOT EXISTS user_app_state (
      user_id TEXT NOT NULL REFERENCES users(id),
      app_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT,
      updated_at TIMESTAMPTZ DEFAULT now(),
      PRIMARY KEY (user_id, app_id, key)
    );

    CREATE TABLE IF NOT EXISTS user_inventory (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      app_id TEXT NOT NULL,
      item_type TEXT NOT NULL,
      item_id TEXT NOT NULL,
      quantity INTEGER DEFAULT 1,
      acquired_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE (user_id, app_id, item_type, item_id)
    );

    CREATE TABLE IF NOT EXISTS user_achievements (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      app_id TEXT NOT NULL,
      achievement_id TEXT NOT NULL,
      unlocked_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE (user_id, app_id, achievement_id)
    );

    CREATE TABLE IF NOT EXISTS user_daily (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      app_id TEXT NOT NULL,
      date TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      progress INTEGER DEFAULT 0,
      completed BOOLEAN DEFAULT FALSE,
      UNIQUE (user_id, app_id, date, mission_id)
    );

    CREATE TABLE IF NOT EXISTS match_history (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      app_id TEXT NOT NULL DEFAULT 'tcg',
      mode TEXT NOT NULL,
      result TEXT NOT NULL,
      detail TEXT,
      played_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS user_decks (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      slot INTEGER NOT NULL,
      name TEXT,
      deck_data TEXT,
      updated_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE (user_id, slot)
    );

    CREATE INDEX IF NOT EXISTS idx_match_history_user ON match_history(user_id, app_id);
    CREATE INDEX IF NOT EXISTS idx_match_history_played ON match_history(played_at);
    CREATE INDEX IF NOT EXISTS idx_user_inventory_user ON user_inventory(user_id, app_id);
    CREATE INDEX IF NOT EXISTS idx_user_daily_user ON user_daily(user_id, app_id, date);

    INSERT INTO app_master (app_id, app_name) VALUES ('tcg', 'サルベドTCG')
      ON CONFLICT (app_id) DO NOTHING;
  `);

  // === アカウント機能(メール+パスワード) 2026-08 追加 ===
  // 既存の匿名ID(p_xxx)はそのまま。アカウントは u_xxx のIDで別ユーザーとして扱う(過去データ移行なし)。
  await p.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uq ON users (lower(email)) WHERE email IS NOT NULL;

    CREATE TABLE IF NOT EXISTS user_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT now(),
      last_used_at TIMESTAMPTZ DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions (user_id);

    -- アカウント同士でプレイヤー名の重複を禁止(大文字小文字は区別しない)。ゲスト(p_)は対象外
    CREATE UNIQUE INDEX IF NOT EXISTS users_account_name_uq ON users (lower(display_name)) WHERE email IS NOT NULL AND display_name IS NOT NULL;

    CREATE TABLE IF NOT EXISTS user_name_changes (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      old_name TEXT,
      new_name TEXT,
      changed_at TIMESTAMPTZ DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS user_name_changes_user_idx ON user_name_changes (user_id, changed_at);

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS app_events (
      id SERIAL PRIMARY KEY,
      ts TIMESTAMPTZ DEFAULT now(),
      device TEXT,
      user_id TEXT,
      event TEXT NOT NULL,
      meta JSONB
    );
    CREATE INDEX IF NOT EXISTS idx_app_events_ts ON app_events(ts);
    CREATE INDEX IF NOT EXISTS idx_app_events_device ON app_events(device, event);

    CREATE TABLE IF NOT EXISTS password_resets (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    );
  `);
}

// === Users ===

async function upsertUser(playerId, displayName) {
  if (!playerId) return;
  // アカウント(u_)の表示名は /auth/name 経由でしか変えない(重複禁止・回数制限を素通りさせないため)。
  // 対戦参加時に送られてくる名前で上書きするのはゲスト(p_)だけ。
  if (String(playerId).startsWith('u_')) {
    await q('UPDATE users SET last_login_at = now() WHERE id = $1', [playerId]);
    return;
  }
  await q(`
    INSERT INTO users (id, display_name, last_login_at)
    VALUES ($1, $2, now())
    ON CONFLICT (id) DO UPDATE SET
      display_name = COALESCE(EXCLUDED.display_name, users.display_name),
      last_login_at = now()
  `, [playerId, displayName || null]);
}

async function getUser(playerId) {
  const r = await q('SELECT * FROM users WHERE id = $1', [playerId]);
  return r.rows[0] || null;
}

// === Match History ===

async function recordMatch(userId, mode, result, detail) {
  if (!userId) return;
  await q(`
    INSERT INTO match_history (user_id, app_id, mode, result, detail)
    VALUES ($1, 'tcg', $2, $3, $4)
  `, [userId, mode, result, detail ? JSON.stringify(detail) : null]);
}

// 先行・後攻ごとの勝敗(対人戦)。detail に first が入っている記録だけを数える(2026-11-30 の抽選より後の対戦)。
// 1試合につき勝った側・負けた側の2行があるので、試合数は勝った側の行で数える。reasons は終わり方ごとの内訳
async function firstPlayerStats(days) {
  const r = await q(`
    SELECT result, detail FROM match_history
    WHERE app_id = 'tcg' AND mode = 'ranked' AND detail LIKE '%"first":%' AND played_at >= now() - $1::interval
  `, [days + ' days']);
  return tallyFirstPlayer(r.rows);
}
function tallyFirstPlayer(rows) {
  const out = { games: 0, firstWins: 0, secondWins: 0, firstWinRate: null, loseRows: { first: 0, second: 0 }, reasons: {}, turns: { n: 0, sum: 0, avg: null } };
  for (const row of rows) {
    let d; try { d = JSON.parse(row.detail); } catch (e) { continue; }
    if (!d || typeof d.first !== 'boolean') continue;
    if (row.result === 'win') {
      out.games++;
      if (d.first) out.firstWins++; else out.secondWins++;
      const k = d.reason || 'life';
      if (!out.reasons[k]) out.reasons[k] = { firstWins: 0, secondWins: 0 };
      out.reasons[k][d.first ? 'firstWins' : 'secondWins']++;
      if (typeof d.turn === 'number') { out.turns.n++; out.turns.sum += d.turn; }
    } else if (row.result === 'lose') {
      out.loseRows[d.first ? 'first' : 'second']++; // 突き合わせ用(勝った側の行が無い試合があれば、ここで差が出る)
    }
  }
  if (out.games > 0) out.firstWinRate = Math.round(out.firstWins / out.games * 1000) / 10;
  if (out.turns.n > 0) out.turns.avg = Math.round(out.turns.sum / out.turns.n * 10) / 10;
  delete out.turns.sum;
  return out;
}

async function getRankingFromDb(days) {
  let query = `
    SELECT m.user_id, MAX(u.display_name) as name,
      SUM(CASE WHEN result='win' THEN 1 ELSE 0 END) as wins,
      SUM(CASE WHEN result='lose' THEN 1 ELSE 0 END) as losses,
      COUNT(*) as total
    FROM match_history m
    JOIN users u ON u.id = m.user_id
    WHERE m.app_id = 'tcg' AND m.mode = 'ranked'
  `;
  const params = [];
  if (days) {
    params.push(days + ' days');
    query += ` AND m.played_at >= now() - $${params.length}::interval`;
  }
  query += ` GROUP BY m.user_id ORDER BY wins DESC, total ASC LIMIT 100`;
  const r = await q(query, params);
  return r.rows.map(row => {
    const wins = Number(row.wins), losses = Number(row.losses), total = Number(row.total);
    return { playerId: row.user_id, name: row.name || row.user_id, wins, losses, total, rate: total > 0 ? Math.round(wins / total * 100) : 0 };
  });
}

async function getEndlessRankingFromDb(days) {
  let query = `
    SELECT m.user_id, MAX(u.display_name) as name,
      MAX((detail::json->>'stage')::int) as best_stage
    FROM match_history m
    JOIN users u ON u.id = m.user_id
    WHERE m.app_id = 'tcg' AND m.mode = 'endless'
  `;
  const params = [];
  if (days) {
    params.push(days + ' days');
    query += ` AND m.played_at >= now() - $${params.length}::interval`;
  }
  query += ` GROUP BY m.user_id ORDER BY best_stage DESC NULLS LAST LIMIT 100`;
  const r = await q(query, params);
  return r.rows.map(row => ({ playerId: row.user_id, name: row.name || row.user_id, stage: Number(row.best_stage) || 0 }));
}

// === User App State ===

async function getAppState(userId, appId, key) {
  const r = await q('SELECT value FROM user_app_state WHERE user_id = $1 AND app_id = $2 AND key = $3', [userId, appId, key]);
  return r.rows[0] ? r.rows[0].value : null;
}

async function setAppState(userId, appId, key, value) {
  await q(`
    INSERT INTO user_app_state (user_id, app_id, key, value, updated_at)
    VALUES ($1, $2, $3, $4, now())
    ON CONFLICT (user_id, app_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `, [userId, appId, key, typeof value === 'string' ? value : JSON.stringify(value)]);
}

// === 到達〜初戦〜対人〜再訪の計測(app_events) ===
async function addEvent(device, userId, event, meta) {
  await q('INSERT INTO app_events (device, user_id, event, meta) VALUES ($1, $2, $3, $4)', [device || null, userId || null, event, meta ? JSON.stringify(meta) : null]);
}
// 直近 days 日の段階別の数。新規＝その期間に初めて「open」が記録された端末
async function funnel(days) {
  const r = await q(`
    WITH firsts AS (
      SELECT device, MIN(ts) AS first_ts, (array_agg(user_id ORDER BY ts))[1] AS first_user
      FROM app_events WHERE event = 'open' AND device IS NOT NULL GROUP BY device
    ),
    newdev AS (SELECT * FROM firsts WHERE first_ts >= now() - ($1 || ' days')::interval),
    opened AS (SELECT COUNT(DISTINCT device) AS n FROM app_events WHERE event = 'open' AND ts >= now() - ($1 || ' days')::interval),
    tut AS (SELECT COUNT(DISTINCT device) AS n FROM app_events e JOIN newdev d USING (device) WHERE e.event = 'tutorial_end'),
    played AS (SELECT COUNT(DISTINCT d.device) AS n FROM newdev d JOIN match_history m ON m.user_id = d.first_user AND m.played_at >= d.first_ts),
    ranked AS (SELECT COUNT(DISTINCT d.device) AS n FROM newdev d JOIN match_history m ON m.user_id = d.first_user AND m.mode = 'ranked' AND m.played_at >= d.first_ts),
    back AS (SELECT COUNT(DISTINCT d.device) AS n FROM newdev d JOIN app_events e ON e.device = d.device AND e.event = 'open' AND e.ts >= d.first_ts + interval '6 days')
    SELECT (SELECT n FROM opened) AS opened, (SELECT COUNT(*) FROM newdev) AS new_devices, (SELECT n FROM tut) AS tutorial_done,
           (SELECT n FROM played) AS played, (SELECT n FROM ranked) AS ranked, (SELECT n FROM back) AS returned
  `, [String(days)]);
  const x = r.rows[0] || {};
  const num = v => parseInt(v, 10) || 0;
  return { days, opened: num(x.opened), newDevices: num(x.new_devices), tutorialDone: num(x.tutorial_done), played: num(x.played), ranked: num(x.ranked), returned: num(x.returned) };
}

// === アプリ全体の設定(強制更新の最低版など) ===
async function getSetting(key) {
  const r = await q('SELECT value FROM app_settings WHERE key = $1', [key]);
  return r.rows[0] ? r.rows[0].value : null;
}
async function setSetting(key, value) {
  await q(`INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, value]);
}

// === カードの使用権の解除(item_type='card_unlock') ===
// addInventoryItem は重複時に数量を加算するので使わない。解除は「あるか無いか」だけ。

async function getUnlockedCards(userId) {
  const r = await q("SELECT item_id FROM user_inventory WHERE user_id = $1 AND app_id = 'tcg' AND item_type = 'card_unlock'", [userId]);
  return r.rows.map(x => x.item_id);
}

// 解除済みカードと、解除した端末(ゲスト用。端末の鍵のハッシュ)をまとめて読む
async function getUnlockInfo(userId) {
  const r = await q("SELECT item_type, item_id FROM user_inventory WHERE user_id = $1 AND app_id = 'tcg' AND item_type IN ('card_unlock', 'unlock_device', 'unlock_device_card')", [userId]);
  const pick = t => r.rows.filter(x => x.item_type === t).map(x => x.item_id);
  // deviceCards は「端末のハッシュ:カードID」(2026-11-10から。その端末で実際にクリアして得たカードだけ)
  return { cards: pick('card_unlock'), devices: pick('unlock_device'), deviceCards: pick('unlock_device_card') };
}

// カード(複数)と端末の記録を1文で入れる(=全部入るか、全部入らないか)。既にあるものは何もしない。
// 戻り値: { cards: 今回新しく入ったカードID, deviceAdded: 端末の記録が今回新しく入ったか, deviceCardsAdded: この端末で今回新しく解除になったカードID }。deviceHash は null 可(アカウント)
async function unlockCards(userId, cardIds, deviceHash) {
  const r = await q(`
    WITH dev AS (
      INSERT INTO user_inventory (user_id, app_id, item_type, item_id, quantity)
      SELECT $1, 'tcg', 'unlock_device', $3::text, 1 WHERE $3::text IS NOT NULL
      ON CONFLICT (user_id, app_id, item_type, item_id) DO NOTHING
      RETURNING item_id
    ), devcards AS (
      INSERT INTO user_inventory (user_id, app_id, item_type, item_id, quantity)
      SELECT $1, 'tcg', 'unlock_device_card', $3::text || ':' || x, 1 FROM unnest($2::text[]) AS x WHERE $3::text IS NOT NULL
      ON CONFLICT (user_id, app_id, item_type, item_id) DO NOTHING
      RETURNING item_id
    ), cards AS (
      INSERT INTO user_inventory (user_id, app_id, item_type, item_id, quantity)
      SELECT $1, 'tcg', 'card_unlock', x, 1 FROM unnest($2::text[]) AS x
      ON CONFLICT (user_id, app_id, item_type, item_id) DO NOTHING
      RETURNING item_id
    )
    SELECT 'card' AS kind, item_id FROM cards UNION ALL SELECT 'dev' AS kind, item_id FROM dev UNION ALL SELECT 'devcard' AS kind, item_id FROM devcards
  `, [userId, cardIds, deviceHash || null]);
  return { cards: r.rows.filter(x => x.kind === 'card').map(x => x.item_id), deviceAdded: r.rows.some(x => x.kind === 'dev'), deviceCardsAdded: r.rows.filter(x => x.kind === 'devcard').map(x => x.item_id.split(':').slice(1).join(':')) };
}

// === Inventory ===

async function addInventoryItem(userId, appId, itemType, itemId, quantity) {
  quantity = quantity || 1;
  await q(`
    INSERT INTO user_inventory (user_id, app_id, item_type, item_id, quantity)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (user_id, app_id, item_type, item_id) DO UPDATE SET quantity = user_inventory.quantity + EXCLUDED.quantity
  `, [userId, appId, itemType, itemId, quantity]);
}

async function getInventory(userId, appId, itemType) {
  let query = 'SELECT item_type, item_id, quantity, acquired_at FROM user_inventory WHERE user_id = $1 AND app_id = $2';
  const params = [userId, appId];
  if (itemType) { params.push(itemType); query += ` AND item_type = $${params.length}`; }
  const r = await q(query, params);
  return r.rows;
}

// === Achievements ===

async function unlockAchievement(userId, appId, achievementId) {
  const r = await q(`
    INSERT INTO user_achievements (user_id, app_id, achievement_id)
    VALUES ($1, $2, $3)
    ON CONFLICT (user_id, app_id, achievement_id) DO NOTHING
  `, [userId, appId, achievementId]);
  return r.rowCount > 0;
}

async function getAchievements(userId, appId) {
  const r = await q('SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = $1 AND app_id = $2', [userId, appId]);
  return r.rows;
}

// === Daily Missions ===

async function getDailyProgress(userId, appId, date) {
  const r = await q('SELECT mission_id, progress, completed FROM user_daily WHERE user_id = $1 AND app_id = $2 AND date = $3', [userId, appId, date]);
  return r.rows;
}

async function updateDailyProgress(userId, appId, date, missionId, progress, completed) {
  await q(`
    INSERT INTO user_daily (user_id, app_id, date, mission_id, progress, completed)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (user_id, app_id, date, mission_id) DO UPDATE SET progress = EXCLUDED.progress, completed = EXCLUDED.completed
  `, [userId, appId, date, missionId, progress, !!completed]);
}

// === Decks ===

async function saveUserDeck(userId, slot, name, deckData) {
  await q(`
    INSERT INTO user_decks (user_id, slot, name, deck_data, updated_at)
    VALUES ($1, $2, $3, $4, now())
    ON CONFLICT (user_id, slot) DO UPDATE SET name = EXCLUDED.name, deck_data = EXCLUDED.deck_data, updated_at = now()
  `, [userId, slot, name, typeof deckData === 'string' ? deckData : JSON.stringify(deckData)]);
}

async function getUserDecks(userId) {
  const r = await q('SELECT slot, name, deck_data, updated_at FROM user_decks WHERE user_id = $1 ORDER BY slot', [userId]);
  return r.rows;
}

// === アカウント(メール+パスワード) ===

async function getUserByEmail(email) {
  const r = await q('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  return r.rows[0] || null;
}

async function createAccount(id, email, passwordHash, displayName) {
  await q(`
    INSERT INTO users (id, display_name, email, password_hash, auth_provider, last_login_at)
    VALUES ($1, $2, $3, $4, 'password', now())
  `, [id, displayName || null, email, passwordHash]);
}

async function updatePassword(userId, passwordHash) {
  await q('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, passwordHash]);
}

async function updateDisplayName(userId, displayName) {
  const cur = await getUser(userId);
  await q('UPDATE users SET display_name = $2 WHERE id = $1', [userId, displayName]);
  await q('INSERT INTO user_name_changes (user_id, old_name, new_name) VALUES ($1, $2, $3)', [userId, cur ? cur.display_name : null, displayName]);
}

async function getAllAccountNames() {
  const r = await q('SELECT display_name FROM users WHERE email IS NOT NULL AND display_name IS NOT NULL', []);
  return r.rows.map(x => x.display_name);
}

// アカウント間で同じ名前が既に使われているか
async function isDisplayNameTaken(displayName, excludeUserId) {
  const r = await q(`SELECT id FROM users WHERE email IS NOT NULL AND lower(display_name) = lower($1) AND id <> $2 LIMIT 1`, [displayName, excludeUserId || '']);
  return r.rows.length > 0;
}

// アカウント(メール登録済み)を表示名から引く。先行テストの指定用
async function getAccountIdByName(displayName) {
  const r = await q(`SELECT id FROM users WHERE email IS NOT NULL AND id LIKE 'u\\_%' AND lower(display_name) = lower($1) LIMIT 1`, [displayName]);
  return r.rows[0] ? r.rows[0].id : null;
}

// 直近N日間の名前変更履歴(古い順)
async function getRecentNameChanges(userId, days) {
  const r = await q(`SELECT changed_at FROM user_name_changes WHERE user_id = $1 AND changed_at > now() - ($2 || ' days')::interval ORDER BY changed_at`, [userId, String(days)]);
  return r.rows.map(x => x.changed_at);
}

async function createSession(userId, token) {
  await q('INSERT INTO user_sessions (token, user_id) VALUES ($1, $2)', [token, userId]);
  await q('UPDATE users SET last_login_at = now() WHERE id = $1', [userId]);
}

async function getUserByToken(token) {
  if (!token) return null;
  const r = await q(`
    SELECT u.* FROM user_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = $1
  `, [token]);
  const u = r.rows[0] || null;
  if (u) q('UPDATE user_sessions SET last_used_at = now() WHERE token = $1', [token]).catch(() => {});
  return u;
}

async function deleteSession(token) {
  await q('DELETE FROM user_sessions WHERE token = $1', [token]);
}

async function deleteAllSessions(userId) {
  await q('DELETE FROM user_sessions WHERE user_id = $1', [userId]);
}

async function createPasswordReset(userId, token, expiresAt) {
  await q('DELETE FROM password_resets WHERE user_id = $1', [userId]);
  await q('INSERT INTO password_resets (token, user_id, expires_at) VALUES ($1, $2, $3)', [token, userId, expiresAt]);
}

// 有効なリセットトークンなら user_id を返して使い捨てにする
async function consumePasswordReset(token) {
  const r = await q('DELETE FROM password_resets WHERE token = $1 AND expires_at > now() RETURNING user_id', [token]);
  return r.rows[0] ? r.rows[0].user_id : null;
}

async function getUserStats(userId) {
  const r = await q(`
    SELECT mode, result, count(*)::int AS n FROM match_history
    WHERE user_id = $1 GROUP BY mode, result
  `, [userId]);
  const stats = { wins: 0, losses: 0, cpuWins: 0, cpuLosses: 0, questWins: 0, bossWins: 0, endless: 0 };
  r.rows.forEach(row => {
    if (row.mode === 'ranked') { if (row.result === 'win') stats.wins += row.n; else stats.losses += row.n; }
    else if (row.mode === 'cpu') { if (row.result === 'win') stats.cpuWins += row.n; else stats.cpuLosses += row.n; }
    else if (row.mode === 'quest' && row.result === 'win') stats.questWins += row.n;
    else if (row.mode === 'boss' && row.result === 'win') stats.bossWins += row.n;
    else if (row.mode === 'endless') stats.endless += row.n;
  });
  return stats;
}

// アカウント削除: 紐付くデータを全部消す(ストア規約対応)
async function deleteAccount(userId) {
  const p = getPool();
  await ensureSchema();
  const c = await p.connect();
  try {
    await c.query('BEGIN');
    for (const t of ['match_history', 'user_name_changes', 'user_decks', 'user_app_state', 'user_inventory', 'user_achievements', 'user_daily', 'user_sessions', 'password_resets']) {
      await c.query(`DELETE FROM ${t} WHERE user_id = $1`, [userId]);
    }
    await c.query('DELETE FROM users WHERE id = $1', [userId]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

async function deleteUserDeck(userId, slot) {
  await q('DELETE FROM user_decks WHERE user_id = $1 AND slot = $2', [userId, slot]);
}

module.exports = {
  getPool, initSchema,
  getUserByEmail, createAccount, updatePassword, updateDisplayName, isDisplayNameTaken, getRecentNameChanges, getAllAccountNames,
  createSession, getUserByToken, deleteSession, deleteAllSessions,
  createPasswordReset, consumePasswordReset, getUserStats, deleteAccount, deleteUserDeck,
  upsertUser, getUser,
  recordMatch, getRankingFromDb, getEndlessRankingFromDb, firstPlayerStats, tallyFirstPlayer,
  getAppState, setAppState,
  addInventoryItem, getInventory,
  getUnlockedCards, getUnlockInfo, unlockCards,
  getSetting, setSetting, getAccountIdByName,
  addEvent, funnel,
  unlockAchievement, getAchievements,
  getDailyProgress, updateDailyProgress,
  saveUserDeck, getUserDecks,
};
