// 云南移动天天大转盘抓参 · 多账号（按 yn_cid 哈希区分，存 cmcc_yn_turn_accounts）
function ynHash(s) {
  let h1 = 0x811c9dc5, h2 = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = ((h2 * 33) ^ c) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
function ynCookieVal(ck, name) {
  const parts = String(ck || '').split(';');
  for (const p of parts) {
    const i = p.indexOf('=');
    if (i > 0 && p.slice(0, i).trim() === name) return p.slice(i + 1).trim();
  }
  return '';
}
function ynAccountKey(ck) {
  const id = ynCookieVal(ck, 'yn_cid') || ynCookieVal(ck, 'gdp_user_id');
  return id ? ynHash(id) : '';
}
function ynLoadAccounts() {
  try {
    const o = JSON.parse($persistentStore.read('cmcc_yn_turn_accounts') || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}
function ynMigrate(accounts) {
  // 兼容旧单账号：cmcc_yn_turn_cookie 迁为第一个账号
  if (Object.keys(accounts).length) return accounts;
  const old = $persistentStore.read('cmcc_yn_turn_cookie') || '';
  if (!old) return accounts;
  const key = ynAccountKey(old) || 'legacy';
  let constId = '', ipCode = '';
  try {
    const bodies = JSON.parse($persistentStore.read('cmcc_yn_turn_bodies') || '[]');
    for (let i = bodies.length - 1; i >= 0; i--) {
      const c = String(bodies[i]).match(/constId=([^&"]+)/), p = String(bodies[i]).match(/ipCode=([^&"]+)/);
      if (c && p) { constId = decodeURIComponent(c[1]); ipCode = decodeURIComponent(p[1]); break; }
    }
  } catch (e) {}
  accounts[key] = { cookie: old, constId: constId, ipCode: ipCode, updatedAt: Date.now() };
  $persistentStore.write(JSON.stringify(accounts), 'cmcc_yn_turn_accounts');
  return accounts;
}

const req = typeof $request !== 'undefined' ? $request : null;
if (req) {
  const u = req.url || '';
  if (/wap\.yn\.10086\.cn/.test(u)) {
    const h = req.headers || {};
    const ck = h.Cookie || h.cookie || '';
    const accounts = ynMigrate(ynLoadAccounts());
    let key = ck ? ynAccountKey(ck) : '';
    let isNew = false;
    if (ck && key) {
      isNew = !accounts[key];
      const prev = accounts[key] || {};
      accounts[key] = {
        cookie: ck,
        constId: prev.constId || '',
        ipCode: prev.ipCode || '',
        updatedAt: Date.now()
      };
      $persistentStore.write(ck, 'cmcc_yn_turn_cookie');
    }
    // lottery/signIn 请求体里的 constId/ipCode 记到该账号
    if (req.body && /method=(lottery|signIn)/.test(String(req.body))) {
      const c = String(req.body).match(/constId=([^&"]+)/), p = String(req.body).match(/ipCode=([^&"]+)/);
      if (key && accounts[key] && c && p) {
        accounts[key].constId = decodeURIComponent(c[1]);
        accounts[key].ipCode = decodeURIComponent(p[1]);
        accounts[key].updatedAt = Date.now();
      }
    }
    if (ck && key) {
      $persistentStore.write(JSON.stringify(accounts), 'cmcc_yn_turn_accounts');
      const n = Object.keys(accounts).length;
      if (isNew) $notification.post('天天大转盘', '抓参完成', '已抓 ' + n + ' 个号');
      console.log('[YN] account ' + (Object.keys(accounts).indexOf(key) + 1) + '/' + n + (isNew ? ' new' : ''));
    }
    let paths = [];
    try { paths = JSON.parse($persistentStore.read('cmcc_yn_turn_paths') || '[]'); } catch (e) {}
    const entry = (req.method || 'GET') + ' ' + u.split('?')[0].replace('https://wap.yn.10086.cn', '');
    if (!paths.includes(entry)) { paths.push(entry); $persistentStore.write(JSON.stringify(paths.slice(-50)), 'cmcc_yn_turn_paths'); }
    if (/action\.do|actionDispatcher|actCheck/.test(u) && req.body) {
      let bodies = [];
      try { bodies = JSON.parse($persistentStore.read('cmcc_yn_turn_bodies') || '[]'); } catch (e) {}
      const b = entry + ' body=' + String(req.body).slice(0, 500);
      if (!bodies.includes(b)) { bodies.push(b); $persistentStore.write(JSON.stringify(bodies.slice(-20)), 'cmcc_yn_turn_bodies'); }
    }
  }
} else {
  const accounts = ynMigrate(ynLoadAccounts());
  const n = Object.keys(accounts).length;
  $notification.post('天天大转盘', n ? '已抓参' : '未抓参',
    n ? '已抓 ' + n + ' 个号' : '请打开天天大转盘页面一次抓参');
}
$done({});
