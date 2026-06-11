const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const db = new sqlite3.Database(path.join(__dirname, 'logs.db'));

db.serialize(() => {
  // جدول المستخدمين (لحفظ جلسات الدخول)
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      avatar TEXT,
      access_token TEXT,
      refresh_token TEXT,
      last_login TEXT
    )
  `);
  
  // جدول إعدادات كل سيرفر
  db.run(`
    CREATE TABLE IF NOT EXISTS guild_settings (
      guild_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT,
      PRIMARY KEY (guild_id, key)
    )
  `);
  
  // جدول سجل الحظر (مع guild_id)
  db.run(`
    CREATE TABLE IF NOT EXISTS ban_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      account_age_days INTEGER,
      reason TEXT,
      banned_by TEXT,
      banned_at TEXT NOT NULL
    )
  `);
  
  // الإعدادات الافتراضية لأي سيرفر جديد
  const defaultSettings = [
    { key: 'min_account_age', value: '3' },
    { key: 'max_account_age', value: '14' },
    { key: 'auto_ban_fake', value: 'false' },
    { key: 'log_channel', value: '' }
  ];
});

// ========== دوال المستخدمين ==========
function saveUser(userId, username, avatar, accessToken, refreshToken) {
  return new Promise((resolve, reject) => {
    const lastLogin = new Date().toISOString();
    db.run(
      `INSERT OR REPLACE INTO users 
       (user_id, username, avatar, access_token, refresh_token, last_login) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, username, avatar, accessToken, refreshToken, lastLogin],
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}

function getUser(userId) {
  return new Promise((resolve, reject) => {
    db.get("SELECT * FROM users WHERE user_id = ?", [userId], (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

// ========== دوال إعدادات السيرفر ==========
async function getGuildSetting(guildId, key, defaultValue = '3') {
  return new Promise((resolve, reject) => {
    db.get(
      "SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?",
      [guildId, key],
      (err, row) => {
        if (err) reject(err);
        else resolve(row ? row.value : defaultValue);
      }
    );
  });
}

async function setGuildSetting(guildId, key, value, updatedBy = 'system') {
  return new Promise((resolve, reject) => {
    const updatedAt = new Date().toISOString();
    db.run(
      `INSERT OR REPLACE INTO guild_settings (guild_id, key, value, updated_by, updated_at) 
       VALUES (?, ?, ?, ?, ?)`,
      [guildId, key, value, updatedBy, updatedAt],
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}

async function getAllGuildSettings(guildId) {
  return new Promise((resolve, reject) => {
    db.all(
      "SELECT key, value FROM guild_settings WHERE guild_id = ?",
      [guildId],
      (err, rows) => {
        if (err) reject(err);
        else {
          const settings = {};
          rows.forEach(row => { settings[row.key] = row.value; });
          resolve(settings);
        }
      }
    );
  });
}

// ========== دوال سجل الحظر ==========
function addBanLog(guildId, userId, userName, accountAgeDays, reason, bannedBy) {
  return new Promise((resolve, reject) => {
    const bannedAt = new Date().toISOString();
    db.run(
      `INSERT INTO ban_logs (guild_id, user_id, user_name, account_age_days, reason, banned_by, banned_at) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [guildId, userId, userName, accountAgeDays, reason, bannedBy, bannedAt],
      function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      }
    );
  });
}

function getBanLogs(guildId, limit = 200) {
  return new Promise((resolve, reject) => {
    db.all(
      "SELECT * FROM ban_logs WHERE guild_id = ? ORDER BY banned_at DESC LIMIT ?",
      [guildId, limit],
      (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      }
    );
  });
}

// دالة لتجهيز الإعدادات الافتراضية لأي سيرفر جديد
async function initGuildSettings(guildId, updatedBy = 'system') {
  const defaults = [
    { key: 'min_account_age', value: '3' },
    { key: 'max_account_age', value: '14' },
    { key: 'auto_ban_fake', value: 'false' },
    { key: 'log_channel', value: '' }
  ];
  
  for (const setting of defaults) {
    const existing = await getGuildSetting(guildId, setting.key, null);
    if (existing === null) {
      await setGuildSetting(guildId, setting.key, setting.value, updatedBy);
    }
  }
}

module.exports = {
  db,
  saveUser,
  getUser,
  getGuildSetting,
  setGuildSetting,
  getAllGuildSettings,
  addBanLog,
  getBanLogs,
  initGuildSettings
};