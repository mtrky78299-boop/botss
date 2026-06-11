let currentGuildId = null;
let allMembersData = [];
let currentFilter = 'all';
let currentDisplayMembers = [];

// التحقق من حالة تسجيل الدخول
async function checkAuth() {
  const res = await fetch('/api/auth/status');
  const data = await res.json();
  
  if (!data.success) {
    window.location.href = '/';
    return false;
  }
  
  document.getElementById('userName').textContent = data.user.username;
  return true;
}

// تحميل قائمة السيرفرات
async function loadGuilds() {
  const res = await fetch('/api/user/guilds');
  const data = await res.json();
  
  if (!data.success || data.guilds.length === 0) {
    document.getElementById('guildSelect').innerHTML = '<option value="">لا توجد سيرفرات - تأكد أن البوت مضاف إلى سيرفراتك</option>';
    return;
  }
  
  const select = document.getElementById('guildSelect');
  select.innerHTML = '<option value="">-- اختر سيرفر --</option>' + 
    data.guilds.map(g => `<option value="${g.id}">${g.name}</option>`).join('');
}

// تحميل بيانات السيرفر المحدد
async function loadGuildData() {
  const guildId = document.getElementById('guildSelect').value;
  if (!guildId) {
    alert('الرجاء اختيار سيرفر');
    return;
  }
  
  currentGuildId = guildId;
  document.getElementById('dashboardContent').style.display = 'block';
  
  // تحميل الإعدادات
  await loadSettings();
  await loadMembers();
  await loadLogs();
}

// تحميل إعدادات السيرفر
async function loadSettings() {
  const res = await fetch(`/api/guild/${currentGuildId}/settings`);
  const data = await res.json();
  
  if (data.success) {
    document.getElementById('minAgeInput').value = data.settings.minAge;
    document.getElementById('maxAgeInput').value = data.settings.maxAge;
    document.getElementById('autoBanInput').checked = data.settings.autoBan;
    document.getElementById('logChannelInput').value = data.settings.logChannel;
  }
}

