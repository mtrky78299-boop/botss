const express = require('express');
const session = require('express-session');
const path = require('path');
const dotenv = require('dotenv');
const axios = require('axios');
const { Client, GatewayIntentBits, PermissionsBitField } = require('discord.js');
const { 
  saveUser, getUser, getGuildSetting, setGuildSetting, 
  getAllGuildSettings, addBanLog, getBanLogs, initGuildSettings 
} = require('./database');

dotenv.config();

// ========== إعداد البوت ==========
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
  ]
});

client.once('ready', async () => {
  console.log(`✅ البوت شغال كـ: ${client.user.tag}`);
  console.log(`📡 متصل بـ ${client.guilds.cache.size} سيرفر`);
  client.user.setActivity("لوحة تحكم متعددة السيرفرات", { type: "WATCHING" });
});

client.login(process.env.DISCORD_TOKEN);

// ========== إعداد السيرفر (Express) ==========
const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// إعداد الجلسات (لتخزين بيانات تسجيل الدخول)
app.use(session({
  secret: process.env.SESSION_SECRET || 'my_secret_key_here',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 } // أسبوع
}));

// ========== OAuth2: تسجيل الدخول بـ Discord ==========

// رابط تسجيل الدخول
app.get('/auth/discord', (req, res) => {
  const redirectUri = process.env.REDIRECT_URI;
  const clientId = process.env.CLIENT_ID;
  const scope = 'identify guilds';
  
  const authUrl = `https://discord.com/api/oauth2/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scope}`;
  res.redirect(authUrl);
});

// معاودة الاتصال بعد تسجيل الدخول
app.get('/auth/discord/callback', async (req, res) => {
  const { code } = req.query;
  
  if (!code) {
    return res.redirect('/');
  }
  
  try {
    // استبدال الكود بـ Token
    const tokenResponse = await axios.post('https://discord.com/api/oauth2/token', 
      new URLSearchParams({
        client_id: process.env.CLIENT_ID,
        client_secret: process.env.CLIENT_SECRET,
        grant_type: 'authorization_code',
        code: code,
        redirect_uri: process.env.REDIRECT_URI,
      }).toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      }
    );
    
    const { access_token, refresh_token } = tokenResponse.data;
    
    // جلب معلومات المستخدم
    const userResponse = await axios.get('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${access_token}` }
    });
    
    const user = userResponse.data;
    
    // حفظ المستخدم في قاعدة البيانات
    await saveUser(
      user.id,
      `${user.username}#${user.discriminator}`,
      user.avatar,
      access_token,
      refresh_token
    );
    
    // حفظ معلومات الجلسة
    req.session.userId = user.id;
    req.session.username = `${user.username}#${user.discriminator}`;
    req.session.avatar = user.avatar;
    
    res.redirect('/dashboard');
    
  } catch (error) {
    console.error('OAuth Error:', error.response?.data || error.message);
    res.redirect('/');
  }
});

// تسجيل الخروج
app.get('/auth/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/');
});

// ========== API: جلب سيرفرات المستخدم ==========
app.get('/api/user/guilds', async (req, res) => {
  if (!req.session.userId) {
    return res.json({ success: false, error: 'غير مسجل الدخول' });
  }
  
  try {
    const user = await getUser(req.session.userId);
    if (!user) {
      return res.json({ success: false, error: 'مستخدم غير موجود' });
    }
    
    // جلب سيرفرات المستخدم
    const guildsResponse = await axios.get('https://discord.com/api/users/@me/guilds', {
      headers: { Authorization: `Bearer ${user.access_token}` }
    });
    
    const userGuilds = guildsResponse.data;
    
    // جلب سيرفرات البوت (الموجود فيها)
    const botGuilds = client.guilds.cache;
    
    // فلترة السيرفرات اللي المستخدم أدمن فيها والبوت موجود فيها
    const accessibleGuilds = userGuilds.filter(guild => {
      // المستخدم عنده صلاحيات إدارة سيرفر (Administrator أو Manage Server)
      const permissions = parseInt(guild.permissions);
      const isAdmin = (permissions & 0x8) === 0x8 || (permissions & 0x20) === 0x20;
      const botInGuild = botGuilds.has(guild.id);
      return isAdmin && botInGuild;
    });
    
    res.json({ success: true, guilds: accessibleGuilds });
    
  } catch (error) {
    console.error('Error fetching guilds:', error);
    res.json({ success: false, error: error.message });
  }
});

