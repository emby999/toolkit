// 中国移动签到 Loon 版（多账号，含分身）
// 基于 ZenMoFiShi cmcc_sign 1.0.1-multi 适配 Loon。抓参：每个号（含分身）冷启动 App 后进签到页一次。
// QX 兼容修复 v2.3.9：兼容层改 globalThis 赋值，不再 var 声明遮蔽 QX 原生 $prefs/$notify/$task（QX 用原生，Loon 才注入 shim）。

if (typeof $prefs === "undefined" && typeof $persistentStore !== "undefined") {
  globalThis.$prefs = {
    valueForKey: function (k) { return $persistentStore.read(k); },
    setValueForKey: function (v, k) { return $persistentStore.write(v, k); }
  };
}
if (typeof $notify === "undefined" && typeof $notification !== "undefined") {
  globalThis.$notify = function (t, s, b) { $notification.post(t, s || "", b || ""); };
}
if (typeof $task === "undefined" && typeof $httpClient !== "undefined") {
  globalThis.$task = {
    fetch: function (opt) {
      return new Promise(function (resolve, reject) {
        var method = String(opt.method || "GET").toLowerCase();
        var req = { url: opt.url, headers: opt.headers || {}, timeout: 30000, "auto-cookie": false };
        if (opt.body != null) req.body = opt.body;
        var cb = function (err, resp, body) {
          if (err) { reject(new Error(String(err))); return; }
          resolve({ statusCode: resp && resp.status ? resp.status : 200, headers: (resp && resp.headers) || {}, body: body || "" });
        };
        if (method === "post") $httpClient.post(req, cb); else $httpClient.get(req, cb);
      });
    }
  };
}


function cmHex(s) {
  var o = new Uint8Array(s.length / 2);
  for (var i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16);
  return o;
}

var CM_AES = (function () {
  var S = new Uint8Array(256), I = new Uint8Array(256), d = new Uint8Array(256);
  var i, x = 0, xi = 0;
  for (i = 0; i < 256; i++) d[i] = i < 128 ? i << 1 : (i << 1) ^ 0x11b;
  for (i = 0; i < 256; i++) {
    var s = xi ^ (xi << 1) ^ (xi << 2) ^ (xi << 3) ^ (xi << 4);
    s = (s >>> 8) ^ (s & 255) ^ 0x63;
    S[x] = s;
    I[s] = x;
    var x2 = d[x], x4 = d[x2], x8 = d[x4];
    if (!x) { x = xi = 1; } else { x = x2 ^ d[d[d[x8 ^ x2]]]; xi ^= d[d[xi]]; }
  }
  var T = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  var U = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (i = 0; i < 256; i++) {
    var a = S[i], a2 = d[a], a3 = a2 ^ a;
    var t = ((a2 << 24) | (a << 16) | (a << 8) | a3) >>> 0;
    T[0][i] = t; T[1][i] = ((t >>> 8) | (t << 24)) >>> 0; T[2][i] = ((t >>> 16) | (t << 16)) >>> 0; T[3][i] = ((t >>> 24) | (t << 8)) >>> 0;
    var b = I[i], b2 = d[b], b4 = d[b2], b8 = d[b4];
    var m9 = b8 ^ b, mb = b8 ^ b2 ^ b, md = b8 ^ b4 ^ b, me = b8 ^ b4 ^ b2;
    var u = ((me << 24) | (m9 << 16) | (md << 8) | mb) >>> 0;
    U[0][i] = u; U[1][i] = ((u >>> 8) | (u << 24)) >>> 0; U[2][i] = ((u >>> 16) | (u << 16)) >>> 0; U[3][i] = ((u >>> 24) | (u << 8)) >>> 0;
  }
  function expand(k) {
    var w = new Uint32Array(44), r = 1;
    for (var n = 0; n < 4; n++) w[n] = ((k[n * 4] << 24) | (k[n * 4 + 1] << 16) | (k[n * 4 + 2] << 8) | k[n * 4 + 3]) >>> 0;
    for (n = 4; n < 44; n++) {
      var v = w[n - 1];
      if (n % 4 === 0) {
        v = ((S[(v >>> 16) & 255] << 24) | (S[(v >>> 8) & 255] << 16) | (S[v & 255] << 8) | S[v >>> 24]) ^ (r << 24);
        r = d[r] & 255;
      }
      w[n] = (w[n - 4] ^ v) >>> 0;
    }
    return w;
  }
  function invExpand(w) {
    var o = new Uint32Array(44);
    for (var r = 0; r <= 10; r++) {
      for (var c = 0; c < 4; c++) {
        var v = w[(10 - r) * 4 + c];
        o[r * 4 + c] = (r === 0 || r === 10) ? v : (U[0][S[v >>> 24]] ^ U[1][S[(v >>> 16) & 255]] ^ U[2][S[(v >>> 8) & 255]] ^ U[3][S[v & 255]]) >>> 0;
      }
    }
    return o;
  }
  function be(b, p) { return ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0; }
  function put(b, p, v) { b[p] = v >>> 24; b[p + 1] = (v >>> 16) & 255; b[p + 2] = (v >>> 8) & 255; b[p + 3] = v & 255; }
  function encrypt(pt, key, iv) {
    var w = expand(key), pad = 16 - (pt.length % 16), n = pt.length + pad, out = new Uint8Array(n);
    out.set(pt);
    for (var i = pt.length; i < n; i++) out[i] = pad;
    var c0 = be(iv, 0), c1 = be(iv, 4), c2 = be(iv, 8), c3 = be(iv, 12);
    var T0 = T[0], T1 = T[1], T2 = T[2], T3 = T[3];
    for (var p = 0; p < n; p += 16) {
      var a = (be(out, p) ^ c0 ^ w[0]) >>> 0, b = (be(out, p + 4) ^ c1 ^ w[1]) >>> 0, c = (be(out, p + 8) ^ c2 ^ w[2]) >>> 0, e = (be(out, p + 12) ^ c3 ^ w[3]) >>> 0;
      var k = 4;
      for (var r = 1; r < 10; r++) {
        var a1 = T0[a >>> 24] ^ T1[(b >>> 16) & 255] ^ T2[(c >>> 8) & 255] ^ T3[e & 255] ^ w[k++];
        var b1 = T0[b >>> 24] ^ T1[(c >>> 16) & 255] ^ T2[(e >>> 8) & 255] ^ T3[a & 255] ^ w[k++];
        var c1x = T0[c >>> 24] ^ T1[(e >>> 16) & 255] ^ T2[(a >>> 8) & 255] ^ T3[b & 255] ^ w[k++];
        var e1 = T0[e >>> 24] ^ T1[(a >>> 16) & 255] ^ T2[(b >>> 8) & 255] ^ T3[c & 255] ^ w[k++];
        a = a1 >>> 0; b = b1 >>> 0; c = c1x >>> 0; e = e1 >>> 0;
      }
      c0 = (((S[a >>> 24] << 24) | (S[(b >>> 16) & 255] << 16) | (S[(c >>> 8) & 255] << 8) | S[e & 255]) ^ w[k++]) >>> 0;
      c1 = (((S[b >>> 24] << 24) | (S[(c >>> 16) & 255] << 16) | (S[(e >>> 8) & 255] << 8) | S[a & 255]) ^ w[k++]) >>> 0;
      c2 = (((S[c >>> 24] << 24) | (S[(e >>> 16) & 255] << 16) | (S[(a >>> 8) & 255] << 8) | S[b & 255]) ^ w[k++]) >>> 0;
      c3 = (((S[e >>> 24] << 24) | (S[(a >>> 16) & 255] << 16) | (S[(b >>> 8) & 255] << 8) | S[c & 255]) ^ w[k++]) >>> 0;
      put(out, p, c0); put(out, p + 4, c1); put(out, p + 8, c2); put(out, p + 12, c3);
    }
    return out;
  }
  function decrypt(ct, key, iv) {
    if (!ct.length || ct.length % 16) return null;
    var w = invExpand(expand(key)), out = new Uint8Array(ct.length);
    var c0 = be(iv, 0), c1 = be(iv, 4), c2 = be(iv, 8), c3 = be(iv, 12);
    var U0 = U[0], U1 = U[1], U2 = U[2], U3 = U[3];
    for (var p = 0; p < ct.length; p += 16) {
      var n0 = be(ct, p), n1 = be(ct, p + 4), n2 = be(ct, p + 8), n3 = be(ct, p + 12);
      var a = (n0 ^ w[0]) >>> 0, b = (n1 ^ w[1]) >>> 0, c = (n2 ^ w[2]) >>> 0, e = (n3 ^ w[3]) >>> 0;
      var k = 4;
      for (var r = 1; r < 10; r++) {
        var a1 = U0[a >>> 24] ^ U1[(e >>> 16) & 255] ^ U2[(c >>> 8) & 255] ^ U3[b & 255] ^ w[k++];
        var b1 = U0[b >>> 24] ^ U1[(a >>> 16) & 255] ^ U2[(e >>> 8) & 255] ^ U3[c & 255] ^ w[k++];
        var c1x = U0[c >>> 24] ^ U1[(b >>> 16) & 255] ^ U2[(a >>> 8) & 255] ^ U3[e & 255] ^ w[k++];
        var e1 = U0[e >>> 24] ^ U1[(c >>> 16) & 255] ^ U2[(b >>> 8) & 255] ^ U3[a & 255] ^ w[k++];
        a = a1 >>> 0; b = b1 >>> 0; c = c1x >>> 0; e = e1 >>> 0;
      }
      var o0 = ((I[a >>> 24] << 24) | (I[(e >>> 16) & 255] << 16) | (I[(c >>> 8) & 255] << 8) | I[b & 255]) ^ w[k++];
      var o1 = ((I[b >>> 24] << 24) | (I[(a >>> 16) & 255] << 16) | (I[(e >>> 8) & 255] << 8) | I[c & 255]) ^ w[k++];
      var o2 = ((I[c >>> 24] << 24) | (I[(b >>> 16) & 255] << 16) | (I[(a >>> 8) & 255] << 8) | I[e & 255]) ^ w[k++];
      var o3 = ((I[e >>> 24] << 24) | (I[(c >>> 16) & 255] << 16) | (I[(b >>> 8) & 255] << 8) | I[a & 255]) ^ w[k++];
      put(out, p, (o0 ^ c0) >>> 0); put(out, p + 4, (o1 ^ c1) >>> 0); put(out, p + 8, (o2 ^ c2) >>> 0); put(out, p + 12, (o3 ^ c3) >>> 0);
      c0 = n0; c1 = n1; c2 = n2; c3 = n3;
    }
    var pad = out[out.length - 1];
    if (pad < 1 || pad > 16) return null;
    for (var q = out.length - pad; q < out.length; q++) if (out[q] !== pad) return null;
    return out.subarray(0, out.length - pad);
  }
  return { encrypt: encrypt, decrypt: decrypt };
})();

var CM_B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function cmB64Dec(s) {
  s = s.replace(/\s+/g, "");
  if (!s.length || s.length % 4 || !/^[A-Za-z0-9+\/]+={0,2}$/.test(s)) return null;
  var map = cmB64Dec.m;
  if (!map) { map = cmB64Dec.m = new Uint8Array(256); for (var i = 0; i < 64; i++) map[CM_B64.charCodeAt(i)] = i; }
  var pad = s.charAt(s.length - 1) === "=" ? (s.charAt(s.length - 2) === "=" ? 2 : 1) : 0;
  var n = s.length / 4 * 3 - pad, o = new Uint8Array(n), p = 0;
  for (var j = 0; j < s.length; j += 4) {
    var v = (map[s.charCodeAt(j)] << 18) | (map[s.charCodeAt(j + 1)] << 12) | (map[s.charCodeAt(j + 2)] << 6) | map[s.charCodeAt(j + 3)];
    if (p < n) o[p++] = v >>> 16;
    if (p < n) o[p++] = (v >>> 8) & 255;
    if (p < n) o[p++] = v & 255;
  }
  return o;
}
function cmB64Enc(b) {
  var parts = [], cur = [], n = b.length;
  for (var i = 0; i < n; i += 3) {
    var a = b[i], c = i + 1 < n ? b[i + 1] : 0, e = i + 2 < n ? b[i + 2] : 0;
    cur.push(CM_B64.charAt(a >>> 2), CM_B64.charAt(((a & 3) << 4) | (c >>> 4)), i + 1 < n ? CM_B64.charAt(((c & 15) << 2) | (e >>> 6)) : "=", i + 2 < n ? CM_B64.charAt(e & 63) : "=");
    if (cur.length >= 8192) { parts.push(cur.join("")); cur = []; }
  }
  parts.push(cur.join(""));
  return parts.join("");
}
function cmUtf8Dec(b) {
  var parts = [], cur = [], i = 0, n = b.length;
  while (i < n) {
    var c = b[i++], u;
    if (c < 0x80) u = c;
    else if (c < 0xe0) u = ((c & 31) << 6) | (b[i++] & 63);
    else if (c < 0xf0) u = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else u = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    if (u > 0xffff) { u -= 0x10000; cur.push(0xd800 + (u >> 10), 0xdc00 + (u & 1023)); } else cur.push(u);
    if (cur.length >= 4096) { parts.push(String.fromCharCode.apply(null, cur)); cur = []; }
  }
  parts.push(String.fromCharCode.apply(null, cur));
  return parts.join("");
}
function cmUtf8Enc(s) {
  var n = s.length, o = new Uint8Array(n * 3), p = 0;
  for (var i = 0; i < n; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < n) { c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00); }
    if (c < 0x80) o[p++] = c;
    else if (c < 0x800) { o[p++] = 0xc0 | (c >> 6); o[p++] = 0x80 | (c & 63); }
    else if (c < 0x10000) { o[p++] = 0xe0 | (c >> 12); o[p++] = 0x80 | ((c >> 6) & 63); o[p++] = 0x80 | (c & 63); }
    else { o[p++] = 0xf0 | (c >> 18); o[p++] = 0x80 | ((c >> 12) & 63); o[p++] = 0x80 | ((c >> 6) & 63); o[p++] = 0x80 | (c & 63); }
  }
  return o.subarray(0, p);
}
function cmMd5(str) {
  var b = cmUtf8Enc(str), n = b.length, words = ((n + 8) >>> 6) + 1, X = new Int32Array(words * 16), i;
  for (i = 0; i < n; i++) X[i >> 2] |= b[i] << ((i % 4) * 8);
  X[n >> 2] |= 0x80 << ((n % 4) * 8);
  X[words * 16 - 2] = n * 8;
  var K = cmMd5.K;
  if (!K) { K = cmMd5.K = new Int32Array(64); for (i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0; }
  var R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  var A = 0x67452301, B = 0xefcdab89 | 0, C = 0x98badcfe | 0, D = 0x10325476;
  for (var o = 0; o < X.length; o += 16) {
    var a = A, c1 = B, c = C, d = D;
    for (i = 0; i < 64; i++) {
      var f, g, q = i >> 4;
      if (q === 0) { f = (c1 & c) | (~c1 & d); g = i; }
      else if (q === 1) { f = (d & c1) | (~d & c); g = (5 * i + 1) % 16; }
      else if (q === 2) { f = c1 ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (c1 | ~d); g = (7 * i) % 16; }
      var s = R[q * 4 + (i % 4)], t = (a + f + K[i] + X[o + g]) | 0, tmp = d;
      d = c; c = c1; c1 = (c1 + ((t << s) | (t >>> (32 - s)))) | 0; a = tmp;
    }
    A = (A + a) | 0; B = (B + c1) | 0; C = (C + c) | 0; D = (D + d) | 0;
  }
  var out = "", arr = [A, B, C, D];
  for (i = 0; i < 4; i++) for (var j = 0; j < 4; j++) { var v = (arr[i] >>> (j * 8)) & 255; out += (v < 16 ? "0" : "") + v.toString(16); }
  return out;
}

const CMCC_STORE = "cmcc_sign_loon_v2_multi";
var CMCC_CUR = null; // current account key (phone or _pending)
var CMCC_NO_SAVE = false; // 并行抢券期间禁止写 store，防多号并发 cmccSave 串号/互相覆盖
const CMCC_BASE = "https://wx.10086.cn";
const CMCC_ACTIVITY = "1021122301";
const CMCC_CHANNEL = "P00000132551";
const CMCC_HUB = "qwhdhub";
const CMCC_H5_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.9/CMCCIT";
const CMCC_APP_UA = "ChinaMobile/12.5.9 (iPhone; iOS 27.0.1; Scale/3.00)";
const CMCC_REQ_KEY = "tVkdaRWRY0ZkV1Vr";
const CMCC_REQ_IV = "VjFSQ1ZtVkQxRTlQ";
const CMCC_RESP_KEY = "RYV0hCV1lV25KYVJ";
const CMCC_TOK_KEY = "bAIgvwAuA4tbDr9d";
const CMCC_TOK_IV = "9791027341711819";
const CMCC_SALT = "Leadeon/SecurityOrganization";

function cmccError(err) {
    return (err && (err.message || err.error)) || String(err || "未知错误");
}

function cmccLog(text) {
    console.log("[中国移动签到] " + text);
}

function cmccMaskPhone(p) {
    var s = String(p || "").replace(/\D/g, "");
    if (s.length === 11) return s.slice(0, 3) + "****" + s.slice(7);
    return s || "";
}

function cmccStatePhone(st) {
    if (!st) return "";
    if (st.base && st.base.userCheckId) {
        var n = parseInt(String(st.base.userCheckId), 16);
        if (n && String(n).length === 11) return String(n);
    }
    if (st.phone) return String(st.phone);
    return "";
}

function cmccNotifyFor(mask, subtitle, body) {
    var sub = (mask ? mask + " · " : "") + (subtitle || "");
    try { $notify("中国移动签到", sub, body || ""); } catch (e) {}
}

function cmccNotify(subtitle, body) {
    var st = cmccLoad();
    var ph = cmccMaskPhone(cmccStatePhone(st));
    var sub = (ph ? ph + " · " : "") + (subtitle || "");
    try { $notify("中国移动签到", sub, body || ""); } catch (e) {}
}

function cmccCaptureNotify(detail) {
    var st = cmccLoad();
    var now = Date.now();
    if (st.ckNotifyAt && now - Number(st.ckNotifyAt) < 120000) return;
    st.ckNotifyAt = now;
    cmccSave(st);
    cmccNotify("CK 已获取", detail || "之后会自动签到，也可先手动运行任务「中国移动签到」");
}

function cmccSleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function cmccPad(n) {
    return n < 10 ? "0" + n : String(n);
}

function cmccToday() {
    var d = new Date(Date.now() + 8 * 3600 * 1000);
    return String(d.getUTCFullYear()) + cmccPad(d.getUTCMonth() + 1) + cmccPad(d.getUTCDate());
}

function cmccBytes(s) {
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255;
    return out;
}

function cmccAesEncStr(text, keyStr, ivStr) {
    return cmB64Enc(CM_AES.encrypt(cmUtf8Enc(text), cmccBytes(keyStr), cmccBytes(ivStr)));
}

function cmccAesDecStr(body, keyStr, ivStr) {
    if (typeof body !== "string") return null;
    var ct = cmB64Dec(body);
    if (!ct || !ct.length) return null;
    var pt = CM_AES.decrypt(ct, cmccBytes(keyStr), cmccBytes(ivStr));
    if (!pt) return null;
    return cmUtf8Dec(pt);
}

function cmccUuid() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
        var r = Math.floor(Math.random() * 16);
        var v = c === "x" ? r : ((r & 3) | 8);
        return v.toString(16);
    });
}

