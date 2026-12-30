// 云南移动天天大转盘 自动签到+抽奖 · Loon 版（多账号）
// 凭证来自抓参脚本 cmcc_yn_turn_capture.js（store: cmcc_yn_turn_accounts，按 yn_cid 哈希区分）
const BASE = 'https://wap.yn.10086.cn';
const PAGE = BASE + '/act2020/act/1425turn/index?actCode=1425';

function notify(sub, body) { $notification.post('天天大转盘', sub, body || ''); }
function log(s) { console.log('[天天大转盘] ' + s); }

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
function loadAccounts() {
  let accounts = {};
  try {
    const o = JSON.parse($persistentStore.read('cmcc_yn_turn_accounts') || '{}');
    if (o && typeof o === 'object') accounts = o;
  } catch (e) {}
  if (!Object.keys(accounts).length) {
    // 兼容旧单账号迁移
    const old = $persistentStore.read('cmcc_yn_turn_cookie') || '';
    if (old) {
      const id = ynCookieVal(old, 'yn_cid') || ynCookieVal(old, 'gdp_user_id');
      const key = id ? ynHash(id) : 'legacy';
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
    }
  }
  return accounts;
}

function post(ck, path, body) {
  return new Promise(resolve => {
    $httpClient.post({
      url: BASE + path,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Cookie': ck,
        'Referer': PAGE,
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15'
      },
      body: body, timeout: 15000, 'auto-cookie': false
    }, (err, resp, data) => {
      let json = null;
      try { json = JSON.parse(data || ''); } catch (e) {}
      resolve({ status: resp && resp.status, json: json, raw: String(data || '').slice(0, 300) });
    });
  });
}
const act = (ck, method, extra) =>
  post(ck, '/act/action.do', 'reqUrl=daily2020S2&method=' + method + '&actCode=1425' + (extra || ''));

async function riskToken(ck) {
  const r = await post(ck, '/act/risk/generate.do', '');
  return (r.json && r.json.resultObj) || '';
}

async function runAccount(label, acc) {
  const ck = acc.cookie || '';
  const lines = [];
  if (!ck) { notify(label + ' 未抓参', '请打开天天大转盘页面一次抓参'); return; }
  const sv = { constId: acc.constId || '', ipCode: acc.ipCode || '' };

  const sd = await act(ck, 'showSignedDays');
  const sdo = (sd.json && sd.json.resultObj) || {};
  const today = String(new Date(Date.now() + 28800000).getUTCDate());
  const signed = Array.isArray(sdo.days) && sdo.days.map(String).includes(today);
  log(label + ' 签到状态 signTimes=' + sdo.signTimes + ' todaySigned=' + signed);
  if (!signed) {
    const rt = await riskToken(ck);
    const si = await act(ck, 'signIn',
      '&constId=' + encodeURIComponent(sv.constId) +
      '&riskToken=' + encodeURIComponent(rt) +
      '&ipCode=' + encodeURIComponent(sv.ipCode));
    log(label + ' signIn status=' + si.status + ' code=' + (si.json && si.json.resultCode) + ' msg=' + (si.json && si.json.resultMsg));
    lines.push(si.json && String(si.json.resultCode) === '0' ? '签到成功' : '签到未成功（' + ((si.json && si.json.resultMsg) || si.status) + '）');
  } else {
    lines.push('今日已签到（累计' + (sdo.signTimes || '?') + '天）');
  }

  const init = await act(ck, 'init');
  const user = (init.json && init.json.resultObj && init.json.resultObj.user) || {};
  let avail = Number(user.availChance || 0);
  log(label + ' availChance=' + avail + ' used=' + user.usedChance + ' total=' + user.totalChance);
  if (!init.json || String(init.json.resultCode) !== '0') {
    notify(label + ' 查询失败', '凭证可能失效，请在该号打开天天大转盘页面重新抓参');
    return;
  }
  if (avail <= 0) lines.push('今日抽奖次数已用完');
  const wonIds = new Set(((init.json.resultObj || {}).giftMonList || []).map(g => g && g.id));
  let draws = 0;
  while (avail > 0 && draws < 5) {
    const rt = await riskToken(ck);
    const body = 'inviter=&channel=&means=&constId=' + encodeURIComponent(sv.constId) +
      '&riskToken=' + encodeURIComponent(rt) +
      '&ipCode=' + encodeURIComponent(sv.ipCode) +
      '&reqUrl=daily2020S2&method=lottery&actCode=1425';
    const r = await post(ck, '/act/action.do', body);
    const o = (r.json && r.json.resultObj) || {};
    let giftName = o.giftName || o.prizeName || o.awardName ||
      (o.gift && (o.gift.giftName || o.gift.prizeName)) || '';
    if (!giftName && r.json && String(r.json.resultCode) === '0') {
      const again = await act(ck, 'init');
      const won = ((again.json && again.json.resultObj) || {}).giftMonList || [];
      const fresh = won.filter(g => g && !wonIds.has(g.id));
      fresh.forEach(g => wonIds.add(g.id));
      if (fresh.length) giftName = fresh.map(g => g.giftName).filter(Boolean).join('、');
    }
    log(label + ' lottery status=' + r.status + ' code=' + (r.json && r.json.resultCode) +
        ' msg=' + (r.json && r.json.resultMsg) + ' gift=' + giftName);
    draws++;
    if (r.json && String(r.json.resultCode) === '0') {
      lines.push('抽中：' + (giftName || o.msg || (r.json && r.json.resultMsg) || '已抽'));
      avail = Number(o.avail != null ? o.avail : avail - 1);
    } else {
      lines.push('抽奖未成功（' + ((r.json && r.json.resultMsg) || r.status) + '）');
      break;
    }
  }
  notify(label + ' ' + (lines[0] || '运行完成'), lines.slice(1).join('\n'));
}

(async () => {
  try {
    const accounts = loadAccounts();
    const keys = Object.keys(accounts);
    if (!keys.length) { notify('未抓参', '请打开天天大转盘页面一次抓参'); $done({}); return; }
    log('共 ' + keys.length + ' 个号');
    for (let i = 0; i < keys.length; i++) {
      try {
        await runAccount('账号' + (i + 1), accounts[keys[i]]);
      } catch (e) {
        log('账号' + (i + 1) + ' 异常 ' + e);
        notify('账号' + (i + 1) + ' 运行异常', String(e));
      }
    }
  } catch (e) {
    log('异常 ' + e);
    notify('运行异常', String(e));
  }
  $done({});
})();
