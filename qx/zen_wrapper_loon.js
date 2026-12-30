// ZenmoFeiShi 脚本通用运行器 · Loon 版
// argument 传上游脚本地址（ZenmoFeiShi/Qx），拉取后在本机运行；上游更新自动生效
const $prefs = {
  valueForKey: function (k) { const v = $persistentStore.read(k); return v === undefined ? null : v; },
  setValueForKey: function (v, k) { return $persistentStore.write(String(v), k); },
  removeValueForKey: function (k) { return $persistentStore.write(null, k); }
};
let __notified=false;
const $notify = function (t, s, b) { __notified=true; $notification.post(t, s || '', b || ''); };
const __done = function (v) { if (!__notified) { var __isCap = (typeof $request !== 'undefined' && $request); $notification.post(__isCap ? '抓参完成' : '运行完成', __isCap ? '凭证已更新' : '任务已执行', ''); } $done(v); };
const $task = {
  fetch: function (o) {
    return new Promise(function (resolve, reject) {
      const cb = function (err, resp, data) {
        if (err) return reject(err);
        resolve({ statusCode: resp.status, headers: resp.headers, body: data });
      };
      const opt = { url: o.url, headers: o.headers || {}, body: o.body, timeout: 30000, "auto-cookie": false };
      const m = (o.method || 'GET').toUpperCase();
      if (m === 'POST') $httpClient.post(opt, cb);
      else if (m === 'PUT') $httpClient.put(opt, cb);
      else if (m === 'DELETE') $httpClient.delete(opt, cb);
      else $httpClient.get(opt, cb);
    });
  }
};
const __jdUrl = (typeof $argument !== 'undefined' && $argument) ? String($argument) : '';
if (!__jdUrl) { $notification.post('Zen脚本', '未配置脚本地址', ''); $done(); }
else {
  $httpClient.get({ url: __jdUrl, timeout: 60000 }, function (err, resp, data) {
    if (err || !data) { $notification.post('Zen脚本', '拉取脚本失败', String(err || '')); $done(); return; }
    try { new Function('$prefs','$notify','$task','$request','$response','$argument','$done', data)($prefs,$notify,$task,typeof $request!=='undefined'?$request:undefined,typeof $response!=='undefined'?$response:undefined,__jdUrl,__done); } catch (e) { console.log('wrapper error: ' + e); $done(); }
  });
}