function cmccHeader(headers, name) {
    var keys = Object.keys(headers || {});
    for (var i = 0; i < keys.length; i++) {
        if (keys[i].toLowerCase() === name.toLowerCase()) {
            var v = headers[keys[i]];
            return v == null ? "" : String(v);
        }
    }
    return "";
}

function cmccCookieList(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.map(function (x) { return String(x || ""); });
    return String(raw).split(/,(?=\s*[A-Za-z][A-Za-z0-9_\-]*=)/);
}

function cmccCookieMap(raw) {
    var list = cmccCookieList(raw), map = {};
    for (var i = 0; i < list.length; i++) {
        var seg = String(list[i] || "").trim().split(";")[0];
        var eq = seg.indexOf("=");
        if (eq < 1) continue;
        var k = seg.slice(0, eq).trim();
        var v = seg.slice(eq + 1).trim();
        if (k) map[k] = v;
    }
    return map;
}

function cmccAppTokenFromHeaders(headers) {
    var list = cmccCookieList(cmccHeader(headers, "set-cookie"));
    for (var i = 0; i < list.length; i++) {
        var sc = String(list[i] || "").trim();
        if (/(?:^|;\s*)JSESSIONID=/.test(sc)) return sc;
    }
    return "";
}

function cmccAll() {
    try { return JSON.parse($prefs.valueForKey(CMCC_STORE) || "{}") || {}; } catch (e) { return {}; }
}
function cmccLoad() {
    var all = cmccAll();
    if (CMCC_CUR) return all[CMCC_CUR] || {};
    // capture mode: return pending bucket (merged into phone account once known)
    return all._pending || {};
}
function cmccSave(state) {
    if (CMCC_NO_SAVE) return;
    var all = cmccAll();
    var phone = cmccStatePhone(state);
    var key = phone || CMCC_CUR || "_pending";
    if (phone && all._pending && key !== "_pending") {
        state = Object.assign({}, all._pending, state);
        delete all._pending;
    }
    var prev = all[key] || {};
    var merged = Object.assign({}, prev, state);
    if (prev.base && state.base) merged.base = Object.assign({}, prev.base, state.base);
    all[key] = merged;
    state = merged;
    CMCC_CUR = key;
    try { $prefs.setValueForKey(JSON.stringify(all), CMCC_STORE); } catch (e) {}
}

function cmccUpdate(patch) {
    var st = cmccLoad();
    var newPhone = patch && patch.phone ? String(patch.phone) : "";
    var oldPhone = cmccStatePhone(st);
    if (newPhone && oldPhone && newPhone !== oldPhone) st = {};
    var keys = Object.keys(patch || {});
    for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k === "base" && patch.base && st.base) st.base = Object.assign({}, st.base, patch.base);
        else st[k] = patch[k];
    }
    cmccSave(st);
    return st;
}

function cmccPickParams(text, out) {
    if (!text) return;
    var s = String(text);
    var m = /\/qwhdmark\/(\d+)/.exec(s);
    if (m && m[1]) out.activityId = m[1];
    var c = /[?&]channelId=([A-Za-z0-9]+)/.exec(s);
    if (c && c[1]) out.channelId = c[1];
}