// حفظ الإعدادات
async function saveSettings() {
  const settings = {
    minAge: document.getElementById('minAgeInput').value,
    maxAge: document.getElementById('maxAgeInput').value,
    autoBan: document.getElementById('autoBanInput').checked,
    logChannel: document.getElementById('logChannelInput').value
  };
  
  await fetch(`/api/guild/${currentGuildId}/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings)
  });
  
  alert('✅ تم حفظ الإعدادات');
  await loadMembers(); // إعادة تحميل الأعضاء لتطبيق الفلتر الجديد
}

// تحميل الأعضاء
async function loadMembers() {
  const res = await fetch(`/api/guild/${currentGuildId}/members`);
  const data = await res.json();
  
  if (!data.success) {
    alert('خطأ: ' + data.error);
    return;
  }
  
  allMembersData = data.allMembers;
  
  document.getElementById('totalCount').textContent = data.stats.total;
  document.getElementById('fakeCount').textContent = data.stats.fake;
  document.getElementById('oldCount').textContent = data.stats.old;
  document.getElementById('normalCount').textContent = data.stats.normal;
  
  applyFilter(currentFilter);
}

// تطبيق الفلتر
function applyFilter(filter) {
  currentFilter = filter;
  
  const minAge = parseInt(document.getElementById('minAgeInput').value);
  const maxAge = parseInt(document.getElementById('maxAgeInput').value);
  
  switch(filter) {
    case 'fake':
      currentDisplayMembers = allMembersData.filter(m => m.accountAgeDays < minAge);
      break;
    case 'old':
      currentDisplayMembers = allMembersData.filter(m => m.accountAgeDays > maxAge);
      break;
    case 'normal':
      currentDisplayMembers = allMembersData.filter(m => m.accountAgeDays >= minAge && m.accountAgeDays <= maxAge);
      break;
    default:
      currentDisplayMembers = [...allMembersData];
  }
  
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.classList.remove('active');
    if (btn.getAttribute('data-filter') === filter) btn.classList.add('active');
  });
  
  const banAllBtn = document.getElementById('banAllFilteredBtn');
  if (currentDisplayMembers.length > 0 && filter !== 'all') {
    banAllBtn.style.display = 'inline-block';
    banAllBtn.onclick = () => banMultiple(currentDisplayMembers);
  } else {
    banAllBtn.style.display = 'none';
  }
  
  renderMembersTable();
}

// عرض جدول الأعضاء
function renderMembersTable() {
  const tbody = document.getElementById('membersTableBody');
  const searchTerm = document.getElementById('searchMember').value.toLowerCase();
  const minAge = parseInt(document.getElementById('minAgeInput').value);
  const maxAge = parseInt(document.getElementById('maxAgeInput').value);
  
  let filtered = currentDisplayMembers;
  if (searchTerm) {
    filtered = filtered.filter(m => m.name.toLowerCase().includes(searchTerm) || m.id.includes(searchTerm));
  }
  
  document.getElementById('memberCount').textContent = `(${filtered.length} من ${currentDisplayMembers.length})`;
  
  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="loading">لا يوجد أعضاء</td></tr>';
    return;
  }
  
  tbody.innerHTML = filtered.map(member => {
    let badge = '';
    if (member.accountAgeDays < minAge) badge = '<span class="badge-fake">🆕 جديد</span>';
    else if (member.accountAgeDays > maxAge) badge = '<span class="badge-old">📜 قديم</span>';
    else badge = '<span class="badge-normal">✅ عادي</span>';
    
    return `<tr data-user-id="${member.id}" data-user-name="${escapeHtml(member.name)}" data-age="${member.accountAgeDays}">
      <td><input type="checkbox" class="member-checkbox" data-id="${member.id}"></td>
      <td><img src="${member.avatar}" class="avatar" onerror="this.src='https://cdn.discordapp.com/embed/avatars/0.png'"></td>
      <td><strong>${escapeHtml(member.name)}</strong></td>
      <td><code>${member.id}</code></td>
      <td>${member.accountAgeDays} يوم</td>
      <td>${member.joinedAt ? new Date(member.joinedAt).toLocaleDateString('ar-EG') : 'غير معروف'}</td>
      <td>${badge}</td>
      <td><button class="ban-btn" onclick="banMember('${member.id}', '${escapeHtml(member.name)}', ${member.accountAgeDays})">🔨 حظر</button></td>
    </tr>`;
  }).join('');
  
  setupCheckboxEvents();
}

// حظر عضو واحد
async function banMember(userId, userName, accountAgeDays) {
  if (!confirm(`⚠️ هل أنت متأكد من حظر ${userName}؟`)) return;
  
  const res = await fetch(`/api/guild/${currentGuildId}/ban`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, userName, accountAgeDays, reason: 'حظر يدوي' })
  });
  
  const data = await res.json();
  if (data.success) {
    alert(`✅ تم حظر ${userName}`);
    await loadMembers();
    await loadLogs();
  } else {
    alert('❌ فشل الحظر: ' + data.error);
  }
}

// حظر عدة أعضاء
async function banMultiple(members) {
  if (members.length === 0) return;
  if (!confirm(`⚠️ حظر ${members.length} عضواً؟`)) return;
  
  const res = await fetch(`/api/guild/${currentGuildId}/ban-multiple`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ members, reason: 'حظر جماعي' })
  });
  
  const data = await res.json();
  if (data.success) {
    alert(`✅ تم حظر ${data.results.filter(r => r.success).length} عضواً`);
    await loadMembers();
    await loadLogs();
  }
}

// حظر المختارين
function banSelected() {
  const checkboxes = document.querySelectorAll('.member-checkbox:checked');
  if (checkboxes.length === 0) return alert('اختر أعضاء أولاً');
  
  const selected = [];
  checkboxes.forEach(cb => {
    const row = cb.closest('tr');
    selected.push({
      id: row.getAttribute('data-user-id'),
      name: row.getAttribute('data-user-name'),
      accountAgeDays: parseInt(row.getAttribute('data-age'))
    });
  });
  
  banMultiple(selected);
}

// إعدادات الـ Checkboxes
function setupCheckboxEvents() {
  const selectAll = document.getElementById('selectAllCheckbox');
  const checkboxes = document.querySelectorAll('.member-checkbox');
  
  const updateCount = () => {
    const checked = document.querySelectorAll('.member-checkbox:checked').length;
    document.getElementById('selectedCount').textContent = checked;
    document.getElementById('banSelectedBtn').disabled = checked === 0;
  };
  
  if (selectAll) selectAll.onclick = () => { checkboxes.forEach(cb => cb.checked = selectAll.checked); updateCount(); };
  checkboxes.forEach(cb => cb.onchange = updateCount);
  updateCount();
}

// تحميل سجل الحظر
async function loadLogs(search = '') {
  const res = await fetch(`/api/guild/${currentGuildId}/logs`);
  const data = await res.json();
  if (!data.success) return;
  
  let logs = data.logs;
  if (search) logs = logs.filter(l => l.user_name.includes(search) || l.user_id.includes(search));
  
  const tbody = document.getElementById('logsBody');
  if (logs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="loading">لا توجد سجلات</td></tr>';
    return;
  }
  
  tbody.innerHTML = logs.map(l => `<tr>
    <td>${escapeHtml(l.user_name)}</td><td><code>${l.user_id}</code></td>
    <td>${l.account_age_days} يوم</td><td>${escapeHtml(l.reason || '-')}</td>
    <td>${escapeHtml(l.banned_by || 'غير معروف')}</td>
    <td>${new Date(l.banned_at).toLocaleString('ar-EG')}</td>
  </tr>`).join('');
}

function escapeHtml(text) { const div = document.createElement('div'); div.textContent = text; return div.innerHTML; }

// ربط الأحداث
document.getElementById('guildSelect').addEventListener('change', () => document.getElementById('loadGuildBtn').style.display = 'inline-block');
document.getElementById('loadGuildBtn').addEventListener('click', loadGuildData);
document.getElementById('saveSettingsBtn').addEventListener('click', saveSettings);
document.getElementById('refreshLogsBtn').addEventListener('click', () => loadLogs());
document.getElementById('searchLogs').addEventListener('input', (e) => loadLogs(e.target.value));
document.getElementById('searchMember').addEventListener('input', () => renderMembersTable());
document.getElementById('banSelectedBtn').addEventListener('click', banSelected);
document.querySelectorAll('.filter-btn').forEach(btn => btn.addEventListener('click', () => applyFilter(btn.getAttribute('data-filter'))));

// بدء التشغيل
checkAuth().then(() => loadGuilds());