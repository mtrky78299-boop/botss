const { Client, GatewayIntentBits, Events, PermissionsBitField } = require('discord.js');
const dotenv = require('dotenv');
const { addKickLog, getSetting } = require('./database');

dotenv.config();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent,
  ]
});

client.once(Events.ClientReady, async () => {
  console.log(`✅ logged in as ${client.user.tag}`);
  
  // تعيين الحالة
  client.user.setActivity("مراقبة الحسابات الوهمية", { type: "WATCHING" });
});

// مراقبة الأعضاء الجدد
client.on(Events.GuildMemberAdd, async (member) => {
  // تجنب طرد الأدمن أو المالك
  if (member.user.bot) return;
  if (member.permissions.has(PermissionsBitField.Flags.Administrator)) return;
  
  // جلب الحد الأدنى لعمر الحساب من الإعدادات
  const minAgeDays = parseInt(await getSetting('min_account_age') || '3');
  
  // حساب عمر الحساب بالأيام
  const accountCreatedAt = member.user.createdAt;
  const now = new Date();
  const accountAgeMs = now - accountCreatedAt;
  const accountAgeDays = Math.floor(accountAgeMs / (1000 * 60 * 60 * 24));
  
  console.log(`👤 عضو جديد: ${member.user.tag} | عمر الحساب: ${accountAgeDays} يوم | الحد: ${minAgeDays} يوم`);
  
  // إذا كان الحساب أصغر من الحد المسموح
  if (accountAgeDays < minAgeDays) {
    try {
      const userName = `${member.user.username}#${member.user.discriminator}`;
      
      // طرد العضو
      await member.kick(`حساب وهمي - عمر الحساب أقل من ${minAgeDays} أيام (العمر الفعلي: ${accountAgeDays} يوم)`);
      
      // تسجيل العملية في قاعدة البيانات
      await addKickLog(member.user.id, userName, accountAgeDays, 'Auto-Kick (System)');
      
      console.log(`✅ تم طرد: ${userName} (عمر الحساب: ${accountAgeDays} يوم)`);
      
      // إرسال إشعار لقناة السجلات (اختياري)
      const logChannel = member.guild.channels.cache.find(ch => ch.name === 'anti-fake-logs');
      if (logChannel) {
        await logChannel.send(`🚫 **تم طرد عضو وهمي**\n👤 المستخدم: ${userName}\n📅 عمر الحساب: ${accountAgeDays} يوم\n⚙️ السبب: حساب أقل من ${minAgeDays} أيام`);
      }
      
    } catch (error) {
      console.error(`❌ فشل طرد العضو: ${error.message}`);
    }
  }
});

// أوامر البوت (للسيطرة عن طريق الديسكورد)
client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;
  if (!message.content.startsWith('!')) return;
  
  const args = message.content.slice(1).split(' ');
  const command = args[0].toLowerCase();
  
  // أمر لجلب آخر 5 طرد
  if (command === 'lastkicks') {
    const { getKickLogs } = require('./database');
    const logs = await getKickLogs(5);
    
    if (logs.length === 0) {
      return message.reply('📭 لا يوجد سجلات طرد حتى الآن.');
    }
    
    let reply = '**📋 آخر 5 حالات طرد:**\n';
    logs.forEach(log => {
      reply += `\n👤 ${log.user_name} | عمر الحساب: ${log.account_age_days} يوم | 🕒 ${new Date(log.kicked_at).toLocaleString()}`;
    });
    message.reply(reply);
  }
  
  // أمر لتغيير الحد الأدنى للعمر
  if (command === 'setminage' && args[1]) {
    const newAge = parseInt(args[1]);
    if (isNaN(newAge) || newAge < 0) {
      return message.reply('⚠️ الرجاء إدخال رقم صحيح (عدد الأيام).');
    }
    
    const { setSetting } = require('./database');
    await setSetting('min_account_age', newAge.toString());
    message.reply(`✅ تم تغيير الحد الأدنى لعمر الحساب إلى ${newAge} يوم/أيام.`);
  }
});

client.login(process.env.DISCORD_TOKEN);