function cmccLearnParams(url, referer) {
    var patch = {};
    function add(s) {
        if (!s) return;
        var str = String(s);
        cmccPickParams(str, patch);
        try {
            var dec = decodeURIComponent(str);
            if (dec !== str) cmccPickParams(dec, patch);
            var m = /[?&]actUrl=([^&#]+)/.exec(dec);
            if (m) {
                var au = decodeURIComponent(m[1]);
                cmccPickParams(au, patch);
                try { cmccPickParams(decodeURIComponent(au), patch); } catch (e) {}
            }
        } catch (e) {}
    }
    add(url);
    add(referer);
    if (Object.keys(patch).length) cmccUpdate(patch);
}

function cmccOnRequestHeader() {
    var url = ($request && $request.url) || "";
    var headers = ($request && $request.headers) || {};
    if (/\/qwhdhub\/api\/mark\//.test(url)) {
        var ck = cmccHeader(headers, "cookie");
        var m = /(?:^|;\s*)QWHD_SESSION_TOKEN=([^;]+)/.exec(ck);
        if (m) {
            var patch = { h5Token: m[1], h5At: Date.now(), h5Cookie: ck };
            var ref = cmccHeader(headers, "referer");
            if (/\/qwhdmark\//.test(ref)) patch.referer = ref;
            cmccUpdate(patch);
            cmccCaptureNotify("活动 CK 已获取");
        }
        cmccLearnParams(url, cmccHeader(headers, "referer"));
    }
}

function cmccOnRequestBody() {
    var url = ($request && $request.url) || "";
    var body = ($request && $request.body) || "";
    var headers = ($request && $request.headers) || {};
    if (/\/qwhdsso\/appTokenLogin/i.test(url)) {
        var obj = null;
        try { obj = JSON.parse(body); } catch (e) {}
        if (!obj) return;
        var patch = {};
        if (obj.token && /JSESSIONID=/.test(String(obj.token))) {
            patch.appToken = String(obj.token);
            patch.appTokenAt = Date.now();
        }
        if (obj.jwtToken) patch.jwt = String(obj.jwtToken);
        var base = {};
        ["provinceCode", "cityCode", "userCheckId", "carrierOperator", "appVersionCode"].forEach(function (k) {
            if (obj[k]) base[k] = String(obj[k]);
        });
        if (Object.keys(base).length) patch.base = base;
        var ua = cmccHeader(headers, "user-agent");
        if (ua) patch.h5Ua = ua;
        cmccUpdate(patch);
        cmccLearnParams(url, cmccHeader(headers, "referer"));
        if (patch.appToken || patch.base) cmccCaptureNotify("App CK 已保存，之后可自动签到");
        return;
    }
    if (/\/biz-orange\/LN\/.+\/autoLogin/i.test(url)) {
        var plain = cmccAesDecStr(body, CMCC_REQ_KEY, CMCC_REQ_IV);
        if (!plain) return;
        var tpl = null;
        try { tpl = JSON.parse(plain); } catch (e) {}
        if (!tpl || !tpl.xk) return;
        var p = { tpl: plain, xk: String(tpl.xk), tplUrl: url, tplAt: Date.now() };
        var ua2 = cmccHeader(headers, "user-agent");
        if (ua2) p.tplUa = ua2;
        if (tpl.tel) p.phone = String(tpl.tel);
        var hadTpl = !!cmccLoad().tpl;
        cmccUpdate(p);
        if (!hadTpl) cmccCaptureNotify("自动登录模板已保存，可自动刷新 CK");
    }
}

function cmccOnResponse() {
    var headers = ($response && $response.headers) || {};
    var body = ($response && $response.body) || "";
    var map = cmccCookieMap(cmccHeader(headers, "set-cookie"));
    if (map.QWHD_SESSION_TOKEN) {
        var parts = [];
        if (map.qwhd_center_router) parts.push("qwhd_center_router=" + map.qwhd_center_router);
        if (map.yx) parts.push("yx=" + map.yx);
        parts.push("QWHD_SESSION_TOKEN=" + map.QWHD_SESSION_TOKEN);
        var patch = { h5Token: map.QWHD_SESSION_TOKEN, h5At: Date.now(), h5Cookie: parts.join("; ") };
        var reqUrl = (typeof $request !== "undefined" && $request && $request.url) || "";
        if (/\/qwhdmark\//.test(reqUrl)) patch.referer = reqUrl;
        cmccUpdate(patch);
        cmccCaptureNotify("活动 CK 已获取");
    }
    if (typeof body !== "string" || !body.length) return;
    var obj = null;
    try { obj = JSON.parse(body); } catch (e) {}
    if (obj) {
        if (obj.code === "SUCCESS" && obj.data && obj.data.jwt) {
            cmccUpdate({ jwt: String(obj.data.jwt), jwtAt: Date.now() });
            cmccCaptureNotify("登录凭证已更新");
            if (obj.data.url) {
                try { cmccLearnParams("", decodeURIComponent(obj.data.url)); } catch (e) { cmccLearnParams("", obj.data.url); }
            }
        }
        return;
    }
    if (body.length > 200000 || !/^[A-Za-z0-9+/=\s]+$/.test(body)) return;
    var dec = cmccAesDecStr(body, CMCC_RESP_KEY, CMCC_REQ_IV);
    if (!dec) return;
    var d = null;
    try { d = JSON.parse(dec); } catch (e) {}
    if (d && String(d.retCode) === "000000") {
        var at = cmccAppTokenFromHeaders(headers);
        if (at) {
            var okPatch = { appToken: at, appTokenAt: Date.now() };
            if (d.rspBody && /^1\d{10}$/.test(String(d.rspBody.userName || ""))) okPatch.phone = String(d.rspBody.userName);
            cmccUpdate(okPatch);
            cmccCaptureNotify("App CK 已获取");
        }
    }
}

function cmccEnsureBase(st) {
    var tpl = null;
    try { tpl = JSON.parse(st.tpl || "{}"); } catch (e) { tpl = null; }
    var b = st.base || {};
    if (!b.provinceCode && tpl && tpl.prov) b.provinceCode = String(tpl.prov);
    if (!b.cityCode && tpl && tpl.city) b.cityCode = String(tpl.city);
    if (!b.userCheckId) {
        var ph = st.phone || (tpl && tpl.tel) || "";
        if (/^1\d{10}$/.test(String(ph))) b.userCheckId = parseInt(String(ph), 10).toString(16);
    }
    if (!b.appVersionCode && tpl && tpl.cv) b.appVersionCode = String(tpl.cv);
    if (!b.carrierOperator) b.carrierOperator = "002";
    if (!b.provinceCode) b.provinceCode = "571";
    if (!b.cityCode) b.cityCode = "0579";
    if (!b.appVersionCode) b.appVersionCode = "12.5.9";
    st.base = b;
    return b;
}

function cmccMintAllowed(st) {
    var tpl = null;
    try { tpl = JSON.parse(st.tpl || "{}"); } catch (e) { tpl = null; }
    if (!tpl || !st.xk) return false;
    if (st.base && st.base.userCheckId && tpl.tel) {
        var dec = String(parseInt(String(st.base.userCheckId), 16));
        if (dec !== String(tpl.tel)) st.base.userCheckId = parseInt(String(tpl.tel), 10).toString(16);
    }
    return true;
}

async function cmccGetLoginPage(st) {
    var activityId = st.activityId || CMCC_ACTIVITY;
    var channelId = st.channelId || CMCC_CHANNEL;
    var actUrl = CMCC_BASE + "/" + CMCC_HUB + "/qwhdmark/" + activityId + "?channelId=" + channelId;
    var loginUrl = CMCC_BASE + "/qwhdsso/login?dlwmh=true&actUrl=" + encodeURIComponent(actUrl);
    var res = await $task.fetch({
        url: loginUrl,
        method: "GET",
        headers: {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh-Hans;q=0.9",
            "User-Agent": st.h5Ua || CMCC_H5_UA
        }
    });
    if (res.statusCode < 200 || res.statusCode >= 300) throw new Error("登录页 HTTP " + res.statusCode);
    var html = String(res.body || "");
    var m = /loginPath\s*=\s*['"]([^'"]+)['"]/.exec(html);
    if (!m) m = /(\/appTokenLogin\?sid=[A-Za-z0-9]+)/.exec(html);
    if (!m) throw new Error("登录页未返回 sid");
    var p = m[1];
    if (p.charAt(0) !== "/") p = "/" + p;
    if (p.indexOf("/qwhdsso/") !== 0) p = "/qwhdsso" + p;
    return { url: CMCC_BASE + p, actUrl: actUrl, loginUrl: loginUrl };
}

async function cmccPostLogin(st, lp, kind, value) {
    var base = cmccEnsureBase(st);
    var body = {
        jwtToken: kind === "jwt" ? value : null,
        token: kind === "jwt" ? "" : value,
        provinceCode: base.provinceCode,
        cityCode: base.cityCode,
        userCheckId: base.userCheckId,
        carrierOperator: base.carrierOperator || "002",
        appVersionCode: base.appVersionCode || "12.5.9",
        took: 60 + Math.floor(Math.random() * 300)
    };
    var res = await $task.fetch({
        url: lp.url,
        method: "POST",
        headers: {
            "Accept": "*/*",
            "Content-Type": "application/json;charset=UTF-8",
            "Origin": CMCC_BASE,
            "Referer": lp.loginUrl,
            "Accept-Language": "zh-CN,zh-Hans;q=0.9",
            "User-Agent": st.h5Ua || CMCC_H5_UA
        },
        body: JSON.stringify(body)
    });
    var json = null;
    try { json = JSON.parse(res.body || ""); } catch (e) {}
    if (!json) throw new Error("登录返回无法解析（HTTP " + res.statusCode + "）");
    return json;
}

async function cmccMint(st) {
    var now = Date.now();
    if (!cmccMintAllowed(st)) throw new Error("缺少可用的自动登录模板，请冷启动中国移动 App 一次");
    if (st.blockedUntil && Number(st.blockedUntil) > now) throw new Error("登录风控静默中，暂不自动刷新 CK");
    if (st.mintAt && now - Number(st.mintAt) < 10 * 60 * 1000) throw new Error("距上次自动刷新不足 10 分钟");
    var url = st.tplUrl || "https://client.app.coc.10086.cn/biz-orange/LN/uamrandcodelogin/autoLogin";
    var plain = String(st.tpl || "");
    var xk = String(st.xk || "");
    var ts = String(now);
    var nonce = String(10000000 + Math.floor(Math.random() * 90000000));
    var jsid = cmccUuid();
    var path = url.replace(/^https?:\/\/[^/]+/, "");
    var tok = cmB64Enc(CM_AES.encrypt(cmUtf8Enc(xk + "_" + path + "_" + ts + "_" + nonce), cmccBytes(CMCC_TOK_KEY), cmccBytes(CMCC_TOK_IV)));
    var xs = cmMd5(url + "_" + plain + "_" + CMCC_SALT);
    var sign = cmMd5(tok + "_" + ts + "_" + nonce + "_" + jsid);
    var payload = cmccAesEncStr(plain, CMCC_REQ_KEY, CMCC_REQ_IV);
    st.mintAt = now;
    cmccSave(st);
    var res = await $task.fetch({
        url: url,
        method: "POST",
        headers: {
            "Accept": "*/*",
            "xs": xs,
            "x-sign": sign,
            "x-nonce": nonce,
            "x-token": tok,
            "x-qen": "14",
            "x-time": ts,
            "Accept-Encoding": "deflate",
            "Accept-Language": "zh-Hans-CN;q=1",
            "Content-Type": "application/Json",
            "User-Agent": st.tplUa || CMCC_APP_UA,
            "Cookie": "JSESSIONID=" + jsid + "; UID=placeholder"
        },
        body: payload
    });
    var dec = cmccAesDecStr(res.body, CMCC_RESP_KEY, CMCC_REQ_IV);
    var obj = null;
    try { obj = JSON.parse(dec || ""); } catch (e) {}
    if (!obj) throw new Error("自动登录返回无法解密（HTTP " + res.statusCode + "）");
    var code = String(obj.retCode || "");
    if (code !== "000000") {
        var block = 0;
        if (code === "214100") block = 2 * 3600 * 1000;
        else if (code === "214103") block = 24 * 3600 * 1000;
        else if (code === "213245") block = 2 * 3600 * 1000;
        else if (code === "233031") block = 10 * 60 * 1000;
        else if (code === "420000") block = 2 * 3600 * 1000;
        if (block) {
            st.blockedUntil = Date.now() + block;
            st.blockedCode = code;
            cmccSave(st);
        }
        throw new Error("自动登录失败：" + code + " " + (obj.retDesc || ""));
    }
    var at = cmccAppTokenFromHeaders(res.headers);
    if (!at) throw new Error("自动登录未返回新的 App 会话");
    st.appToken = at;
    st.appTokenAt = Date.now();
    st.blockedUntil = 0;
    st.blockedCode = "";
    cmccSave(st);
    cmccLog("已自动刷新 App CK");
    return at;
}

async function cmccEstablish(st, force) {
    var now = Date.now();
    if (!force && st.h5Cookie && st.referer && now - Number(st.h5At || 0) < 20 * 60 * 1000) {
        return { cookie: st.h5Cookie, referer: st.referer };
    }
    var lp = await cmccGetLoginPage(st);
    var resp = null;
    if (st.jwt) {
        resp = await cmccPostLogin(st, lp, "jwt", st.jwt);
        if (resp.code !== "SUCCESS") resp = null;
    }
    if (!resp && st.appToken) {
        resp = await cmccPostLogin(st, lp, "token", st.appToken);
        if (resp.code !== "SUCCESS") resp = null;
    }
    if (!resp) {
        var fresh = await cmccMint(st);
        resp = await cmccPostLogin(st, lp, "token", fresh);
        if (resp.code !== "SUCCESS") throw new Error("App 登录失败：" + (resp.code || "") + " " + (resp.msg || ""));
    }
    var data = resp.data || {};
    if (!data.url) throw new Error("登录响应缺少活动页地址");
    if (data.jwt) {
        st.jwt = String(data.jwt);
        st.jwtAt = now;
    }
    var res = await $task.fetch({
        url: data.url,
        method: "GET",
        headers: {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh-Hans;q=0.9",
            "User-Agent": st.h5Ua || CMCC_H5_UA
        }
    });
    if (res.statusCode < 200 || res.statusCode >= 400) throw new Error("活动页 HTTP " + res.statusCode);
    var map = cmccCookieMap(cmccHeader(res.headers, "set-cookie"));
    if (!map.QWHD_SESSION_TOKEN) throw new Error("活动会话未下发 QWHD_SESSION_TOKEN");
    var parts = [];
    if (map.qwhd_center_router) parts.push("qwhd_center_router=" + map.qwhd_center_router);
    if (map.yx) parts.push("yx=" + map.yx);
    parts.push("QWHD_SESSION_TOKEN=" + map.QWHD_SESSION_TOKEN);
    st.h5Cookie = parts.join("; ");
    st.h5Token = map.QWHD_SESSION_TOKEN;
    st.h5At = now;
    st.referer = data.url;
    cmccSave(st);
    cmccLog("活动 CK 已刷新");
    cmccLearnParams("", data.url);
    return { cookie: st.h5Cookie, referer: data.url };
}

async function cmccMarkApi(st, session, path, body) {
    var res = await $task.fetch({
        url: CMCC_BASE + "/" + CMCC_HUB + "/api/mark/" + path,
        method: "POST",
        headers: {
            "Accept": "*/*",
            "Content-Type": "application/json;charset=UTF-8",
            "Origin": CMCC_BASE,
            "Referer": session.referer,
            "login-check": "1",
            "x-requested-with": "XMLHttpRequest",
            "Accept-Language": "zh-CN,zh-Hans;q=0.9",
            "User-Agent": st.h5Ua || CMCC_H5_UA,
            "Cookie": session.cookie
        },
        body: JSON.stringify(body || {})
    });
    if (res.statusCode < 200 || res.statusCode >= 300) throw new Error("接口 HTTP " + res.statusCode);
    var json = null;
    try { json = JSON.parse(res.body || ""); } catch (e) {}
    if (!json) throw new Error("接口返回无法解析");
    return json;
}

function cmccStoredSession(st) {
    if (st && st.h5Cookie && st.referer) return { cookie: st.h5Cookie, referer: st.referer };
    return null;
}

function cmccSignedToday(data, today) {
    var list = data && Array.isArray(data.markstatus) ? data.markstatus : [];
    for (var i = 0; i < list.length; i++) {
        if (String(list[i].date) === today && (String(list[i].status) === "1" || String(list[i].status) === "2")) return true;
    }
    return false;
}

function cmccMarkOk(mark) {
    return !!mark && (mark.code === "SUCCESS" || mark.status === "HAVE_MARKED" || /已签/.test(String(mark.msg || "")));
}

function cmccMarkError(mark) {
    if (!mark) return "无返回";
    return ((mark.code || "") + " " + (mark.status || "") + " " + (mark.msg || "")).trim() || "无返回";
}

async function cmccSafeMark(st, session, path, body) {
    try {
        return await cmccMarkApi(st, session, path, body);
    } catch (e) {
        var msg = cmccError(e);
        return { code: /HTTP (401|403)/.test(msg) ? "__AUTH__" : "__ERR__", msg: msg };
    }
}

async function cmccTaskOne() {
    var st = cmccLoad();
    cmccEnsureBase(st);
    if (!cmccStoredSession(st) && !st.jwt && !st.appToken && !st.tpl) {
        return ["尚未获取CK，请打开中国移动 App → 我的 → 签到有礼进入签到页抓参"];
    }
    var today = cmccToday();
    var lines = [];
    var session = null;
    var refreshed = false;

    async function refresh() {
        refreshed = true;
        session = await cmccEstablish(st, true);
        return session;
    }

    async function status() {
        if (!session) await refresh();
        return await cmccSafeMark(st, session, "mark31/markstatus", {});
    }

    function accOf(d) {
        return d && d.userinfo && d.userinfo.accumulateTimes != null ? d.userinfo.accumulateTimes : "?";
    }

    var stResp = await status();
    if (stResp && stResp.code === "__ERR__") throw new Error("查询签到状态失败：" + cmccMarkError(stResp));
    if (!stResp || stResp.code !== "SUCCESS") {
        if (!refreshed) {
            cmccLog("现有 CK 失效，刷新 CK 后重试");
            await refresh();
            stResp = await status();
        }
        if (!stResp || stResp.code !== "SUCCESS") throw new Error("查询签到状态失败：" + cmccMarkError(stResp));
    }
    var data = stResp.data || {};
    var acc = accOf(data);
    if (cmccSignedToday(data, today)) {
        lines.push("今日已签到（累计 " + acc + " 天）");
    } else {
        var mark = await cmccSafeMark(st, session, "mark31/domark", { date: today });
        if (!cmccMarkOk(mark)) {
            var probe = await cmccSafeMark(st, session, "mark31/markstatus", {});
            if (probe && probe.code === "SUCCESS") {
                data = probe.data || data;
                acc = accOf(data);
                if (cmccSignedToday(data, today)) {
                    mark = { code: "SUCCESS", status: "HAVE_MARKED", msg: "已签", data: data };
                } else {
                    throw new Error("签到失败：" + cmccMarkError(mark));
                }
            } else if (!refreshed && probe && probe.code !== "__ERR__") {
                cmccLog("签到失败且 CK 失效，刷新 CK 后重试");
                await refresh();
                var chk = await cmccSafeMark(st, session, "mark31/markstatus", {});
                if (chk && chk.code === "SUCCESS") {
                    data = chk.data || data;
                    acc = accOf(data);
                }
                if (cmccSignedToday(data, today)) {
                    mark = { code: "SUCCESS", status: "HAVE_MARKED", msg: "已签", data: data };
                } else {
                    mark = await cmccSafeMark(st, session, "mark31/domark", { date: today });
                }
            } else {
                throw new Error("签到失败：" + cmccMarkError(mark));
            }
        }
        if (!cmccMarkOk(mark)) throw new Error("签到失败：" + cmccMarkError(mark));
        var again = await cmccSafeMark(st, session, "mark31/markstatus", {});
        if (again && again.code === "SUCCESS") {
            data = again.data || data;
            acc = accOf(data);
        } else if (mark && mark.data && Array.isArray(mark.data.taskAwardChance)) {
            data.taskAwardChance = mark.data.taskAwardChance;
        }
        if (mark.status === "HAVE_MARKED") {
            lines.push("今日已签到（累计 " + acc + " 天）");
        } else {
            var prize = mark.data && mark.data.markPrize && mark.data.markPrize.name ? mark.data.markPrize.name : "";
            lines.push("签到成功（累计 " + acc + " 天）" + (prize ? "，获得：" + prize : ""));
        }
    }
    var chances = Array.isArray(data.taskAwardChance) ? data.taskAwardChance : [];
    if (!chances.length) lines.push("可领奖励：无");
    for (var j = 0; j < chances.length; j++) {
        var t = chances[j] || {};
        if (!t.id) continue;
        var r = await cmccSafeMark(st, session, "mark31/taskAward/" + encodeURIComponent(String(t.id)), {});
        var pn = r && r.data && r.data.prizeName ? r.data.prizeName : "";
        if (r && r.code === "SUCCESS" && pn) lines.push("领奖：" + pn);
        else lines.push("领奖 " + t.id + "：" + ((r && (r.msg || r.status || r.code)) || "失败"));
        await cmccSleep(1200);
    }
    st.lastRun = new Date().toISOString();
    st.lastDate = today;
    st.lastResult = lines.join("；");
    cmccSave(st);
    cmccLog(lines.join(" | "));
    return lines;
}

// ===== 周三充值日 + 周末拓展（移植 mli84/cmcc-auto-checkin）=====
var WED_ACT_URL = "https://wx.10086.cn/hlwyxhdhub/act-wedrecharge/1024101716?pageId=1849008675699650560&channelId=P00000093619";
var API_WED = CMCC_BASE + "/hlwyxhdhub/api/wedrecharge";
var TIER_NAMES = { dp1: "95折话费券", dp2: "9折话费券", dp3: "8折话费券" };
var PUZZLE_RECEIVE = { 1: "r6", 2: "r5", 3: "r4" };
var RECEIVE_LABELS = { r6: "95折话费券", r5: "9折话费券", r4: "8折话费券" };
var MANUAL_SKIP = { yqyh: "需邀请助力", czhf: "需真实充值", llym: "需App内浏览签到页", dlhd: "进页自动完成" };

async function wedEstablish(st, actUrl) {
    var loginUrl = CMCC_BASE + "/qwhdsso/login?dlwmh=true&actUrl=" + encodeURIComponent(actUrl);
    var res = await $task.fetch({ url: loginUrl, method: "GET", headers: { "Accept": "text/html,*/*;q=0.8", "Accept-Language": "zh-CN,zh-Hans;q=0.9", "User-Agent": st.h5Ua || CMCC_H5_UA } });
    var m = /loginPath\s*=\s*['"]([^'"]+)['"]/.exec(String(res.body || ""));
    if (!m) throw new Error("登录页未返回 sid");
    var p = m[1]; if (p.charAt(0) !== "/") p = "/" + p;
    if (p.indexOf("/qwhdsso/") !== 0) p = "/qwhdsso" + p;
    var lp = { url: CMCC_BASE + p, loginUrl: loginUrl };
    var resp = null;
    if (st.jwt) { resp = await cmccPostLogin(st, lp, "jwt", st.jwt); if (resp.code !== "SUCCESS") resp = null; }
    if (!resp && st.appToken) { resp = await cmccPostLogin(st, lp, "token", st.appToken); if (resp.code !== "SUCCESS") resp = null; }
    if (!resp) {
        var fresh = await cmccMint(st);
        resp = await cmccPostLogin(st, lp, "token", fresh);
        if (resp.code !== "SUCCESS") throw new Error("App 登录失败：" + (resp.code || "") + " " + (resp.msg || ""));
    }
    var data = resp.data || {};
    if (!data.url) throw new Error("登录响应缺少活动页地址");
    if (data.jwt) { st.jwt = String(data.jwt); st.jwtAt = Date.now(); cmccSave(st); }
    var r2 = await $task.fetch({ url: data.url, method: "GET", headers: { "Accept": "text/html,*/*;q=0.8", "Accept-Language": "zh-CN,zh-Hans;q=0.9", "User-Agent": st.h5Ua || CMCC_H5_UA } });
    var map = cmccCookieMap(cmccHeader(r2.headers, "set-cookie"));
    var parts = [], hasToken = false;
    Object.keys(map).forEach(function (k) { parts.push(k + "=" + map[k]); if (/SESSION_TOKEN$/.test(k)) hasToken = true; });
    if (!hasToken) throw new Error("活动会话未下发 SESSION_TOKEN");
    return { cookie: parts.join("; "), referer: data.url };
}

async function wedApi(st, sess, method, url, body, extra) {
    var headers = { "Accept": "*/*", "Content-Type": "application/json;charset=UTF-8", "Origin": CMCC_BASE, "Referer": sess.referer, "login-check": "1", "x-requested-with": "XMLHttpRequest", "Accept-Language": "zh-CN,zh-Hans;q=0.9", "User-Agent": st.h5Ua || CMCC_H5_UA, "Cookie": sess.cookie };
    if (extra) Object.keys(extra).forEach(function (k) { headers[k] = extra[k]; });
    var opt = { url: url, method: method, headers: headers };
    if (method !== "GET") opt.body = JSON.stringify(body || {});
    var res = await $task.fetch(opt);
    var json = null;
    try { json = JSON.parse(res.body || ""); } catch (e) {}
    if (!json) return { code: "HTTP_" + res.statusCode, msg: "响应非JSON" };
    return json;
}

function puzzleComplete(pieces) {
    var ks = Object.keys(pieces || {});
    return ks.length > 0 && ks.every(function (k) { return parseInt(pieces[k], 10) >= 1; });
}
function puzzleLines(state) {
    var pics = state.pictureList || {}, lines = [];
    Object.keys(pics).sort(function (a, b) { return a - b; }).forEach(function (idx) {
        var pieces = pics[idx] || {}, ks = Object.keys(pieces);
        var have = ks.filter(function (k) { return parseInt(pieces[k], 10) >= 1; }).length;
        lines.push("拼图" + idx + "(" + (TIER_NAMES["dp" + idx] || "") + ")碎片" + have + "/" + ks.length + (ks.length && have === ks.length ? "✓集齐" : ""));
    });
    return lines;
}

async function wedHandshake(st, jump, jt) {
    var sep = jump.indexOf("?") >= 0 ? "&" : "?";
    var s2 = await wedEstablish(st, jump + sep + "jtToken=" + encodeURIComponent(jt));
    async function getCt() {
        var info = await wedApi(st, s2, "POST", CMCC_BASE + "/hlwyxhdhub/api/open/_pub/task/getOneTaskInfo", { jtToken: jt });
        return (info.data || {});
    }
    var d = await getCt();
    if (!d.cToken) return false;
    var fin = await wedApi(st, s2, "POST", CMCC_BASE + "/hlwyxhdhub/api/open/_pub/task/openFinish", { cToken: d.cToken });
    if (fin.code === "SUCCESS") return true;
    d = await getCt();
    if (!d.cToken) return false;
    await cmccSleep((parseInt(d.scanTime, 10) || 5) * 1000 + 1000);
    fin = await wedApi(st, s2, "POST", CMCC_BASE + "/hlwyxhdhub/api/open/_pub/task/openFinish", { cToken: d.cToken });
    return fin.code === "SUCCESS";
}

async function runWed(st) {
    // 活动已改版：拼图模块下线（isPictureShow=false），现为连续打卡模块。
    // 每日任务随连续天数轮换：querySignActInfo.taskList 的 order 即第几天，
    // signFinishTask 必须传当天任务的 taskId（第1天 llym、第2天 ljdk2……），
    // 写死 llym 会在第2天起报 160030。rdStatus=2 时 receiveSign 领取。
    var sess = await wedEstablish(st, WED_ACT_URL);
    async function api(path, body) {
        return await wedApi(st, sess, "POST", API_WED + "/" + path, body || {});
    }
    var act = await api("queryActivityInfo");
    var lines = [];
    if (act.data && act.data.isPictureShow) lines.push("拼图模块已恢复开放(脚本暂按打卡模块运行)");
    var r = await api("querySignActInfo");
    if (String(r.code) !== "0") throw new Error("querySignActInfo失败:" + r.code + " " + (r.msg || ""));
    var d = r.data || {};
    if (String(d.isTodaySign) === "1") {
        lines.push("周三充值日打卡:今日已打卡(连续" + (d.signTimes || "?") + "天)");
    } else {
        var nextDay = (parseInt(d.signTimes, 10) || 0) + 1;
        var tasks = Array.isArray(d.taskList) ? d.taskList : [];
        var todayTask = null;
        for (var ti = 0; ti < tasks.length; ti++) {
            if (parseInt(tasks[ti].order, 10) === nextDay) { todayTask = tasks[ti]; break; }
        }
        var taskId = todayTask && todayTask.taskId ? String(todayTask.taskId) : (nextDay === 1 ? "llym" : "ljdk" + nextDay);
        if (taskId === "yqyh" || taskId === "czhf") {
            lines.push("周三充值日打卡:第" + nextDay + "天任务需" + (taskId === "yqyh" ? "邀请本月未登录APP用户助力" : "单笔充值1元及以上") + ",脚本不代做,请在App内完成");
        } else {
            var fin = await api("signFinishTask", { taskId: taskId });
            if (String(fin.code) !== "0") {
                await cmccSleep(3000);
                fin = await api("signFinishTask", { taskId: taskId });
            }
            if (String(fin.code) === "0") {
                var r2 = await api("querySignActInfo");
                var d2 = r2.data || {};
                d = d2;
                lines.push("周三充值日打卡:" + (String(d2.isTodaySign) === "1" ? "成功(连续" + (d2.signTimes || "?") + "天)" : "已上报,状态待确认"));
            } else {
                lines.push("周三充值日打卡失败:第" + nextDay + "天任务" + taskId + " " + fin.code + " " + (fin.msg || ""));
            }
        }
    }
    var prize = (d.prizeInfo || {});
    if (String(d.rdStatus) === "2") {
        var rec = await api("receiveSign");
        lines.push("打卡奖励领取:" + (String(rec.code) === "0" ? "成功" : (rec.msg || rec.code)));
    } else if (prize.shortName || prize.name) {
        lines.push("打卡奖励:" + (prize.shortName || "") + (prize.name || "") + "(rdStatus=" + d.rdStatus + ",未到领取)");
    }
    return lines;
}

async function wedGrabPrepare(st) {
    // 周三08:00抢券（上游 cmcc_wed.py --seckill）：POST drawPrize，
    // 未开场160001、无库存160002、成功code=0且data.actPrizes带券。
    // queryDrawPrizeInfo带currentTime校准服务器时钟；_pub/rec_login下发场次/奖品。
    // 并行版：先逐号建好独立会话（$task.fetch shim 已 auto-cookie:false，
    // Cookie 显式按号传），再统一等到服务器08:00前0.3秒同时开火，
    // 避免串行时后号晚几十秒。非周三/距窗口>3分钟只查询不抢。
    var sess = await wedEstablish(st, WED_ACT_URL);
    async function api(path, body) {
        return await wedApi(st, sess, "POST", API_WED + "/" + path, body || {});
    }
    var lines = [];
    var info = await api("queryDrawPrizeInfo");
    var d = info.data || {};
    var serverMs = parseInt(d.currentTime, 10) || Date.now();
    var skew = serverMs - Date.now();
    var bj = new Date(serverMs + 8 * 3600 * 1000);
    var weekday = bj.getUTCDay(); // 3=周三（北京时间）
    var hh = bj.getUTCHours(), mm = bj.getUTCMinutes();
    lines.push("周三抢券:服务器时间周" + "日一二三四五六".charAt(weekday) + " " + cmccPad(hh) + ":" + cmccPad(mm) + (d.rdStatus !== undefined ? ",rdStatus=" + d.rdStatus : ""));
    try {
        var rec = await wedApi(st, sess, "GET", API_WED + "/_pub/rec_login");
        var rd = rec.data || {};
        var nfos = rd.Seckillnfos || [];
        if (nfos.length) lines.push("抢券奖品:" + nfos.map(function (p) { return (p.name || "") + (p.subTitle ? "(" + p.subTitle + ")" : ""); }).join("；"));
        if (rd.seckillTime) lines.push("场次:" + rd.seckillTime.join(",") + "点");
    } catch (e) {}
    var prep = { st: st, sess: sess, api: api, lines: lines, skew: skew, weekday: weekday, ready: false, targetBj: 0 };
    if (weekday !== 3) {
        lines.push("未到窗口(周三08:00开抢),本次只查询不抢");
        return prep;
    }
    prep.targetBj = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate(), 8, 0, 0) - 8 * 3600 * 1000;
    var waitMs = prep.targetBj - 300 - (Date.now() + skew);
    if (waitMs > 180000) {
        lines.push("未到窗口(距08:00还有" + Math.round(waitMs / 60000) + "分钟),本次不抢");
        return prep;
    }
    prep.ready = true;
    return prep;
}

async function wedGrabFire(prep) {
    var lines = prep.lines;
    if (!prep.ready) return lines;
    var waitMs = prep.targetBj - 300 - (Date.now() + prep.skew);
    if (waitMs > 0) {
        lines.push("等待开抢(" + Math.round(waitMs / 1000) + "秒)");
        await cmccSleep(waitMs);
    }
    var last = "", fired = 0, done = false;
    for (var i = 1; i <= 15; i++) {
        fired = i;
        var r = await prep.api("drawPrize");
        var code = String(r.code), msg = r.msg || "";
        cmccLog("周三抢券第" + i + "发:" + code + " " + msg);
        if (code === "0") {
            var prizes = (r.data || {}).actPrizes || [];
            lines.push("抢券成功" + (prizes.length ? ":" + prizes.map(function (p) { return (p.prizeName || p.shortName || "") + (p.subTitle ? "(" + p.subTitle + ")" : ""); }).join("；") : ""));
            done = true;
            break;
        }
        last = code + " " + msg;
        if (code === "160002") { lines.push("抢券停止:无库存(" + last + ")"); done = true; break; }
        if (i < 15) await cmccSleep(400);
    }
    if (!done && fired === 15 && last) lines.push("抢券15发未中,最后响应:" + last);
    lines.push("共尝试" + fired + "发");
    return lines;
}

async function runWedGrab(st) {
    return await wedGrabFire(await wedGrabPrepare(st));
}

async function runWedGrabAll(keys) {
    // 全部账号先并行建会话，再 Promise.all 同时开火；每号一条通知。
    // 并行期间禁止 cmccSave（jwt 刷新不落盘，下次签到运行会再刷），防串号。
    CMCC_NO_SAVE = true;
    try {
        var all = cmccAll();
        var preps = await Promise.all(keys.map(async function (key) {
            var mask = cmccMaskPhone(key);
            try {
                var st = all[key] || {};
                cmccEnsureBase(st);
                var prep = await wedGrabPrepare(st);
                prep.mask = mask;
                return prep;
            } catch (e) {
                return { mask: mask, ready: false, lines: ["周三抢券失败：" + cmccError(e)] };
            }
        }));
        var results = await Promise.all(preps.map(async function (prep) {
            try { return { mask: prep.mask, lines: await wedGrabFire(prep) }; }
            catch (e) { return { mask: prep.mask, lines: (prep.lines || []).concat(["周三抢券失败：" + cmccError(e)]) }; }
        }));
        results.forEach(function (r) {
            r.lines.forEach(function (l) { cmccLog((r.mask ? r.mask + " " : "") + l); });
            cmccNotifyFor(r.mask, r.lines[0] || "周三抢券完成", r.lines.slice(1).join("\n"));
        });
    } finally {
        CMCC_NO_SAVE = false;
    }
}

var GAME_ACTS = [
    { name: "周六游戏中心", entry: CMCC_BASE + "/qwhdhub/diy-client/1126086939?A_C_CODE=pXMkQhEmZ7&channelId=P00000119581",
      signDo: ["POST", "/qwhdhub/api/diySaturdayGame/clockIn"], signQuery: ["POST", "/qwhdhub/api/diySaturdayGame/getClockInStatus"],
      signed: function (d) { return !!d.signed || /已签到/.test(d.message || ""); },
      taskComponent: "50HQAg0-9YaSW4St7MDT",
      lottery: { component: "50HQAg0-9YaSW4St7MDT", walletKey: "remainGameVal", cost: 10, countKey: "remain", weekday: 6, startHour: 12, label: "游戏币", stopOnMiss: false } },
    { name: "追剧领福利", entry: CMCC_BASE + "/qwhdhub/diy-client/1126082530?A_C_CODE=10hep1ZhkL&channelId=P00000119581",
      signDo: ["GET", "/qwhdhub/api/diyVideoDayRedesign/sign/doSign"], signQuery: ["GET", "/qwhdhub/api/diyVideoDayRedesign/sign/querySignStatus"],
      signed: function (d) { return d.todaySignFlag === "1"; },
      taskComponent: "4EC96l0-9btuobajC9Yu", videoDay: true,
      lottery: { component: "4EC96l0-9btuobajC9Yu", walletKey: "remain", cost: 1, countKey: null, weekday: 7, label: "次数", stopOnMiss: false } },
    { name: "玩游戏抽话费", entry: CMCC_BASE + "/qwhdhub/diy-client/1126090514?A_C_CODE=aEvxYYAV3C&channelId=P00000119581",
      signDo: null, taskComponent: "7M6vIq0-TFMj5T-ZGjks" }
];
var CMLIVE_BASE = "https://v.cmcc-cs.cn/cmlive/api";
var VIDEO_REFERER = "https://v.cmcc-cs.cn/cmlive/live/feed?id=102518&cmliveChannelId=203&belongChannelId=203&secondChannel=spr&openSelfResearch=1&tagId=157&jtCode=1";

async function runDiyTasks(st, sess, component) {
    var resp = await wedApi(st, sess, "GET", CMCC_BASE + "/qwhdhub/diyTask/list/" + component);
    var tasks = Array.isArray(resp.data) ? resp.data : [];
    if (!tasks.length && resp.code !== "SUCCESS") return "任务清单失败:" + resp.code + " " + (resp.msg || "");
    var todo = tasks.filter(function (t) { return t.taskStage === "UNDO"; });
    if (!todo.length) return "代币任务" + tasks.length + "个,待办0";
    var done = 0;
    for (var i = 0; i < todo.length; i++) {
        await wedApi(st, sess, "POST", CMCC_BASE + "/qwhdhub/diyTask/finish/" + todo[i].taskId, {});
        var chk = await wedApi(st, sess, "GET", CMCC_BASE + "/qwhdhub/diyTask/list/" + component);
        var cur = (Array.isArray(chk.data) ? chk.data : []).filter(function (x) { return x.taskId === todo[i].taskId; })[0];
        if (!cur || cur.taskStage === "DONE") done++;
        await cmccSleep(1000 + Math.random() * 1500);
    }
    return "代币任务待办" + todo.length + ",完成" + done;
}

async function runLottery(st, sess, cfg) {
    var rem = await wedApi(st, sess, "POST", CMCC_BASE + "/qwhdhub/diyLottery/period/remain/" + cfg.component, {});
    if (rem.code !== "SUCCESS") return "抽奖[" + cfg.label + "]余额失败:" + rem.code + " " + (rem.msg || "");
    var d = rem.data || {};
    var wallet = parseInt(d[cfg.walletKey], 10) || 0;
    var n = Math.floor(wallet / cfg.cost);
    if (cfg.countKey && d[cfg.countKey] != null) n = Math.min(n, parseInt(d[cfg.countKey], 10) || 0);
    var head = "抽奖[" + cfg.label + "]余额" + wallet + "→可抽" + n + "次";
    if (n <= 0) return head;
    var now = new Date(Date.now() + 8 * 3600 * 1000);
    var isoDay = now.getUTCDay() === 0 ? 7 : now.getUTCDay();
    if ((cfg.weekday && isoDay !== cfg.weekday) || (cfg.startHour && now.getUTCHours() < cfg.startHour)) {
        return head + ";未到窗口(周" + cfg.weekday + (cfg.startHour ? " " + cfg.startHour + ":00起" : "") + "),不消耗";
    }
    var results = [];
    for (var i = 0; i < n; i++) {
        var r = await wedApi(st, sess, "GET", CMCC_BASE + "/qwhdhub/diyLottery/lotterySafely/" + cfg.component);
        var won = r.code === "SUCCESS" && Array.isArray(r.data) ? r.data[0] : null;
        if (won) results.push(String(won.prizeName || "?"));
        else if (r.code === "SUCCESS" || r.code === "NOT_WON" || r.code === "NO_WON") { results.push("未中奖"); if (cfg.stopOnMiss) break; }
        else { results.push("失败(" + r.code + " " + (r.msg || "") + ")"); break; }
        await cmccSleep(1200 + Math.random() * 1600);
    }
    return head + ",已抽" + results.length + "次:" + results.join("/");
}

async function runVideoDay(st, sess) {
    async function listTasks() {
        var r = await wedApi(st, sess, "GET", CMCC_BASE + "/qwhdhub/api/diyVideoDayRedesign/task/queryDiyVideoTask");
        if (r.code !== "SUCCESS") return null;
        var todo = ((r.data || {}).undoTodayTaskList || []).filter(function (t) {
            return t.taskStage === "UNDO" && parseInt(t.todayRemain, 10) > 0 && parseInt(t.earnOpportunity, 10) > 0;
        });
        var video = todo.filter(function (t) { return /视频/.test((t.name || "") + (t.description || "")) || /cmlive/.test(t.url || ""); });
        return video.length ? video : (todo.length === 1 ? todo : []);
    }
    var tasks = await listTasks();
    if (!tasks) return "视频任务清单失败";
    if (!tasks.length) return "视频任务今日已完成(或已到上限)";
    var tr = await wedApi(st, sess, "GET", CMCC_BASE + "/qwhdhub/user/getYDRZToken?targetSourceId=017027");
    var ydrz = typeof tr.data === "string" ? tr.data : "";
    if (!ydrz) return "视频任务失败:YDRZ取票为空";
    var login = await $task.fetch({ url: CMLIVE_BASE + "/user/auth/cmpassLoginByCmToken", method: "POST",
        headers: { "Accept": "application/json, text/plain, */*", "Content-Type": "application/json;charset=UTF-8", "Origin": "https://v.cmcc-cs.cn", "Referer": VIDEO_REFERER, "x-requested-with": "XMLHttpRequest", "User-Agent": st.h5Ua || CMCC_H5_UA },
        body: JSON.stringify({ cmpassToken: ydrz }) });
    var lj = null; try { lj = JSON.parse(login.body || ""); } catch (e) {}
    var jwt = lj && (typeof lj.object === "string" ? lj.object : (lj.object && lj.object.data && lj.object.data.jwt));
    if (!lj || String(lj.rtnCode) !== "0" || !jwt) return "视频任务失败:视频站登录被拒";
    async function cmliveGet(path, ref) {
        var r = await $task.fetch({ url: CMLIVE_BASE + path, method: "GET",
            headers: { "Accept": "application/json, text/plain, */*", "Origin": "https://v.cmcc-cs.cn", "Referer": ref, "x-requested-with": "XMLHttpRequest", "Authorization": jwt, "User-Agent": st.h5Ua || CMCC_H5_UA } });
        try { return JSON.parse(r.body || ""); } catch (e) { return { rtnCode: "HTTP_" + r.statusCode }; }
    }
    var results = [], okCount = 0;
    for (var i = 0; i < 5; i++) {
        tasks = await listTasks();
        if (!tasks || !tasks.length) break;
        var t = tasks[0], name = t.name || "看精彩视频";
        var jt = String(t.param || "");
        if (jt.indexOf("QWHD_") !== 0 && t.taskId) jt = "QWHD_" + t.taskId;
        if (!jt) { results.push("✗" + name + "缺少jtToken"); break; }
        if (t.url) { try { await wedApi(st, sess, "GET", t.url.indexOf("/") === 0 ? CMCC_BASE + t.url : t.url); } catch (e) {} }
        var ref = VIDEO_REFERER + "&jtToken=" + encodeURIComponent(jt);
        var info = await cmliveGet("/advert/lottery/getFiveMinuteTaskInfo?token=" + encodeURIComponent(jt), ref);
        var obj = info.object || {}, d = obj.data || {};
        if (String(info.rtnCode) !== "0" || obj.code !== "SUCCESS" || !d.status) { results.push("✗" + name + "领取失败"); break; }
        if (String(d.status) === "0") { results.push("✓" + name + "已完成"); okCount++; continue; }
        if (String(d.status) !== "1" || !d.cToken) { results.push("✗" + name + "状态异常"); break; }
        var fin = await cmliveGet("/advert/lottery/fiveMinuteTaskFinish?token=" + encodeURIComponent(d.cToken), ref);
        if (String(fin.rtnCode) !== "0" || !(fin.object || {}).data) { results.push("✗" + name + "上报失败"); break; }
        results.push("✓" + name + "完成"); okCount++;
        await cmccSleep(1000);
    }
    return "视频任务" + (okCount ? "完成" + okCount + "次:" : "") + results.join(";");
}

async function runGames(st) {
    var lines = [];
    for (var i = 0; i < GAME_ACTS.length; i++) {
        var act = GAME_ACTS[i];
        try {
            var sess = await wedEstablish(st, act.entry);
            if (act.signDo) {
                var stResp = await wedApi(st, sess, act.signQuery[0], CMCC_BASE + act.signQuery[1], {});
                if (act.signed(stResp.data || {})) lines.push(act.name + ":今日已打卡");
                else {
                    var r = await wedApi(st, sess, act.signDo[0], CMCC_BASE + act.signDo[1], {});
                    lines.push(act.name + ":打卡" + ((r.code === "SUCCESS" || /已签/.test(r.msg || "")) ? "成功" : "失败 " + (r.msg || r.code)));
                }
            }
            if (act.taskComponent) lines.push(act.name + " " + await runDiyTasks(st, sess, act.taskComponent));
            if (act.videoDay) lines.push(act.name + " " + await runVideoDay(st, sess));
            if (act.lottery) lines.push(act.name + " " + await runLottery(st, sess, act.lottery));
        } catch (e) {
            lines.push(act.name + ":失败 " + cmccError(e));
        }
        await cmccSleep(1500 + Math.random() * 2500);
    }
    return lines;
}


// ===== AI豆任务（mark/task 体系，移植 cmcc_extra.py run_mark_tasks）=====
// POST /qwhdhub/api/mark/task/taskList、taskInfo、finishTask、getTaskAward
// 跳转/浏览类任务走 hlwyxhdhub 开放平台握手（getOneTaskInfo -> openFinish）。
// 外部合作区任务由合作方服务端回调记账、需真实进入合作方 App，整区跳过。

var CMCC_OPEN_ENTRY = CMCC_BASE + "/hlwyxhdhub/act-wedrecharge/1024101716?pageId=1849008675699650560&channelId=P00000093619";

// 通用活动会话建立（任意 actUrl，含 hlwyxhdhub）：SSO 换票，jwt 优先，
// 其次 appToken，最后自动登录模板 mint。逻辑同签到脚本 wedEstablish。
async function cmccActEstablish(st, actUrl) {
    var loginUrl = CMCC_BASE + "/qwhdsso/login?dlwmh=true&actUrl=" + encodeURIComponent(actUrl);
    var res = await $task.fetch({
        url: loginUrl,
        method: "GET",
        headers: {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh-Hans;q=0.9",
            "User-Agent": st.h5Ua || CMCC_H5_UA
        }
    });
    if (res.statusCode < 200 || res.statusCode >= 300) throw new Error("登录页 HTTP " + res.statusCode);
    var m = /loginPath\s*=\s*['"]([^'"]+)['"]/.exec(String(res.body || ""));
    if (!m) m = /(\/appTokenLogin\?sid=[A-Za-z0-9]+)/.exec(String(res.body || ""));
    if (!m) throw new Error("登录页未返回 sid");
    var p = m[1];
    if (p.charAt(0) !== "/") p = "/" + p;
    if (p.indexOf("/qwhdsso/") !== 0) p = "/qwhdsso" + p;
    var lp = { url: CMCC_BASE + p, loginUrl: loginUrl };
    var resp = null;
    if (st.jwt) {
        resp = await cmccPostLogin(st, lp, "jwt", st.jwt);
        if (resp.code !== "SUCCESS") resp = null;
    }
    if (!resp && st.appToken) {
        resp = await cmccPostLogin(st, lp, "token", st.appToken);
        if (resp.code !== "SUCCESS") resp = null;
    }
    if (!resp) {
        var fresh = await cmccMint(st);
        resp = await cmccPostLogin(st, lp, "token", fresh);
        if (resp.code !== "SUCCESS") throw new Error("App 登录失败：" + (resp.code || "") + " " + (resp.msg || ""));
    }
    var data = resp.data || {};
    if (!data.url) throw new Error("登录响应缺少活动页地址");
    if (data.jwt) {
        st.jwt = String(data.jwt);
        st.jwtAt = Date.now();
        cmccSave(st);
    }
    var r2 = await $task.fetch({
        url: data.url,
        method: "GET",
        headers: {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh-Hans;q=0.9",
            "User-Agent": st.h5Ua || CMCC_H5_UA
        }
    });
    if (r2.statusCode < 200 || r2.statusCode >= 400) throw new Error("活动页 HTTP " + r2.statusCode);
    var map = cmccCookieMap(cmccHeader(r2.headers, "set-cookie"));
    var parts = [], hasToken = false;
    Object.keys(map).forEach(function (k) {
        parts.push(k + "=" + map[k]);
        if (/SESSION_TOKEN$/.test(k)) hasToken = true;
    });
    if (!hasToken) throw new Error("活动会话未下发 SESSION_TOKEN");
    return { cookie: parts.join("; "), referer: data.url };
}

// 通用活动 API（POST，path 以 / 开头）；网关偶发返回 HTML 时按失败结构返回，不抛异常。
async function cmccActApi(st, sess, path, body) {
    var res = null;
    try {
        res = await $task.fetch({
            url: CMCC_BASE + path,
            method: "POST",
            headers: {
                "Accept": "*/*",
                "Content-Type": "application/json;charset=UTF-8",
                "Origin": CMCC_BASE,
                "Referer": sess.referer,
                "login-check": "1",
                "x-requested-with": "XMLHttpRequest",
                "Accept-Language": "zh-CN,zh-Hans;q=0.9",
                "User-Agent": st.h5Ua || CMCC_H5_UA,
                "Cookie": sess.cookie
            },
            body: JSON.stringify(body || {})
        });
    } catch (e) {
        return { code: "NETWORK_ERROR", msg: cmccError(e) };
    }
    var json = null;
    try { json = JSON.parse(res.body || ""); } catch (e) {}
    if (!json) return { code: "HTTP_" + res.statusCode, msg: "响应非JSON" };
    return json;
}

// 开放平台握手用的 hlwyxhdhub 会话，跨任务复用（cache 为 {sess}）。
// SSO 换票偶发失败（当日多次换票后限频），重试一次。
async function cmccOpenSession(st, cache) {
    if (cache.sess) return cache.sess;
    var lastErr = null;
    var waits = [0, 3000];
    for (var i = 0; i < waits.length; i++) {
        if (waits[i]) await cmccSleep(waits[i]);
        try {
            cache.sess = await cmccActEstablish(st, CMCC_OPEN_ENTRY);
            return cache.sess;
        } catch (e) {
            lastErr = e;
        }
    }
    throw lastErr;
}

// 开放平台任务握手：getOneTaskInfo 取 cToken -> openFinish。
// 先立即上报（实测可直接完成），失败再取新 cToken 并按客户端流程
// 等满 scanTime 重试，兼顾速度与成功率。
async function cmccOpenHandshake(st, cache, jtToken, scan) {
    try {
        var sess = await cmccOpenSession(st, cache);
        async function getCt() {
            var info = await cmccActApi(st, sess, "/hlwyxhdhub/api/open/_pub/task/getOneTaskInfo", { jtToken: jtToken });
            var d = info.data || {};
            return { ct: d.cToken || "", d: d };
        }
        var first = await getCt();
        if (!first.ct) return false;
        var fin = await cmccActApi(st, sess, "/hlwyxhdhub/api/open/_pub/task/openFinish", { cToken: first.ct });
        if (fin.code === "SUCCESS") return true;
        var second = await getCt();
        if (!second.ct) return false;
        var waitSec = parseInt(second.d.scanTime, 10) || scan || 0;
        await cmccSleep(waitSec * 1000 + 1000);
        fin = await cmccActApi(st, sess, "/hlwyxhdhub/api/open/_pub/task/openFinish", { cToken: second.ct });
        return fin.code === "SUCCESS";
    } catch (e) {
        cmccLog("开放平台握手失败：" + cmccError(e));
        return false;
    }
}

// 跳转类任务握手：jumpUrl 自带 taskToken -> 握手完成，成功后由调用方回主站 getTaskAward 领奖。
async function cmccOpenFinishTask(st, task, cache) {
    var ju = String(task.jumpUrl || "");
    var m = /taskToken=([^&]+)/.exec(ju);
    if (!m) return false;
    return await cmccOpenHandshake(st, cache, m[1], 0);
}

// 动态 URL 出网前的 SSRF 边界校验（移植 assert_safe_url）：仅 https，
// 拒绝内网/元数据主机名与非公网 IP 直填。
function cmccSafeJumpUrl(url) {
    var m = /^https:\/\/([^\/:?#]+)(?::\d+)?(?:[\/?#]|$)/i.exec(String(url || ""));
    if (!m) return false;
    var host = m[1].toLowerCase().replace(/\.$/, "");
    if (!host) return false;
    var local = ["localhost", "metadata.google.internal", "metadata", "instance-data"];
    if (local.indexOf(host) >= 0) return false;
    if (/\.(local|internal|lan|home)$/.test(host)) return false;
    var ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ip) {
        var a = parseInt(ip[1], 10), b = parseInt(ip[2], 10);
        if (a > 255 || b > 255 || parseInt(ip[3], 10) > 255 || parseInt(ip[4], 10) > 255) return false;
        if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
        if (a === 169 && b === 254) return false;
        if (a === 172 && b >= 16 && b <= 31) return false;
        if (a === 192 && b === 168) return false;
        if (a === 100 && b >= 64 && b <= 127) return false;
        if (a === 198 && (b === 18 || b === 19)) return false;
    }
    if (host.indexOf(":") >= 0) return false; // IPv6 直填不放行
    return true;
}

function cmccJumpHost(url) {
    var m = /^https:\/\/([^\/:?#]+)/i.exec(String(url || ""));
    return m ? m[1].toLowerCase() : "";
}

// mark/task 接口的安全包装：可覆盖 Referer（finishTask 需带目标页 Referer），
// 异常按失败结构返回。
async function cmccSafeMarkTask(st, session, path, body, refererOverride) {
    try {
        var sess = refererOverride ? { cookie: session.cookie, referer: refererOverride } : session;
        return await cmccMarkApi(st, sess, path, body);
    } catch (e) {
        return { code: "__ERR__", msg: cmccError(e) };
    }
}

function cmccTaskClass(t) {
    return String(t.taskClasifiName || t.taskClassifyName || "");
}

async function cmccRunMarkTasks(st) {
    var begun = Date.now();
    var lines = [];
    var session = await cmccEstablish(st, false);
    var tl = await cmccSafeMarkTask(st, session, "task/taskList", {});
    if (!tl || tl.code !== "SUCCESS") {
        // 缓存会话可能已被服务端作废，强制刷新后重试一次
        session = await cmccEstablish(st, true);
        tl = await cmccSafeMarkTask(st, session, "task/taskList", {});
    }
    if (!tl || tl.code !== "SUCCESS") {
        throw new Error("AI豆任务清单失败：" + ((tl && tl.code) || "") + " " + ((tl && tl.msg) || ""));
    }
    var tasks = (tl.data && Array.isArray(tl.data.tasks)) ? tl.data.tasks : [];
    // 外部合作区任务由合作方服务端回调记账，客户端无法代做，整区跳过
    var ext = tasks.filter(function (t) { return Number(t.status) === 0 && cmccTaskClass(t) === "外部合作区"; });
    var todo = tasks.filter(function (t) { return Number(t.status) === 0 && cmccTaskClass(t) !== "外部合作区"; });

    var openCache = {};
    var got = 0, skipped = 0, beans = 0;

    // 上次运行握手中断/未领取的遗留（status=1 已完成待领奖）先补领
    var pending = tasks.filter(function (t) { return Number(t.status) === 1; });
    for (var pi = 0; pi < pending.length; pi++) {
        var pt = pending[pi];
        var ptid = String(pt.taskId || "");
        if (!ptid) continue;
        var paw = await cmccSafeMarkTask(st, session, "task/getTaskAward", { taskId: ptid });
        if (paw.code === "SUCCESS") {
            var pn = (paw.data || {}).awardNum;
            lines.push("补领 " + (pt.taskName || ptid) + " +" + pn + "豆");
            beans += parseFloat(pn) || 0;
            got++;
        } else {
            lines.push("补领 " + (pt.taskName || ptid) + " 失败：" + (paw.code || "") + " " + (paw.msg || ""));
        }
        await cmccSleep(200 + Math.random() * 300);
    }

    if (!todo.length) {
        var emptySummary = "AI豆任务 " + tasks.length + " 个，待办 0 个（另有外部合作区 " + ext.length + " 个不做）"
            + (got ? "，补领 " + got + " 个共 " + beans + " 豆" : "");
        lines.push(emptySummary);
        return lines;
    }

    async function finish(tid, ttype, hdrReferer) {
        return await cmccSafeMarkTask(st, session, "task/finishTask",
            { taskId: tid, taskType: ttype }, hdrReferer);
    }

    for (var i = 0; i < todo.length; i++) {
        var t = todo[i];
        var tid = String(t.taskId || "");
        if (!tid) continue;
        var name = t.taskName || tid;
        var ju = String(t.jumpUrl || "");
        var info = await cmccSafeMarkTask(st, session, "task/taskInfo", { taskId: tid });
        var d = info.data || {};
        // taskType/scanTime 取自 taskInfo（taskList 的 taskType 是另一套枚举，不可混用）
        var taskType = String(d.taskType == null ? "" : d.taskType);
        var scan = parseInt(d.scanTime, 10) || 0;
        var taskToken = d.taskToken || "";

        var done = false;
        var r = null;
        if (taskToken) {
            // 开放平台任务（视频/浏览类）：握手即完成，无需 finishTask
            done = await cmccOpenHandshake(st, openCache, taskToken, scan);
        }
        if (!done) {
            r = await finish(tid, taskType);
            var msg = (r && r.msg) || "";
            if (r.code !== "SUCCESS" && msg.indexOf("公众号") >= 0) {
                // 需真实关注公众号，无法代做，立即放弃不重试
                skipped++;
                lines.push(name + " 跳过（需关注公众号）");
                await cmccSleep(200 + Math.random() * 300);
                continue;
            }
            // 访问目标页后带目标页 Referer 重试：先立即试，失败再停留
            // scanTime 重试（服务端若已登记到访，立即重试即可过）
            if (r.code !== "SUCCESS" && ju.indexOf("https://") === 0) {
                try {
                    if (!cmccSafeJumpUrl(ju)) throw new Error("目标页地址不安全");
                    var jheaders = {
                        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                        "Accept-Language": "zh-CN,zh-Hans;q=0.9",
                        "Referer": session.referer,
                        "User-Agent": st.h5Ua || CMCC_H5_UA
                    };
                    // 会话 cookie 只发回移动自有域名，不外泄给合作方站点
                    if (cmccJumpHost(ju) === "wx.10086.cn") jheaders["Cookie"] = session.cookie;
                    await $task.fetch({ url: ju, method: "GET", headers: jheaders });
                    r = await finish(tid, taskType, ju);
                    if (r.code !== "SUCCESS" && scan) {
                        await cmccSleep(Math.min(scan, 15) * 1000 + 1000);
                        r = await finish(tid, taskType, ju);
                    }
                } catch (e) {}
                msg = (r && r.msg) || "";
            }
            // 提示特殊处理：jumpUrl 自带 taskToken 的走握手
            if (r.code !== "SUCCESS" && (msg.indexOf("特殊处理") >= 0 || msg.indexOf("openFinish") >= 0)) {
                done = await cmccOpenFinishTask(st, t, openCache);
                if (done) r = { code: "SUCCESS" };
            }
        }

        if (done || (r && r.code === "SUCCESS")) {
            var aw = await cmccSafeMarkTask(st, session, "task/getTaskAward", { taskId: tid });
            var n = aw.code === "SUCCESS" ? (aw.data || {}).awardNum : "?";
            beans += parseFloat(n) || 0;
            lines.push(name + " +" + n + "豆"
                + (aw.code === "SUCCESS" ? "" : "（领奖失败：" + (aw.code || "") + " " + (aw.msg || "") + "）"));
            got++;
        } else {
            skipped++;
            var why = ((r && (r.msg || r.code)) || "握手失败");
            lines.push(name + " 跳过（" + String(why).slice(0, 80) + "）");
        }
        await cmccSleep(200 + Math.random() * 400);
    }

    var cost = Math.round((Date.now() - begun) / 1000);
    lines.push("AI豆任务 " + todo.length + " 个待办，完成 " + got + " 个，跳过 " + skipped
        + " 个（第三方 App/真实操作类），外部合作区 " + ext.length + " 个未计入，共领 " + beans + " 豆，耗时 " + cost + "s");
    return lines;
}

// ===== 入口：遍历全部账号逐个跑，日志掩码 =====
async function cmccTasksRunOne() {
    var st = cmccLoad();
    cmccEnsureBase(st);
    if (!cmccStoredSession(st) && !st.jwt && !st.appToken && !st.tpl) {
        return ["尚未获取CK，请打开中国移动 App → 我的 → 签到有礼进入签到页抓参"];
    }
    var lines = await cmccRunMarkTasks(st);
    var st2 = cmccLoad();
    st2.lastAiRun = new Date().toISOString();
    st2.lastAiResult = lines.join("；");
    cmccSave(st2);
    return lines;
}


// ===== 中国移动「AI豆兑换话费券」=====
// 移植自上游 Python cmcc_gold.py。接口：wx.10086.cn/qwhdhub/api/mark/task 下
//   POST task/getExchangeList  余额 + 商品列表（{"channel":"app"}）
//   POST task/checkStock       库存预检 {"prizeId"}（stock<=100 视为已抢光）
//   POST task/exchange         兑换 {"prizeId"}；FAILED 时 data=错误码
// 策略：只兑话费券，按 5元 → 2元 → 1.5元 → 1元 从高到低顶格兑；
//       0.5 元档与「充值加赠券」一律不兑。每兑一张重取余额与状态，
//       直到没有可兑档位。商品每期限兑一次（兑过显示 USED），
//       AI豆不足/当日抢光/已兑过均安全跳过，重复运行幂等。
//
// ⚠️ 兑换开关：默认关闭 = dry-run，只查 AI豆余额和可兑档位，绝不真的兑换。
//    兑换不可逆，须经 Rue 确认后才可把下面这行改成 true。
var CMCC_GOLD_EXCHANGE_ENABLED = false;

var GOLD_TIER_NAMES = ["5元话费券", "2元话费券", "1.5元话费券", "1元话费券"];
var GOLD_MIN_STOCK = 100;   // 前端同款判定：剩余 <=100 即视为已抢光
var GOLD_MAX_ROUNDS = 8;    // 单商品每期限兑一次，轮次上限仅作兜底

function goldNum(v) {
    var n = parseFloat(v);
    return isFinite(n) ? n : 0;
}

function goldFmt(v) {
    var n = goldNum(v);
    return String(Math.round(n * 100) / 100);
}

// 日志/通知里绝不出现完整手机号（服务端 msg 也过一遍）
function goldSanitize(text) {
    return String(text == null ? "" : text).replace(/1\d{10}/g, function (m) {
        return cmccMaskPhone(m);
    });
}

function goldLog(masked, text) {
    cmccLog("[AI豆兑换] " + masked + " " + goldSanitize(text));
}

async function goldFetchState(st, session) {
    var resp = await cmccMarkApi(st, session, "task/getExchangeList", { channel: "app" });
    var data = (resp && resp.data) || {};
    var prizes = Array.isArray(data.prizes) ? data.prizes : null;
    if (!prizes) {
        throw new Error("getExchangeList 失败：" +
            ((resp && resp.code) || "") + " " + ((resp && resp.msg) || "无商品列表"));
    }
    return { balance: goldNum(data.currentFee), data: data, prizes: prizes };
}

// 按 GOLD_TIER_NAMES 顺序选第一个可兑档：在架、库存充足、AI豆足够。
// excluded：本轮已确认抢光/兑换失败的档位，不再重复尝试（改看下一档）。
function goldPickTarget(prizes, balance, excluded) {
    var byName = {};
    for (var i = 0; i < prizes.length; i++) {
        if (prizes[i] && prizes[i].name) byName[prizes[i].name] = prizes[i];
    }
    for (var j = 0; j < GOLD_TIER_NAMES.length; j++) {
        var p = byName[GOLD_TIER_NAMES[j]];
        if (!p || p.status !== "WITHOUT") continue;  // USED 已兑过 / IN_QUEUE 发货中 / 下架
        if (excluded && excluded[String(p.id != null ? p.id : p.name)]) continue;
        if (goldNum(p.stock) <= GOLD_MIN_STOCK) continue;
        if (goldNum(p.cost) > balance) continue;
        return p;
    }
    return null;
}

function goldTierLines(state) {
    var data = state.data;
    var lines = ["[余额] AI豆 " + goldFmt(state.balance) +
        "（累计 " + goldFmt(data.totalFee) + "，已兑 " + goldFmt(data.exchangeFee) + "）"];
    for (var i = 0; i < GOLD_TIER_NAMES.length; i++) {
        var name = GOLD_TIER_NAMES[i], p = null;
        for (var j = 0; j < state.prizes.length; j++) {
            if (state.prizes[j] && state.prizes[j].name === name) { p = state.prizes[j]; break; }
        }
        if (!p) {
            lines.push("[档位] " + name + " 未返回（未上架）");
            continue;
        }
        var stock = Math.floor(goldNum(p.stock));
        var label;
        if (p.status === "WITHOUT" && stock <= GOLD_MIN_STOCK) label = "已抢光";
        else if (p.status === "WITHOUT" && goldNum(p.cost) > state.balance) label = "库存充足但AI豆不足";
        else if (p.status === "WITHOUT") label = "可兑";
        else if (p.status === "USED") label = "已兑过";
        else if (p.status === "IN_QUEUE") label = "发货中";
        else label = String(p.status || "?");
        lines.push("[档位] " + name + " " + goldFmt(p.cost) + "豆 库存 " + stock + "（" + label + "）");
    }
    return lines;
}

async function goldRunOne(dryRun) {
    var st = cmccLoad();
    cmccEnsureBase(st);
    var masked = cmccMaskPhone(cmccStatePhone(st) || CMCC_CUR || "");
    if (!cmccStoredSession(st) && !st.jwt && !st.appToken && !st.tpl) {
        return "AI豆兑换：尚未获取CK";
    }

    // 建立会话 + 查余额/档位；失败重试一次（同上游 exchange_session 两次尝试）
    var session = null, state = null, lastErr = null;
    for (var attempt = 1; attempt <= 2; attempt++) {
        try {
            session = await cmccEstablish(st, true);
            state = await goldFetchState(st, session);
            lastErr = null;
            break;
        } catch (e) {
            lastErr = e;
            if (attempt === 1) {
                goldLog(masked, "会话建立/查询失败，重试一次：" + cmccError(e));
                await cmccSleep(1000);
            }
        }
    }
    if (lastErr) throw lastErr;

    var lines = goldTierLines(state);
    lines.forEach(function (l) { goldLog(masked, l); });

    if (dryRun) {
        var target = goldPickTarget(state.prizes, state.balance, null);
        if (target) return "AI豆" + goldFmt(state.balance) + "，可兑" + target.name + "（兑换开关未开）";
        var gap = null;
        (state.prizes || []).forEach(function (p) {
            if (!p || GOLD_TIER_NAMES.indexOf(p.name) < 0 || p.status !== "WITHOUT" || goldNum(p.stock) <= GOLD_MIN_STOCK) return;
            var c = goldNum(p.cost);
            if (c > state.balance && (gap == null || c < gap)) gap = c;
        });
        return "AI豆" + goldFmt(state.balance) + (gap != null ? "，距下一档还差" + goldFmt(gap - state.balance) + "豆" : "，暂无可兑档位");
    }

    var exchanged = [], failed = [], excluded = {};
    for (var round = 0; round < GOLD_MAX_ROUNDS; round++) {
        state = await goldFetchState(st, session);
        var t = goldPickTarget(state.prizes, state.balance, excluded);
        if (!t) break;
        var key = String(t.id != null ? t.id : t.name);

        var stockResp = await cmccMarkApi(st, session, "task/checkStock", { prizeId: t.id });
        var left = stockResp && stockResp.data ? stockResp.data.stock : null;
        if (typeof left !== "number" || left <= GOLD_MIN_STOCK) {
            goldLog(masked, t.name + " 库存不足（" + left + "），看下一档");
            excluded[key] = true;
            continue;
        }

        var resp = await cmccMarkApi(st, session, "task/exchange", { prizeId: t.id });
        if (resp && resp.code === "SUCCESS") {
            exchanged.push(t.name);
            lines.push("[兑换] " + t.name + " 成功，去 App「我的奖品」核销");
            goldLog(masked, "[兑换] " + t.name + " 成功，去 App「我的奖品」核销");
            await cmccSleep(1000);
            continue;
        }
        var err = resp ? resp.data : null;
        var reason = err === 1 ? "内部员工不在兑换范围"
            : (err === 2 || err === 3) ? "今日已抢光"
            : "未知错误码 " + err;
        lines.push("[兑换] " + t.name + " 失败：" + reason);
        goldLog(masked, "[兑换] " + t.name + " 失败：" + reason);
        failed.push(t.name);
        excluded[key] = true;
        if (err === 1) break;
    }

    if (!exchanged.length && !failed.length) {
        goldLog(masked, "[兑换] 本次无可兑档位（AI豆不足/已兑过/已抢光）");
    }
    var out = [];
    if (exchanged.length) out.push("已兑换" + exchanged.join("、"));
    if (failed.length) out.push("兑换失败" + failed.join("、"));
    if (!out.length) out.push("无可兑档位");
    return "AI豆" + goldFmt(state.balance) + "，" + out.join("，");
}


var SEED_LOGIN_URL = "https://dev.coc.10086.cn/coc3/gr/login/ssoRights/userLoginV2";
var SEED_PAGE_URL = "https://dev.coc.10086.cn/coc3/canvas/rightsmarket-h5-canvas/online/2026dmycj?pageRecorded=true";
var SEED_PAGE_KEY = "2026dmycj";
var SEED_ACTIVITY_ID = 17692;
var SEED_TASK_LIST_ID = 55;
var SEED_SIGN_TASK_ID = 3115;
var SEED_CHANNEL = "P00000011939";
var SEED_WTAC = "P00000008211_";
var SEED_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.2/CMCCIT";
var SEED_SKIP = { 3: "需真实办理/订购", 6: "需真实好友助力" };

function seedHeaders(token) {
    var h = {
        "User-Agent": SEED_UA,
        "Accept": "application/json, text/plain, */*",
        "Content-Type": "application/json;charset=utf-8",
        "Origin": "https://dev.coc.10086.cn",
        "Referer": SEED_PAGE_URL,
        "Accept-Language": "zh-CN,zh-Hans;q=0.9"
    };
    if (token) h["phone"] = token;
    return h;
}

// ticket -> userLoginV2 换 token。成功 {token, mobileMask}，失败 {error}
async function seedLogin(ticket) {
    var body = {
        ticket: ticket, ticketType: 11, businessType: "RIGHTS_MARKET",
        wxoaType: "", m1: "", m2: "", s1: "", s2: "", from: "", jsid: ticket
    };
    var res;
    try {
        res = await $task.fetch({ url: SEED_LOGIN_URL, method: "POST", headers: seedHeaders(""), body: JSON.stringify(body) });
    } catch (e) {
        return { error: "换 token 请求失败：" + cmccError(e) };
    }
    var resp = null;
    try { resp = JSON.parse(res.body || ""); } catch (e) {}
    var data = (resp && resp.data) || {};
    if (!data.token) {
        var msg = resp ? ((resp.resultCode != null ? resp.resultCode : resp.code) + " " + (resp.msg || resp.message || "")) : ("HTTP " + res.statusCode + " 非 JSON");
        return { error: "换 token 未成功（" + String(msg).trim().slice(0, 120) + "）" };
    }
    return { token: String(data.token), mobileMask: String(data.mobileMask || "") };
}

async function seedPost(token, path, body) {
    var last = null;
    for (var attempt = 1; attempt <= 2; attempt++) {
        try {
            var res = await $task.fetch({ url: "https://dev.coc.10086.cn/coc3/coc3-market-activity" + path, method: "POST", headers: seedHeaders(token), body: JSON.stringify(body || {}) });
            var json = null;
            try { json = JSON.parse(res.body || ""); } catch (e) {}
            if (!json) return { resultCode: "HTTP_" + res.statusCode, msg: "响应非 JSON" };
            return json;
        } catch (e) {
            last = e;
            if (attempt === 1) await cmccSleep(1000);
        }
    }
    return { resultCode: "NETWORK_ERROR", msg: cmccError(last) };
}

function seedGrowth(token) {
    return seedPost(token, "/api/activity/slgCredits/queryGrowthValue", { activityId: SEED_ACTIVITY_ID });
}
async function seedGrowthVal(token) {
    var r = await seedGrowth(token);
    if (r.resultCode !== 0) return null;
    var v = (r.data || {}).growthValue;
    return v == null ? null : v;
}
// 凭证失效探测：返回失效原因，正常返回空串
async function seedAuthErr(token) {
    var r = await seedGrowth(token);
    var msg = String(r.msg || "");
    if (r.resultCode === -516 || msg.indexOf("登录") >= 0) return msg || "登录已失效";
    return "";
}

function seedTargetKey(task) {
    var url = String((task && task.unfinishRedirectUrl) || "");
    var m = /\/online\/([^/?#]+)/.exec(url);
    return m ? m[1] : "";
}

function seedToday() {
    var t = cmccToday(); // YYYYMMDD（北京时间）
    return t.slice(0, 4) + "-" + t.slice(4, 6) + "-" + t.slice(6, 8);
}

async function seedRunSign(token, st) {
    var info = await seedPost(token, "/cmpp-manage/task/getTaskSignInfo",
        { taskId: SEED_SIGN_TASK_ID, needQyCredits: 1, needLimit: 0 });
    if (info.resultCode !== 0) return "签到信息获取失败: " + info.resultCode + " " + (info.msg || "");
    var count = parseInt((info.data || {}).accumulateCount, 10) || 0;
    var today = seedToday();
    var lastDate = st.seedLastSignDate || "";
    var lastCount = st.seedLastSignCount;

    if (lastDate === today) return "今日已签到（本地记录），跳过";
    if (lastCount != null && count > Number(lastCount)) {
        st.seedLastSignDate = today; st.seedLastSignCount = count; cmccSave(st);
        return "今日已签到（签到天数已增加），跳过";
    }
    if (lastCount == null && count > 0) {
        st.seedLastSignDate = today; st.seedLastSignCount = count; cmccSave(st);
        return "检测到已有签到记录，今日不重复签到（累计 " + count + " 天）";
    }

    var body = { taskId: SEED_SIGN_TASK_ID, channelCode: SEED_CHANNEL, needLimit: 0, wtAc: SEED_WTAC, wtAcId: cmccUuid() };
    var resp = await seedPost(token, "/cmpp-manage/task/accumulateSign", body);
    var awards = resp.data;
    if (resp.resultCode === 0 && Array.isArray(awards) && awards.length) {
        var names = awards.map(function (a) { return String(a.awardName || "奖励"); }).join("、");
        st.seedLastSignDate = today; st.seedLastSignCount = count + 1; cmccSave(st);
        return "签到成功：" + names;
    }
    var msg = String(resp.msg || ""), code = resp.resultCode;
    if (code === 500 || code === 502 || msg.indexOf("已签") >= 0 || msg.indexOf("重复") >= 0) {
        st.seedLastSignDate = today; st.seedLastSignCount = count; cmccSave(st);
        return "今日已签到（" + (msg || code) + "），跳过";
    }
    return "签到失败: " + code + " " + msg;
}

async function seedDoTask(token, task) {
    if (task.taskType === 2) {
        return seedPost(token, "/cmpp-manage/task/share",
            { channelCode: SEED_CHANNEL, visitUrl: SEED_PAGE_KEY, taskId: task.taskId });
    }
    return seedPost(token, "/cmpp-manage/task/visit",
        { channelCode: SEED_CHANNEL, visitUrl: seedTargetKey(task), taskId: task.taskId });
}

async function seedRunTasks(token) {
    var r = await seedPost(token, "/cmpp-manage/task/getGrowthTaskList", { taskListId: SEED_TASK_LIST_ID });
    if (r.resultCode !== 0) return { lines: ["任务清单获取失败: " + r.resultCode + " " + (r.msg || "")], done: 0 };
    var tasks = Array.isArray(r.data) ? r.data : [];
    var todo = tasks.filter(function (t) { return t.isFinish === 0; });
    var lines = [], done = 0, accepted = {};
    for (var i = 0; i < todo.length; i++) {
        var t = todo[i];
        var title = t.taskMainTitle || ("任务" + t.taskId);
        var ttype = t.taskType;
        if (SEED_SKIP[ttype]) { lines.push("· " + title + "（" + SEED_SKIP[ttype] + "，跳过）"); continue; }
        if ([1, 2, 4, 5].indexOf(ttype) < 0) { lines.push("· " + title + "（类型 " + ttype + "，跳过）"); continue; }
        if (ttype !== 2 && !seedTargetKey(t)) { lines.push("· " + title + "（缺少目标页，跳过）"); continue; }

        var resp = await seedDoTask(token, t);
        if (typeof resp.data === "string" && resp.data.indexOf("频繁") >= 0) {
            await cmccSleep(5000);
            resp = await seedDoTask(token, t);
        }
        if (resp.resultCode !== 0) {
            lines.push("✗ " + title + "：" + (resp.msg || resp.resultCode));
        } else if (resp.data == null || resp.data === true) {
            lines.push("✓ " + title + " 已上报");
            accepted[t.taskId] = true;
            done++;
        } else {
            lines.push("· " + title + "：" + resp.data);
        }
        await cmccSleep(800 + Math.floor(Math.random() * 700));
    }
    if (Object.keys(accepted).length) {
        await cmccSleep(2000);
        var chk = await seedPost(token, "/cmpp-manage/task/getGrowthTaskList", { taskListId: SEED_TASK_LIST_ID });
        if (chk.resultCode === 0 && Array.isArray(chk.data)) {
            var still = chk.data.filter(function (t) { return accepted[t.taskId] && t.isFinish !== 1; });
            if (still.length) lines.push("· 复查：" + still.length + " 个任务状态待刷新");
        }
    }
    if (!lines.length) lines.push("任务已全部完成");
    return { lines: lines, done: done };
}

async function seedClaimAll(token) {
    var r = await seedPost(token, "/api/activity/slgCredits/getSlgCreditsHomePage", { activityId: SEED_ACTIVITY_ID });
    if (r.resultCode !== 0) return { lines: ["待领阳光值获取失败: " + r.resultCode + " " + (r.msg || "")], got: 0 };
    var records = ((r.data || {}).unreceivedCreditsVOList) || [];
    if (!records.length) return { lines: ["待领阳光值：无"], got: 0 };
    var lines = [], got = 0;
    for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        var resp = await seedPost(token, "/api/activity/slgCredits/getGrowthBubble", {
            activityId: SEED_ACTIVITY_ID, creditsRecordId: rec.recordId,
            referer: SEED_PAGE_KEY, channelNo: SEED_CHANNEL
        });
        var name = rec.showName || "阳光值";
        var num = parseInt(rec.showNum, 10) || 0;
        if (resp.resultCode === 0) { lines.push("✓ 领取 " + name + " +" + num); got += num; }
        else lines.push("✗ 领取 " + name + " 失败: " + (resp.msg || resp.resultCode));
        await cmccSleep(500);
    }
    return { lines: lines, got: got };
}

// 拿可用 token：先存量 appToken 换签，失败/失效再 autoLogin 现签后换签。
// 返回 {token, via} 或 {error}
async function seedToken(st, phone) {
    var errs = [];
    async function tryTicket(ticket, via) {
        var r = await seedLogin(ticket);
        if (r.error) { errs.push(via + "：" + r.error); return null; }
        // 防串号：换签返回的掩码尾号必须和当前账号一致
        var tail = String(r.mobileMask || "").replace(/\D/g, "").slice(-4);
        if (tail && phone && tail !== String(phone).slice(-4)) {
            errs.push(via + "：换签账号尾号 " + tail + " 与当前账号不一致，已中止防串号");
            return null;
        }
        var authErr = await seedAuthErr(r.token);
        if (authErr) { errs.push(via + "：活动接口登录失效（" + authErr + "）"); return null; }
        return { token: r.token, via: via };
    }
    if (st.appToken) {
        var a = await tryTicket(String(st.appToken), "存量 appToken");
        if (a) return a;
    } else {
        errs.push("存量 appToken：无");
    }
    try {
        var fresh = await cmccMint(st);
        var b = await tryTicket(String(fresh), "autoLogin 现签");
        if (b) return b;
    } catch (e) {
        errs.push("autoLogin 现签：" + cmccError(e));
    }
    return { error: errs.join("；") };
}

async function seedRunOne() {
    var st = cmccLoad();
    var phone = cmccStatePhone(st);
    var mask = cmccMaskPhone(phone) || cmccMaskPhone(CMCC_CUR);
    if (!st.appToken && !st.tpl) {
        return "尚未获取CK";
    }
    var tk = await seedToken(st, phone);
    if (tk.error) return "登录失败：" + tk.error;
    cmccLog(mask + " 登录成功（" + tk.via + "）");
    st = cmccLoad(); // cmccMint 可能已更新 store，重新取当前账号状态

    var growthBefore = await seedGrowthVal(tk.token);
    var signLine = await seedRunSign(tk.token, st);
    var taskRes = await seedRunTasks(tk.token);
    var claimRes = await seedClaimAll(tk.token);
    var growthAfter = await seedGrowthVal(tk.token);
    var lagged = claimRes.got && growthBefore != null && growthAfter != null && growthAfter < growthBefore + claimRes.got;

    var lines = ["[签到] " + signLine].concat(taskRes.lines, claimRes.lines);
    lines.push("[阳光值] " + (growthBefore == null ? "?" : growthBefore) + " → " + (growthAfter == null ? "?" : growthAfter)
        + (claimRes.got ? "（本次领取 +" + claimRes.got + "）" : "")
        + (lagged ? "（入账延迟，请以活动页余额为准）" : ""));
    lines.forEach(function (l) { cmccLog(mask + " " + l); });
    return lines.join("；");
}


// 中国移动「限时秒杀」Loon 版（独立文件，未上架）
// 上面 760 行为 cmcc_sign_loon.js 的 shim+会话核心（原样复用，
// 凭证 store 同为 cmcc_sign_loon_v2_multi，4 号遍历、互不串号）。
// 活动逻辑移植自上游 Python cmcc_seckill.py：
//   POST /qwhdhub/api/mark/markSeckill/sysTime        服务器时间/校时
//   POST /qwhdhub/api/mark/markSeckill/secConfig      场次/奖品/库存
//   POST /qwhdhub/api/mark/markSeckill/todayMarkStatus 当日签到=资格
//   POST /qwhdhub/api/mark/markSeckill/redeem         抢券 {secId,prizeId}
//
// ★ 安全开关：默认只查状态，不抢券、不补签、不等待开抢。
//   确认要抢时把下面开关改 true（届时才会：未签先 domark 补签、
//   等到开抢时刻、循环 redeem、盯库存停手）。改前请先看场次时间，
//   定时任务需在开抢前几分钟触发，本脚本会自行等到开抢点。
// ============================================================

var CMCC_SECKILL_REDEEM_ENABLED = false; // 默认关：只查活动/场次/奖品/资格
var CMCC_SECKILL_MAX_ATTEMPTS = 6;       // redeem 最大发数（上游默认 6）
var CMCC_SECKILL_INTERVAL_MS = 350;      // redeem 重试间隔（上游 0.35s）
var CMCC_SECKILL_LEAD_MS = 400;          // 提前开火抵消 RTT（上游 0.4s）
var CMCC_SECKILL_KEEPALIVE_MS = 480 * 1000; // 长等时会话心跳（上游 480s）

// 触达即终态的 redeem status：不再浪费请求（上游 STOP_STATUSES）
var CMCC_SECKILL_STOP = {
    "PRIZE_NO_STOCK": "券已抢完",
    "ZONE_TODAY_COMPLETE": "今日已完成中奖（无需再抢）",
    "PRIZE_LIMIT_DAY": "当日中奖次数已用完",
    "PRIZE_LIMIT_MONTH": "当月中奖次数已用完",
    "PRIZE_RESTRIC_LIMIT": "活动期间中奖次数已达上限",
    "WORK_ORDER_RESTRIC_LIMIT": "工单限流（黑名单/风控）"
};

function secLog(text) {
    console.log("[中国移动秒杀] " + text);
}

function secSanitize(text) {
    // 日志脱敏：11 位手机号、长 token 串一律打码
    return String(text == null ? "" : text)
        .replace(/1\d{10}/g, function (m) { return cmccMaskPhone(m); })
        .replace(/[A-Za-z0-9_\-]{32,}/g, "***");
}

function secFmtTime(ms) {
    // 北京时间 MM-DD HH:MM:SS
    var d = new Date(Number(ms) + 8 * 3600 * 1000);
    return cmccPad(d.getUTCMonth() + 1) + "-" + cmccPad(d.getUTCDate()) + " " +
        cmccPad(d.getUTCHours()) + ":" + cmccPad(d.getUTCMinutes()) + ":" + cmccPad(d.getUTCSeconds());
}

function secRespText(resp) {
    if (!resp) return "无返回";
    return secSanitize(((resp.code || "") + " " + (resp.status || "") + " " + (resp.msg || "")).trim() || "无返回");
}

async function secSafe(st, session, path, body) {
    try {
        return await cmccMarkApi(st, session, path, body || {});
    } catch (e) {
        var msg = cmccError(e);
        return { code: /HTTP (401|403)/.test(msg) ? "__AUTH__" : "__ERR__", msg: msg };
    }
}

// 建立/复用活动会话；stored CK 失效时强制刷新一次（同签到脚本策略）
async function secSession(st) {
    var stored = cmccStoredSession(st);
    var session = stored || await cmccEstablish(st, false);
    var probe = await secSafe(st, session, "markSeckill/sysTime", {});
    if ((!probe || probe.code !== "SUCCESS") && stored) {
        secLog("现有活动 CK 失效（" + secRespText(probe) + "），刷新后重试");
        session = await cmccEstablish(st, true);
        probe = await secSafe(st, session, "markSeckill/sysTime", {});
    }
    return { session: session, sysTimeResp: probe };
}

function secZonesOf(resp) {
    var data = resp && resp.data;
    var skd = (data && typeof data === "object") ? data.secKillData : null;
    var zones = (skd && typeof skd === "object") ? skd.secKillZones : null;
    return Array.isArray(zones) ? zones : null;
}

function secPickZone(zones, nowMs) {
    for (var i = 0; i < zones.length; i++) {
        if (Number(zones[i].startTime) <= nowMs && nowMs <= Number(zones[i].endTime)) {
            return { zone: zones[i], active: true };
        }
    }
    var upcoming = zones.filter(function (z) { return Number(z.startTime) > nowMs; })
        .sort(function (a, b) { return Number(a.startTime) - Number(b.startTime); });
    return { zone: upcoming.length ? upcoming[0] : null, active: false };
}

function secStockText(prize) {
    if (!prize || prize.leaveStock == null) return "库存未知";
    var n = Number(prize.leaveStock);
    if (isNaN(n)) return "库存未知";
    return n > 0 ? "剩 " + n : "已抢完(0)";
}

async function secQueryStock(st, session, secId) {
    var resp = await secSafe(st, session, "markSeckill/secConfig", {});
    var zones = secZonesOf(resp) || [];
    for (var i = 0; i < zones.length; i++) {
        if (String(zones[i].id) === String(secId)) {
            var v = zones[i].prize && zones[i].prize.leaveStock;
            var n = Number(v);
            return (v == null || isNaN(n)) ? null : n;
        }
    }
    return null;
}

// 资格：当日已签到。只查模式不补签；抢券模式未签先 domark 再复查（上游 ensure_eligible）
async function secEligible(st, session, allowDomark) {
    var resp = await secSafe(st, session, "markSeckill/todayMarkStatus", {});
    var marked = !!(resp && resp.data && typeof resp.data === "object" && resp.data.markStatus === "marked");
    if (marked || !allowDomark) return { marked: marked, resp: resp };
    secLog("今日未签到，先补签获取秒杀资格...");
    var mark = await secSafe(st, session, "mark31/domark", { date: cmccToday() });
    secLog("补签响应: " + secRespText(mark));
    resp = await secSafe(st, session, "markSeckill/todayMarkStatus", {});
    marked = !!(resp && resp.data && typeof resp.data === "object" && resp.data.markStatus === "marked");
    return { marked: marked, resp: resp };
}

async function secWaitUntil(targetLocalMs, st, session) {
    while (true) {
        var remain = targetLocalMs - Date.now();
        if (remain <= 0) return;
        await cmccSleep(Math.min(remain, CMCC_SECKILL_KEEPALIVE_MS));
        if (targetLocalMs - Date.now() > 60000) {
            var hb = await secSafe(st, session, "markSeckill/todayMarkStatus", {});
            secLog("会话心跳 " + (hb && hb.code === "SUCCESS" ? "ok" : secRespText(hb)) +
                "，距开抢还有 " + ((targetLocalMs - Date.now()) / 60000).toFixed(1) + " 分钟");
        }
    }
}

// 抢券主循环（仅开关开启时调用）：被拒后盯 leaveStock，没货立刻停手
async function secFireRedeem(st, session, zone, endSrvMs, offsetMs) {
    var payload = { secId: String(zone.id), prizeId: String(zone.prize.id) };
    secLog("开始抢购: " + (zone.prize.name || "") + " (secId=" + payload.secId + " prizeId=" + payload.prizeId + ")");
    var lastStockCheck = Date.now();
    for (var attempt = 1; attempt <= CMCC_SECKILL_MAX_ATTEMPTS; attempt++) {
        if (Date.now() + offsetMs > endSrvMs) return { resp: null, reason: "场次窗口已结束" };
        var resp = await secSafe(st, session, "markSeckill/redeem", payload);
        secLog("第" + attempt + "发: " + secRespText(resp));
        if (resp && resp.code === "SUCCESS") return { resp: resp, reason: "SUCCESS" };
        if (resp && CMCC_SECKILL_STOP[resp.status]) return { resp: resp, reason: resp.status };
        // NOT_TIME_IN（打早了）密集重试；其他未知错误按间隔重试
        if (Date.now() - lastStockCheck >= 2000) {
            lastStockCheck = Date.now();
            var stock = await secQueryStock(st, session, payload.secId);
            secLog("库存核对: " + (stock == null ? "未知" : "剩 " + stock));
            if (stock === 0) return { resp: null, reason: "库存已抢完（leaveStock=0），停手" };
        }
        await cmccSleep(resp && resp.status === "NOT_TIME_IN" ? 50 : CMCC_SECKILL_INTERVAL_MS);
    }
    var finalStock = await secQueryStock(st, session, payload.secId);
    if (finalStock === 0) return { resp: null, reason: "库存已抢完（leaveStock=0）" };
    if (finalStock == null) return { resp: null, reason: "连续 " + CMCC_SECKILL_MAX_ATTEMPTS + " 发未中（库存未知）" };
    return { resp: null, reason: "连续 " + CMCC_SECKILL_MAX_ATTEMPTS + " 发未中（剩余库存 " + finalStock + "）" };
}

async function secRunOne() {
    var st = cmccLoad();
    cmccEnsureBase(st);
    var mask = cmccMaskPhone(cmccStatePhone(st)) || cmccMaskPhone(CMCC_CUR);
    if (!cmccStoredSession(st) && !st.jwt && !st.appToken && !st.tpl) {
        return " 尚未获取CK，请打开中国移动 App 进签到页抓参";
    }

    var got = await secSession(st);
    var session = got.session;

    // 1) 服务器时间 / 时钟偏移
    var srvMs = got.sysTimeResp && got.sysTimeResp.data && Number(got.sysTimeResp.data.sysTime);
    if (!srvMs || isNaN(srvMs)) {
        return " sysTime 异常: " + secRespText(got.sysTimeResp) +
            " data=" + secSanitize(JSON.stringify(got.sysTimeResp && got.sysTimeResp.data)).slice(0, 160);
    }
    var offsetMs = srvMs - Date.now();
    secLog(mask + " 服务器时间 " + secFmtTime(srvMs) + "，本机偏移 " + (offsetMs >= 0 ? "+" : "") + Math.round(offsetMs) + "ms");

    // 2) 场次配置
    var cfgResp = await secSafe(st, session, "markSeckill/secConfig", {});
    var zones = secZonesOf(cfgResp);
    if (!zones || !zones.length) {
        var eligNone = await secEligible(st, session, false);
        secLog(mask + " 秒杀资格（当日签到）: " + (eligNone.marked ? "已具备" : "未具备（未签到）") +
            " todayMarkStatus=" + secRespText(eligNone.resp) +
            " markStatus=" + secSanitize(eligNone.resp && eligNone.resp.data && eligNone.resp.data.markStatus));
        return " 无秒杀场次（活动未配置/已结束）: " + secRespText(cfgResp) +
            " data=" + secSanitize(typeof (cfgResp && cfgResp.data) === "string" ? cfgResp.data : JSON.stringify(cfgResp && cfgResp.data)).slice(0, 200) +
            " 资格:" + (eligNone.marked ? "已签到" : "未签到");
    }
    secLog(mask + " 共 " + zones.length + " 个场次:");
    zones.forEach(function (z) {
        var p = z.prize || {};
        secLog("  场次" + z.id + " " + secFmtTime(z.startTime) + " ~ " + secFmtTime(z.endTime).slice(6) +
            "  " + (p.name || "?") + " (prizeId=" + (p.id || "?") + ", " + secStockText(p) +
            (String(p.status) === "1" ? ", 本场已中奖" : "") + ")");
    });

    var picked = secPickZone(zones, srvMs);
    var zone = picked.zone;
    if (!zone) {
        // 全部已结束：仍查资格，给出完整状态
        var elig0 = await secEligible(st, session, false);
        return " 场次全部已结束（共" + zones.length + "场）；今日签到资格: " +
            (elig0.marked ? "已签到" : "未签到") + "（" + secRespText(elig0.resp) + "）";
    }
    var prize = zone.prize || {};
    var startMs = Number(zone.startTime), endMs = Number(zone.endTime);
    secLog(mask + " 选定场次" + zone.id + "：" + secFmtTime(startMs) + " 开抢（" +
        (picked.active ? "进行中" : "距开始 " + Math.round((startMs - srvMs) / 1000) + " 秒") + "）" +
        " 奖品=" + (prize.name || "?") + " " + secStockText(prize));

    // 3) 资格（只查模式不补签）
    var elig = await secEligible(st, session, CMCC_SECKILL_REDEEM_ENABLED);
    secLog(mask + " 秒杀资格（当日签到）: " + (elig.marked ? "已具备" : "未具备（未签到）") +
        " todayMarkStatus=" + secRespText(elig.resp) +
        " markStatus=" + secSanitize(elig.resp && elig.resp.data && elig.resp.data.markStatus));

    var summary = mask + " 场次" + zone.id + " " + secFmtTime(startMs) + (picked.active ? "(进行中)" : "(未开始)") +
        " " + (prize.name || "?") + " " + secStockText(prize) +
        " 资格:" + (elig.marked ? "已签到" : "未签到") +
        (String(prize.status) === "1" ? " 本场已中奖" : "");

    if (!CMCC_SECKILL_REDEEM_ENABLED) {
        secLog(mask + " [只查模式] redeem 开关关闭，不抢券");
        return summary + " [只查，未抢]";
    }

    // ---- 以下仅开关开启时执行 ----
    if (String(prize.status) === "1") return summary + " 本场已抢到，无需重复抢";
    if (Number(prize.leaveStock) === 0) return summary + " 库存为0，不发起抢购";
    if (!elig.marked) return summary + " 资格缺失（补签失败），无法参与";
    if (!picked.active) {
        await secWaitUntil(startMs - offsetMs - CMCC_SECKILL_LEAD_MS, st, session);
    }
    var fired = await secFireRedeem(st, session, zone, endMs, offsetMs);
    if (fired.reason === "SUCCESS") return summary + " 秒杀成功！去 App「我的奖品」核销";
    if (fired.reason === "ZONE_TODAY_COMPLETE") return summary + " 今日已完成中奖，无需重复抢";
    return summary + " 未抢到: " + (CMCC_SECKILL_STOP[fired.reason] || fired.reason);
}


// 一次运行顺序跑完签到+周三+周末+AI豆任务+兑换+豆苗+秒杀，每个号只发一条汇总通知
async function cmccRunOne(opts) {
    var st = cmccLoad();
    cmccEnsureBase(st);
    var sections = [];
    if (opts.wedgrabOnly) {
        try { sections.push((await runWedGrab(cmccLoad())).join("，")); }
        catch (e) { sections.push("周三抢券失败：" + cmccError(e)); }
        sections.forEach(function (l) { cmccLog(l); });
        cmccNotify(sections[0] || "周三抢券完成", sections.slice(1).join("\n"));
        return;
    }
    if (!opts.drawOnly) { try { sections.push((await cmccTaskOne()).join("，")); }
    catch (e) { sections.push("签到失败：" + cmccError(e)); } }
    if (opts.wed) {
        try { sections.push((await runWed(cmccLoad())).join("，")); }
        catch (e) { sections.push("周三充值日失败：" + cmccError(e)); }
    }
    if (opts.games) {
        try { sections.push((await runGames(cmccLoad())).join("，")); }
        catch (e) { sections.push("周末拓展失败：" + cmccError(e)); }
    }
    if (opts.aiTasks) {
        try { sections.push("AI豆任务：" + (await cmccTasksRunOne()).join("，")); }
        catch (e) { sections.push("AI豆任务失败：" + cmccError(e)); }
    }
    if (!opts.drawOnly) { try { sections.push(await goldRunOne(!opts.gold)); }
    catch (e) { sections.push("AI豆兑换失败：" + cmccError(e)); } }
    if (opts.seed) {
        try { sections.push("AI豆苗：" + await seedRunOne()); }
        catch (e) { sections.push("AI豆苗失败：" + cmccError(e)); }
    }
    CMCC_SECKILL_REDEEM_ENABLED = !!opts.seckill;
    if (!opts.drawOnly) { try { sections.push("限时秒杀：" + await secRunOne()); }
    catch (e) { sections.push("限时秒杀失败：" + cmccError(e)); } }
    sections.forEach(function (l) { cmccLog(l); });
    cmccNotify(sections[0] || "完成", sections.slice(1).join("\n"));
}

async function cmccTask(opts) {
    var all = cmccAll();
    var keys = Object.keys(all).filter(function (k) { return k !== "_pending"; });
    if (!keys.length) keys = ["_pending"];
    if (opts.wedgrabOnly) { await runWedGrabAll(keys); return; }
    for (var i = 0; i < keys.length; i++) {
        CMCC_CUR = keys[i];
        try { await cmccRunOne(opts); }
        catch (err) {
            var msg = cmccError(err);
            cmccLog("任务失败 " + cmccMaskPhone(keys[i]) + "：" + msg);
            cmccNotify("失败", msg.slice(0, 200));
        }
        if (i < keys.length - 1) await cmccSleep(3000);
    }
}

function cmccRewrite() {
    if (typeof $response !== "undefined" && $response) {
        cmccOnResponse();
        return;
    }
    if (typeof $request !== "undefined" && $request) {
        var url = $request.url || "";
        if (/\/qwhdsso\/appTokenLogin/i.test(url) || /\/biz-orange\/LN\/.+\/autoLogin/i.test(url)) cmccOnRequestBody();
        else if (/\/qwhdhub\/api\/mark\//.test(url)) cmccOnRequestHeader();
    }
}

if (typeof $request === "undefined" && typeof $response === "undefined") {
    var __opts = { wed: true, games: true, aiTasks: true, gold: false, seed: true, seckill: false };
    if (typeof $argument !== "undefined" && $argument && typeof $argument === "object") {
        var __on = function (v, dflt) { return v === undefined || v === null ? dflt : (v !== false && String(v) !== "false"); };
        var __a = Array.isArray($argument) ? { arg4: $argument[0], arg5: $argument[1], arg6: $argument[2], arg7: $argument[3], arg8: $argument[4], arg9: $argument[5], mode: $argument[6] } : $argument;
        __opts.wed = __on(__a.arg4, true);
        __opts.games = __on(__a.arg5, true);
        __opts.aiTasks = __on(__a.arg6, true);
        __opts.gold = __on(__a.arg7, false);
        __opts.seed = __on(__a.arg8, true);
        __opts.seckill = __on(__a.arg9, false);
        if (__a.mode === 'draw') { __opts = { wed:false, games:true, aiTasks:false, gold:false, seed:false, seckill:false, drawOnly:true }; }
        if (__a.mode === 'wedgrab') { __opts = { wed:false, games:false, aiTasks:false, gold:false, seed:false, seckill:false, wedgrabOnly:true }; }
        if (__a.mode === 'sign') { __opts.games = false; }
    } else if (typeof $argument !== "undefined" && $argument) {
        var __mode = String($argument);
        if (__mode === "sign") __opts = { wed: false, games: false, aiTasks: false, gold: false, seed: false, seckill: false };
        else if (__mode === "wed") __opts = { wed: true, games: false, signOnly: false };
        else if (__mode === "games") __opts = { wed: false, games: true };
        else if (__mode === "draw") __opts = { wed:false, games:true, aiTasks:false, gold:false, seed:false, seckill:false, drawOnly:true };
        else if (__mode === "wedgrab") __opts = { wed:false, games:false, aiTasks:false, gold:false, seed:false, seckill:false, wedgrabOnly:true };
    }
    cmccTask(__opts).catch(function (err) {
        cmccLog("任务失败：" + cmccError(err));
    }).then(function () { $done(); }, function () { $done(); });
} else {
    try { cmccRewrite(); } catch (e) { cmccLog("CK 捕获失败：" + cmccError(e)); }
    $done({});
}