// ========== API: جلب جميع أعضاء سيرفر معين ==========
app.get('/api/guild/:guildId/members', async (req, res) => {
  if (!req.session.userId) {
    return res.json({ success: false, error: 'غير مسجل الدخول' });
  }
  
  const { guildId } = req.params;
  
  try {
    const guild = await client.guilds.fetch(guildId);
    if (!guild) {
      return res.json({ success: false, error: 'السيرفر غير موجود' });
    }
    
    // تهيئة الإعدادات الافتراضية للسيرفر إذا كانت جديدة
    await initGuildSettings(guildId, req.session.username);
    
    await guild.members.fetch();
    const members = guild.members.cache;
    
    const minAgeDays = parseInt(await getGuildSetting(guildId, 'min_account_age', '3'));
    const maxAgeDays = parseInt(await getGuildSetting(guildId, 'max_account_age', '14'));
    const nowDate = new Date();
    
    const allMembers = [];
    
    let count = 0;
    for (const [id, member] of members) {
      count++;
      if (count % 100 === 0) await delay(50);
      
      if (member.user.bot) continue;
      
      const accountAgeMs = nowDate - member.user.createdAt;
      const accountAgeDays = Math.floor(accountAgeMs / (1000 * 60 * 60 * 24));
      
      allMembers.push({
        id: member.user.id,
        name: member.user.tag,
        avatar: member.user.displayAvatarURL(),
        accountAgeDays: accountAgeDays,
        joinedAt: member.joinedAt,
        isAdmin: member.permissions.has(PermissionsBitField.Flags.Administrator)
      });
    }
    
    const fakeMembers = allMembers.filter(m => m.accountAgeDays < minAgeDays);
    const oldMembers = allMembers.filter(m => m.accountAgeDays > maxAgeDays);
    const normalMembers = allMembers.filter(m => m.accountAgeDays >= minAgeDays && m.accountAgeDays <= maxAgeDays);
    
    res.json({ 
      success: true, 
      allMembers: allMembers,
      fakeMembers: fakeMembers,
      oldMembers: oldMembers,
      normalMembers: normalMembers,
      stats: {
        total: allMembers.length,
        fake: fakeMembers.length,
        old: oldMembers.length,
        normal: normalMembers.length
      },
      settings: {
        minAge: minAgeDays,
        maxAge: maxAgeDays
      }
    });
    
  } catch (error) {
    console.error('خطأ:', error);
    res.json({ success: false, error: error.message });
  }
});

// ========== API: إعدادات السيرفر ==========
app.get('/api/guild/:guildId/settings', async (req, res) => {
  if (!req.session.userId) return res.json({ success: false, error: 'غير مسجل' });
  
  const { guildId } = req.params;
  const settings = await getAllGuildSettings(guildId);
  
  res.json({ 
    success: true, 
    settings: {
      minAge: settings.min_account_age || '3',
      maxAge: settings.max_account_age || '14',
      autoBan: settings.auto_ban_fake === 'true',
      logChannel: settings.log_channel || ''
    }
  });
});

app.post('/api/guild/:guildId/settings', async (req, res) => {
  if (!req.session.userId) return res.json({ success: false, error: 'غير مسجل' });
  
  const { guildId } = req.params;
  const { minAge, maxAge, autoBan, logChannel } = req.body;
  
  if (minAge) await setGuildSetting(guildId, 'min_account_age', minAge.toString(), req.session.username);
  if (maxAge) await setGuildSetting(guildId, 'max_account_age', maxAge.toString(), req.session.username);
  if (autoBan !== undefined) await setGuildSetting(guildId, 'auto_ban_fake', autoBan ? 'true' : 'false', req.session.username);
  if (logChannel !== undefined) await setGuildSetting(guildId, 'log_channel', logChannel, req.session.username);
  
  res.json({ success: true });
});

// ========== API: حظر عضو ==========
app.post('/api/guild/:guildId/ban', async (req, res) => {
  if (!req.session.userId) return res.json({ success: false, error: 'غير مسجل' });
  
  const { guildId } = req.params;
  const { userId, userName, accountAgeDays, reason } = req.body;
  
  try {
    const guild = await client.guilds.fetch(guildId);
    const member = await guild.members.fetch(userId);
    
    if (!member) {
      return res.json({ success: false, error: 'العضو غير موجود' });
    }
    
    const banReason = reason || `حظر بواسطة ${req.session.username} - عمر الحساب: ${accountAgeDays} يوم`;
    await member.ban({ reason: banReason });
    await addBanLog(guildId, userId, userName, accountAgeDays, banReason, req.session.username);
    
    res.json({ success: true, message: `تم حظر ${userName}` });
    
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// ========== API: حظر متعدد ==========
app.post('/api/guild/:guildId/ban-multiple', async (req, res) => {
  if (!req.session.userId) return res.json({ success: false, error: 'غير مسجل' });
  
  const { guildId } = req.params;
  const { members, reason } = req.body;
  const guild = await client.guilds.fetch(guildId);
  const results = [];
  
  for (let i = 0; i < members.length; i++) {
    try {
      const member = await guild.members.fetch(members[i].id);
      if (member && !member.user.bot) {
        const banReason = reason || `حظر جماعي بواسطة ${req.session.username}`;
        await member.ban({ reason: banReason });
        await addBanLog(guildId, members[i].id, members[i].name, members[i].accountAgeDays, banReason, req.session.username);
        results.push({ success: true, user: members[i].name });
        if (i < members.length - 1) await delay(500);
      }
    } catch (err) {
      results.push({ success: false, user: members[i].name, error: err.message });
    }
  }
  
  res.json({ success: true, results });
});

// ========== API: سجل الحظر ==========
app.get('/api/guild/:guildId/logs', async (req, res) => {
  if (!req.session.userId) return res.json({ success: false, error: 'غير مسجل' });
  
  const { guildId } = req.params;
  const logs = await getBanLogs(guildId, 200);
  res.json({ success: true, logs });
});

// ========== التحقق من حالة تسجيل الدخول ==========
app.get('/api/auth/status', (req, res) => {
  if (req.session.userId) {
    res.json({ 
      success: true, 
      user: {
        id: req.session.userId,
        username: req.session.username,
        avatar: req.session.avatar
      }
    });
  } else {
    res.json({ success: false });
  }
});

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// تشغيل السيرفر
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🌐 لوحة التحكم شغالة على: http://localhost:${PORT}`);
});