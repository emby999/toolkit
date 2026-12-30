// QQ音乐 签到与金币领奖 · Loon 版
// 基于 ZenmoFeiShi/Qx 的 qqmusic.js v2.0.1 适配（原作者 TG@ZenMoFiShi，仓库无 LICENSE，仅供个人学习自用）
// 用法：导入插件后进入 QQ 音乐金币签到页一次抓参；之后每 5 分钟自动签到、做收藏/关注行为任务、吃饭/睡觉打卡、音响力升级上报、领奖、抽奖
// ===== Loon 兼容层 =====
const $prefs = {
  valueForKey: function (k) { const v = $persistentStore.read(k); return v === undefined ? null : v; },
  setValueForKey: function (v, k) { return $persistentStore.write(String(v), k); },
  removeValueForKey: function (k) { return $persistentStore.write(null, k); }
};
const $notify = function (t, s, b) { $notification.post(t, s || '', b || ''); };
const $task = {
  fetch: function (o) {
    return new Promise(function (resolve, reject) {
      const cb = function (err, resp, data) {
        if (err) return reject(err);
        resolve({ statusCode: resp.status, headers: resp.headers, body: data });
      };
      const opt = { url: o.url, headers: o.headers || {}, body: o.body, timeout: 30000 };
      if ((o.method || 'GET').toUpperCase() === 'POST') $httpClient.post(opt, cb);
      else $httpClient.get(opt, cb);
    });
  }
};
// ===== 原脚本逻辑 =====
const VERSION = '2.3.1';
const INTERVAL = 2000;
const WINDOW_MS = 150000;
const LOCK = 'qqmusic_loon_lock';
const QK = 'qqmusic_loon_data';
const QLOG = 'qqmusic_loon_logs';
let started = 0, lease = '', day = '';
const MINI = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const APP = 'https://u6.y.qq.com/cgi-bin/musics.fcg';

function businessDay() {
    return new Date(Date.now() + 28800000).toISOString().slice(0, 10);
}

function text(value) {
    return String(value || '').replace(/https?:\/\/[^\s]+/gi, '[链接]').replace(/(?:cookie|authst|authorization|token|musickey|qm_keyst|refresh_key|uin|openid|sign=|bearer)[\s\S]*/gi, '[已隐藏]').replace(/[a-zA-Z0-9_=-]{19,}|\d{7,}/g, '…').replace(/[\r\n\t]+/g, ' ').slice(0, 96);
}

function qlog(stage, msg) {
    const line = new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' ') + ' [' + stage + '] ' + msg;
    console.log('[QQMusic] ' + line);
    try {
        const old = read(QLOG, []);
        write(QLOG, (Array.isArray(old) ? old.slice(-199) : []).concat(line));
    } catch (_) {}
}

function number(x) {
    if (typeof x === 'number' && Number.isFinite(x)) return x;
    return typeof x === 'string' && /^-?\d+$/.test(x) && Number.isFinite(Number(x)) ? Number(x) : null;
}

function problem(message, kind) {
    const e = new Error(message);
    e.qq = true;
    e.kind = kind || 'failed';
    return e;
}

function errText(e) {
    return e && e.qq ? e.message : '运行异常，未确认结果';
}

function decode(response, business) {
    const req = response && response.req_0;
    const value = req && req.data;
    const top = number(response && response.code), code = number(req && req.code);
    const ret = number(value && (value.retCode !== undefined ? value.retCode : value.RetCode !== undefined ? value.RetCode : value.ret));
    if (top !== 0 || code !== 0 || !value || typeof value !== 'object' || (ret !== null && ret !== 0) || (business && ret !== 0)) {
        const msg = text(value && (value.retMsg || value.RetMsg) || req && req.msg);
        const detail = [top,code,ret].map(n => n === null ? '缺失' : n).join('/');
        throw problem('接口返回 ' + detail + (msg ? ' ' + msg : ''));
    }
    return value;
}

function remaining() { return WINDOW_MS - (Date.now() - started); }

function guard(data) {
    if (String($prefs.valueForKey(LOCK)) !== lease || businessDay() !== day) throw problem('运行锁变化或已跨日，留到下轮', 'stop');
    const current = read(QK, null);
    if (!current || String(current.uin) !== String(data.uin) || current.authst !== data.authst) throw problem('登录状态发生变化，请重新运行', 'stop');
}

async function pause(label) {
    if (typeof setTimeout !== 'function') throw problem('运行环境不支持定时器，已停止', 'stop');
    if (remaining() < INTERVAL + 2500) throw problem('本轮时间预算已用完，未处理项下轮重新查询', 'later');
    qlog('等待', label + ' · 2 秒');
    await new Promise(resolve => setTimeout(resolve, INTERVAL));
}

function fetchJSON(url, body, cookie) {
    if (remaining() < 1000) throw problem('未请求，时间不足，留到下轮', 'later');
    const headers = { 'Content-Type':'application/x-www-form-urlencoded', 'User-Agent':UA, 'Accept':'application/json' };
    if (cookie) headers.Cookie = cookie;
    return new Promise((resolve,reject) => {
        let settled = false;
        const timer = setTimeout(() => finish(problem('请求超时，结果待核对', 'network')), Math.min(9000, remaining()));
        function finish(error, result) {
            if (settled) return;
            settled = true;
            if (typeof clearTimeout === 'function') clearTimeout(timer);
            if (error) reject(error); else resolve(result);
        }
        $task.fetch({url,method:'POST',headers,body:typeof body === 'string' ? body : JSON.stringify(body),opts:{hints:false,redirection:false}}).then(r => {
            const code = number(r && r.statusCode);
            if (!code || code < 200 || code >= 300) {
                const halt = [401,403,429].includes(code);
                finish(problem('HTTP ' + (code || '未知'), halt ? 'stop' : 'network'));
                return;
            }
            try { finish(null,JSON.parse(r.body)); } catch (_) { finish(problem('响应不是有效 JSON', 'network')); }
        }, () => finish(problem('网络异常，结果待核对', 'network')));
    });
}

const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) MicroMessenger/8.0 miniProgram";

function read(key, fallback) {
    try {
        const value = $prefs.valueForKey(key);
        return value ? JSON.parse(value) : fallback;
    } catch (e) {
        return fallback;
    }
}

function write(key, value) {
    return $prefs.setValueForKey(JSON.stringify(value), key);
}

function cookieMap(headers) {
    const result = {};
    const names = Object.keys(headers || {});
    for (const name of names) {
        if (name.toLowerCase() !== "cookie") continue;
        const parts = String(headers[name] || "").replace(/cookie\s*:\s*/gi, "").split(";");
        for (const part of parts) {
            const index = part.indexOf("=");
            if (index > 0) result[part.slice(0, index).trim()] = part.slice(index + 1).trim();
        }
    }
    return result;
}

function requestParts(body) {
    try {
        const data = JSON.parse(body || "{}");
        return Object.keys(data).filter(k => /^req_?\d+$/.test(k)).map(k => data[k]).filter(Boolean);
    } catch (e) {
        return [];
    }
}

async function capture() {
    const url = String($request.url || '');
    if (!url.startsWith(APP + '?') || !/[?&]_webcgikey=GetSignInSummary(?:_[A-Za-z0-9_]+)?(?:&|$)/.test(url)) return;
    const cookie = cookieMap($request.headers);
    const parts = requestParts($request.body);
    const authst = cookie.qm_keyst || cookie.qqmusic_key || "";
    const uin = String(cookie.uin || cookie.wxuin || "").replace(/^o/, "");
    if (!parts.some(x => x.method === 'GetSignInSummary')) return;
    const state = read(QK, {}) || {};
    const old = String(state.uin || '') === uin ? state : {};
    if (authst && /^\d+$/.test(uin)) {
        const summary = parts.find(x => x.method === "GetSignInSummary");
        const taskList = parts.find(x => x.method === "GetSignInTaskList");
        const data = {
            uin,
            authst,
            refresh_key: cookie.refresh_key || old.refresh_key || "",
            login_type: cookie.tmeLoginType || old.login_type || "1",
            act_id: summary && summary.param && summary.param.ActID || old.act_id || "Z25hHGi",
            scene_id: taskList && taskList.param && taskList.param.ScenesID || old.scene_id || "2",
            updated_at: Date.now()
        };
        for (const field of ['last_daily','last_refresh_day','lottery_daily','lottery_sign']) if (old[field]) data[field] = old[field];
        const changed = old.authst !== data.authst || old.refresh_key !== data.refresh_key;
        if (write(QK, data) === false) throw problem('登录状态保存失败');
        qlog("凭证", changed ? "登录材料已更新" : "登录材料已校验"); if (changed) $notify("QQ音乐","抓参完成","登录凭证已保存");
        qlog("凭证", data.refresh_key ? "自动续期材料完整" : "缺少 refresh_key");
    }
}

function appComm(data, ct, cv, mesh) {
    return {
        g_tk: hash33(data.authst),
        uin: Number(data.uin),
        format: "json",
        inCharset: "utf-8",
        outCharset: "utf-8",
        notice: 0,
        platform: "h5",
        needNewCode: 1,
        ct: ct === undefined ? 23 : ct,
        cv: cv === undefined ? 0 : cv,
        mesh_devops: mesh || "DevopsBase"
    };
}

async function appPost(data, method, requests, options) {
    if (MUTATIONS[method]) await pause(MUTATIONS[method]);
    guard(data);
    const list = Array.isArray(requests) ? requests : [requests];
    const opts = options || {};
    const payload = { comm: appComm(data, opts.ct, opts.cv, opts.mesh) };
    list.forEach((req, index) => payload["req_" + index] = req);
    const body = JSON.stringify(payload);
    const url = APP + "?_webcgikey=" + encodeURIComponent(method) + "&_=" + Date.now() + "&sign=" + zzcSign(body);
    return fetchJSON(url, body, "uin=o" + data.uin + "; qm_keyst=" + data.authst);
}

async function refreshKey(data) {
    if (!data.refresh_key) return { ok: false, message: "缺少 refresh_key" };
    qlog("续期", "开始刷新 musickey");
    const response = await fetchJSON(MINI, {
        comm: {
            ct: 24,
            cv: 0,
            format: "json",
            tmeAppID: "qqmusic",
            tmeLoginType: data.login_type || "1",
            uin: Number(data.uin),
            authst: data.authst
        },
        req1: {
            module: "music.login.LoginServer",
            method: "Login",
            param: {
                str_musicid: data.uin,
                musicid: Number(data.uin),
                musickey: data.authst,
                refresh_key: data.refresh_key,
                loginMode: 2
            }
        }
    });
    const req = response.req1 || response.req_0;
    const result = req && req.data;
    if (response.code === 0 && req && req.code === 0 && result && result.musickey) {
        guard(data);
        data.authst = result.musickey;
        if (result.refresh_key) data.refresh_key = result.refresh_key;
        data.updated_at = Date.now();
        const state = {};
        for (const key of ['uin','authst','refresh_key','login_type','act_id','scene_id','updated_at','last_daily','lottery_daily','lottery_sign','last_refresh_day']) {
            if (data[key] !== undefined) state[key] = data[key];
        }
        if (write(QK, state) === false) throw problem('续期成功但本机未保存','stop');
        const days = Math.round(Number(result.keyExpiresIn || 0) / 86400);
        qlog("续期", "成功，约 " + days + " 天有效");
        return { ok: true, days };
    }
    const message = '续期被拒绝 code=' + number(req && req.code !== undefined ? req.code : response.code);
    qlog("续期", message);
    return { ok: false, message };
}

async function signState(data, actID) {
    const activity = actID || data.act_id || "Z25hHGi";
    const response = await appPost(data, "GetSignInSummary_GetSignInTaskList", [{
        module: "music.actCenter.ActCenterSignNewSvr",
        method: "GetSignInSummary",
        param: { ActID: activity }
    }, {
        module: "music.actCenter.ActCenterSignNewSvr",
        method: "GetSignInTaskList",
        param: { ActID: activity, ScenesID: data.scene_id || "2" }
    }]);
    const summary = response.req_0;
    const tasks = response.req_1;
    if (response.code !== 0 || !summary || summary.code !== 0 || !tasks || tasks.code !== 0) throw problem('签到查询失败：' + [number(response.code),number(summary && summary.code),number(tasks && tasks.code)].join('/'));
    const summaryData = summary.data || {};
    const taskData = tasks.data || {};
    if (summaryData.retCode !== 0 || taskData.retCode !== 0) throw problem('签到状态异常：' + number(summaryData.retCode || taskData.retCode));
    const list = (taskData.TaskListInfo || {}).TaskList || {};
    return {
        info: taskData.Info || summaryData.Info || {},
        tasks: Object.assign({}, list.ContinueTaskList || {}, list.MonthTaskList || {}, list.WeekTaskList || {}, list.YearTaskList || {}, list.AccTaskList || {}, list.ByDayTaskList || {})
    };
}

const MUTATIONS = {SignIn:'签到', AwardPrize:'领取签到奖励', UserCoinLottery:'抽奖'};

function storeDay(data, field) {
    guard(data);
    const state = read(QK, {});
    data[field] = state[field] = day;
    if (write(QK, state) === false) throw problem('签到记录保存失败，请检查本机存储', 'stop');
}

async function dailySign(data, actID) {
    const activity = actID || data.act_id || 'Z25hHGi';
    let state = await signState(data, activity), signed = false, count = 0;
    const signedFlag = state.info.IsSignIn;
    if (![true,false,0,1,'0','1'].includes(signedFlag)) throw problem('签到状态不明，未提交');
    if (!Number(signedFlag)) {
        const response = await appPost(data, 'SignIn', {
            module:'music.actCenter.ActCenterSignNewSvr', method:'SignIn',
            param:{ActID:activity, ScenesID:data.scene_id || '2'}
        });
        const result = decode(response, true);
        if (!result.Info || Number(result.Info.IsSignIn) !== 1) throw problem('签到回执未确认');
        signed = true;
        state = await signState(data, activity);
    }
    const seen = new Set();
    for (const task of Object.values(state.tasks)) {
        if (!task || number(task.State) !== 2 || !task.ID || seen.has(String(task.ID))) continue;
        seen.add(String(task.ID));
        const response = await appPost(data, 'AwardPrize', {
            module:'music.actCenter.ActCenterSignNewSvr', method:'AwardPrize',
            param:{ActID:activity,TaskID:task.ID}
        });
        const item = response && response.req_0;
        if (item && item.data && number(item.data.retCode) === 100004) {
            const fresh = await signState(data,activity);
            const same = Object.values(fresh.tasks).find(x => x && String(x.ID) === String(task.ID));
            if (!same || number(same.State) !== 1) throw problem('签到奖励状态待核对（100004）');
            continue;
        }
        decode(response, true);
        count++;
        qlog('签到', '奖励已领取：' + (text(task.Name) || '签到奖励'));
    }
    return (signed ? '签到成功' : '今日已签到') + (count ? '，领取签到奖励 ' + count + ' 次' : '');
}

async function lottery(data, stats) {
    const play = { Param:1, Playid:'PR-Lottery-20240408-33489273491' };
    if (data.act_id !== 'Z156KEu' && !today(data.lottery_sign)) {
        stats.daily.push('抽奖活动：' + await dailySign(data, 'Z156KEu'));
        storeDay(data, 'lottery_sign');
    }
    let prior = Infinity;
    while (true) {
        const response = await appPost(data, 'GetCoinUserInfo', {
            module:'music.actCenter.CoinLotterySvr',method:'GetCoinUserInfo',param:play
        }, {mesh:'DevopsLiaoyu'});
        const result = decode(response, false);
        const left = number(result.lotteryRemain);
        if (left === null || left < 0 || !Number.isInteger(left)) throw problem('抽奖剩余次数未知');
        if (!left) break;
        if (left >= prior) throw problem('抽奖剩余次数未减少，暂停处理');
        prior = left;
        const raw = await appPost(data,'UserCoinLottery',{
            module:'music.actCenter.CoinLotterySvr',method:'UserCoinLottery',param:play
        },{mesh:'DevopsLiaoyu'});
        const gift = decode(raw,false);
        if (number(gift.ret) !== 0) throw problem('抽奖结果未确认');
        stats.draws++;
        try {
            const g = typeof gift.lotteryGift === 'string' ? JSON.parse(gift.lotteryGift) : gift.lotteryGift;
            for (const row of g && Array.isArray(g.results) ? g.results : []) {
                const name = text(row && row.info && row.info.prizeName);
                if (name) stats.gifts.push(name + '×' + (number(row.num) || 1));
            }
        } catch (_) { qlog('抽奖','回执成功，奖品详情不可读'); }
    }
    storeDay(data, 'lottery_daily');
    qlog('抽奖', '剩余 0 次，本轮抽取 ' + stats.draws + ' 次');
}

function excludedTask(task) {
    const text = (task.Name || "") + " " + (task.TaskActTypID || "");
    return /红包雨|集卡|RedPacket/i.test(text);
}

function sources() {
    const list = [];
    function add(label, act, module, method, param, options) {
        list.push({label,act,request:{module,method,param},options});
    }
    const floorIds = [193,71,161,123,144,104,347,77];
    for (const id of floorIds) {
        add(id === 193 ? '日常任务' : id === 71 ? '视频进度' : '任务列表' + id, 'Z1NRf2o', 'music.activeCenter.FloorManagerSvr', 'GetFloors', {
            Release:1, PageID:'18NtBy', PersonalityMode:1, FloorIDs:[id]
        },{ct:1,cv:200305,mesh:'DevopsCoinCenter3'});
    }
    const modules = [['定时宝箱','Z1NRf2o','ZGp4ja'],['音响力','1nsAQf','Z1jtHy7']];
    modules.forEach(([label,act,id]) => add(label, act, 'music.activeCenter.ActTaskNewSvr', 'GetTaskModules', {actID:act,taskModuleIDs:[id]}));
    for (const method of ['EatMainPage','SleepMainPage']) add(method === 'EatMainPage' ? '吃饭页' : '睡觉页','GHs5y','music.actCenter.CoinsActiveSvr',method,{PageID:''});
    return list;
}

function taskKey(t) { return String(t._actID) + ':' + String(t.ID); }
function taskTitle(t) { return text(t.Name) || '未命名任务'; }
function video(t) {
    if ([1003,1004].includes(number(t.Type)) || /视频|看广告|翻倍广告/.test(t.Name || '')) return true;
    try {
        let ext = t.Ext && t.Ext.ActExt;
        if (typeof ext === 'string') ext = JSON.parse(ext);
        return !!(ext && ext.adPos && ext.adPos.ios);
    } catch (_) { return false; }
}
function tier(t) { return /^积分中心看视频广告得金币任务/.test(t.Name || ''); }
function isSleepTask(t) {
    // 睡觉主任务（午睡/晚睡）只能走 EndSleep/GetSleepPrize，进通用 AwardTaskPrize 会报 100026 参数校验失败
    if (/^(午睡|晚睡|午觉|晚觉)$/.test(String(t.Name || '').trim())) return true;
    return String(t._actID || '') === 'GHs5y' && number(t.Type) === 1610 && /睡|觉/.test(t.Name || '') && !/气泡|宝箱/.test(t.Name || '');
}
function classify(t) {
    if (excludedTask(t)) return 'excluded';
    const s = number(t.State);
    if (isSleepTask(t)) return s === 3 ? 'done' : 'sleep';
    if (String(t.TaskActTypID || '') === 'emptyTask') return 'entry'; // 入口占位（抽奖/吃饭/睡觉/集卡/红包雨），无单独奖，不进领奖队列
    if (s === 2) return 'ready';
    if (s === 3 || (number(t.TaskMaxTimes) > 0 && number(t.TaskFinishTime) >= number(t.TaskMaxTimes))) return 'done';
    if (s !== 1) return 'inactive';
    if (tier(t)) return 'tier';
    if (video(t)) return 'video';
    if (number(t.Type) === 600) return 'timer';
    return 'pending';
}

function collect(root,source) {
    const map = new Map();
    let nodes = 0;
    function visit(v,act,depth) {
        if (depth > 30 || ++nodes > 80000) throw problem('任务数据过大，已跳过该组');
        if (typeof v === 'string') {
            if (!/^\s*[\[{]/.test(v)) return;
            try { v = JSON.parse(v); } catch (_) { return; }
        }
        if (!v || typeof v !== 'object') return;
        if (Array.isArray(v)) { for (const x of v) visit(x,act,depth+1); return; }
        const current = v.ActID || v.actID || act;
        if (v.ID && current && v.Type !== undefined && v.State !== undefined && Array.isArray(v.PrizeList)) {
            const task = Object.assign({}, v, {_actID:current,_src:source});
            const k = taskKey(task);
            if (!map.has(k) || number(task.State) === 3 || (number(task.State) === 2 && number(map.get(k).State) !== 3)) map.set(k,task);
        }
        for (const k of Object.keys(v)) if (typeof v[k] === 'object' || typeof v[k] === 'string') visit(v[k], current, depth+1);
    }
    visit(root,source.act,0);
    return map;
}

function problemAt(stats,stage,e) {
    if (e && (e.kind === 'stop' || e.kind === 'later')) throw e;
    const msg = stage + '：' + errText(e);
    stats.issues.push(msg);
    qlog('异常',msg);
}

async function scan(data,src,stats) {
    const r = await appPost(data,src.request.method,src.request,src.options);
    const value = decode(r,false);
    const group = collect(value,src);
    for (const [key,t] of stats.tasks) if (t._src === src && !group.has(key)) stats.tasks.delete(key);
    for (const [key,t] of group) stats.tasks.set(key,t);
    return group;
}

async function queryTasks(data,stats) {
    const list = sources();
    let failures = 0;
    for (const src of list) {
        try { await scan(data,src,stats); failures = 0; }
        catch (e) {
            problemAt(stats,src.label,e);
            if (e.kind === 'network' && ++failures >= 2) throw problem('网络连续异常，本轮停止','stop');
        }
    }
    if (!stats.tasks.size) throw problem('本轮未取得有效任务列表');
    const ordinary = list[0];
    const pending = Array.from(stats.tasks.values()).some(t => t._src === ordinary && classify(t) === 'pending');
    if (pending && remaining() > 12000) {
        qlog('复查','重新核对普通任务进度');
        try { await scan(data,ordinary,stats); } catch (e) { problemAt(stats,'复查日常进度',e); }
    }
}


// ===== App 行为类任务（收藏歌曲/歌单/有声书、关注歌手）=====
// 参考 ShuiLiZe/QingLong app_task_report 链路：查原状态 -> 做动作 -> 重查任务
// State 1->2 -> 撤销临时收藏/关注，领奖走现有 AwardTaskPrize 流程。
const BEHAVIOR_TASK_IDS = {favorite_song:'Z1mKlEI',favorite_playlist:'ZBiJs9',favorite_audiobook:'Z5bnvq',follow_singer:'2wgcMV'};
const BEHAVIOR_TYPES = {favorite_song:8,favorite_playlist:9,favorite_audiobook:36,follow_singer:13};
const BEHAVIOR_TYP_IDS = {'2tuNRp':'favorite_song','CeYSX':'favorite_audiobook'};
const BEHAVIOR_CANDIDATES = {favorite_playlist:['9611383852'],favorite_audiobook:['93654004'],follow_singer:['0039zms40xSD5K']};
const BEHAVIOR_LABELS = {favorite_song:'收藏歌曲',favorite_playlist:'收藏歌单',favorite_audiobook:'收藏有声书',follow_singer:'关注歌手'};

function behaviorKind(t) {
    if (excludedTask(t) || number(t.State) !== 1) return '';
    for (const kind of Object.keys(BEHAVIOR_TASK_IDS)) if (String(t.ID) === BEHAVIOR_TASK_IDS[kind]) return kind;
    for (const kind of Object.keys(BEHAVIOR_TYPES)) if (number(t.Type) === BEHAVIOR_TYPES[kind]) return kind;
    return BEHAVIOR_TYP_IDS[String(t.TaskActTypID || '')] || '';
}
function sleepMs(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function appOk(node) {
    if (!node || typeof node !== 'object') return false;
    if (node.code !== undefined && number(node.code) !== 0) return false;
    const d = node.data;
    if (!d || typeof d !== 'object') return true;
    for (const k of ['retCode','RetCode','ret','Ret','code']) if (k in d && number(d[k]) !== 0) return false;
    if ((typeof d.result === 'number' || typeof d.result === 'string') && number(d.result) !== 0) return false;
    return true;
}
async function appNode(data, method, module, param, options) {
    const r = await appPost(data, method, {module, method, param}, options);
    return (r && r.req_0) || {};
}
async function minaNode(data, method, module, param) {
    guard(data);
    const r = await fetchJSON(MINI, {
        comm:{uin:Number(data.uin),authst:data.authst,mina:1,appid:'wxada7aab80ba27074',ct:29,cv:0,format:'json'},
        req_0:{module,method,param}
    }, 'uin=o' + data.uin + '; qm_keyst=' + data.authst);
    return (r && r.req_0) || {};
}
function behaviorStatus(v) {
    if (v === true || v === 1 || v === '1' || v === 'true') return true;
    if (v === false || v === 0 || v === '0' || v === 'false') return false;
    return null;
}
function targetStatus(root, target) {
    target = String(target);
    const stack = [root]; let seen = 0;
    while (stack.length && seen < 4000) {
        seen++;
        const v = stack.pop();
        if (Array.isArray(v)) { for (const x of v) stack.push(x); continue; }
        if (!v || typeof v !== 'object') continue;
        if (target in v) { const g = behaviorStatus(v[target]); if (g !== null) return g; }
        for (const k of ['id','userid','userId','mid','singerMID','singerMid']) {
            if (String(v[k] || '') === target) {
                for (const sk of ['status','follow','followed','isFollow','fav','isFav','operation','oper']) {
                    if (sk in v) { const g = behaviorStatus(v[sk]); if (g !== null) return g; }
                }
            }
        }
        for (const k of Object.keys(v)) if (v[k] && typeof v[k] === 'object') stack.push(v[k]);
    }
    return null;
}
function followStatus(dataObj, target, maps) {
    if (!dataObj || typeof dataObj !== 'object') return null;
    const got = targetStatus(dataObj, target);
    if (got !== null) return got;
    if (!maps) return null;
    const entries = [];
    for (const k of maps) {
        const m = dataObj[k];
        if (m && typeof m === 'object' && !Array.isArray(m)) entries.push(...Object.values(m));
    }
    return entries.length === 1 ? behaviorStatus(entries[0]) : null;
}
function behaviorValues(root, keys) {
    const out = [], stack = [root];
    while (stack.length) {
        const v = stack.pop();
        if (Array.isArray(v)) { for (const x of v) stack.push(x); continue; }
        if (!v || typeof v !== 'object') continue;
        for (const k of Object.keys(v)) {
            const item = v[k];
            if (keys.includes(k) && (typeof item === 'string' || typeof item === 'number')) out.push(String(item));
            if (item && typeof item === 'object') stack.push(item);
        }
    }
    return out;
}
async function waitTaskReady(data, task, stats) {
    for (let i = 0; i < 4; i++) {
        await sleepMs(1500);
        if (remaining() < 6000) break;
        try {
            const group = await scan(data, task._src, stats);
            const t = group.get(taskKey(task));
            if (t && number(t.State) === 2) return true;
            if (t && number(t.State) === 3) return true;
        } catch (e) { qlog('行为', '任务状态复查异常：' + errText(e)); }
    }
    return false;
}
async function searchCandidates(data, searchType) {
    const node = await appNode(data, 'DoSearchForQQMusicMobile', 'music.search.SearchCgiService', {
        query:'音乐',highlight:1,searchid:'',sub_searchid:0,search_type:searchType,sin:0,ein:29,
        page_num:1,num_per_page:15,cat:2,grp:1,remoteplace:'txt.mqq.all',multi_zhida:1
    }, {ct:1,cv:200605});
    if (!appOk(node)) return [];
    const d = node.data || {};
    if (searchType === 4) return behaviorValues(d, ['dissid']).filter(v => /^\d+$/.test(v));
    return behaviorValues(d, ['mid','singerMID','singer_mid']).filter(v => /^[A-Za-z0-9]{10,20}$/.test(v));
}
async function songCandidates(data) {
    const node = await minaNode(data, 'GetDetail', 'music.musicToplist.Toplist', {topId:26,offset:0,num:10,withTags:true});
    const body = (node.data && node.data.data) || {};
    const out = [];
    for (const s of body.song || []) {
        const id = number(s && s.songId);
        if (id) out.push({songId:id, songType:number(s.songType) || 0});
    }
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i],out[j]] = [out[j],out[i]]; }
    return out;
}
async function tryFavoriteSong(data, task, stats) {
    let candidates;
    try { candidates = await songCandidates(data); }
    catch (e) { return [false, '候选获取失败：' + errText(e)]; }
    let tried = 0, lastNote = '';
    for (const song of candidates) {
        if (remaining() < 12000) return [false, '时间不足，下轮继续'];
        let node;
        try {
            node = await appNode(data, 'AddSonglist', 'music.musicasset.PlaylistDetailWrite', {
                dirId:201,tid:0,bFmtUtf8:true,v_songInfo:[{songId:song.songId,songType:song.songType}]
            }, {ct:1,cv:200605});
        } catch (e) { qlog('行为', '收藏歌曲失败：' + errText(e)); continue; }
        const result = node.data && typeof node.data.result === 'object' ? node.data.result : {};
        const entries = Array.isArray(result.songlist) ? result.songlist : [];
        const entry = entries.find(x => x && String(x.songId || x.backendSongId) === String(song.songId));
        if (!entry || !('existed' in entry)) return [false, '返回结构未知，放弃'];
        if (number(entry.existed) !== 0) continue;
        tried++;
        const ready = await waitTaskReady(data, task, stats);
        let cleaned = false;
        try {
            const del = await appNode(data, 'DelSonglist', 'music.musicasset.PlaylistDetailWrite', {
                dirId:201,tid:0,bFmtUtf8:true,v_songInfo:[{songId:song.songId,songType:song.songType}]
            }, {ct:1,cv:200605});
            cleaned = appOk(del);
        } catch (e) { qlog('行为', '撤销临时收藏歌曲失败：' + errText(e)); }
        const note = cleaned ? '临时收藏已撤销' : '临时收藏撤销失败，可能仍有残留';
        if (!cleaned) stats.issues.push('收藏歌曲临时收藏撤销失败');
        if (ready) return [true, note];
        lastNote = note;
        qlog('行为', '收藏歌曲后任务状态未更新，换下一首候选');
    }
    return [false, tried ? '任务状态未更新（已试 ' + tried + ' 首，' + lastNote + '）' : '没找到可收藏的歌曲'];
}
async function tryFavByFollow(data, task, stats, kind) {
    const isPlaylist = kind === 'favorite_playlist';
    let candidates = [...BEHAVIOR_CANDIDATES[kind]];
    try {
        if (isPlaylist) candidates.push(...await searchCandidates(data, 4));
        else {
            const node = await appNode(data, 'GetChannelPageV2', 'music.longRadio.LongRadioContent', {
                tabIndex:-1,abt:'39445_39445003',splashEndInterval:-1,categoryId:'42800344',page:1
            }, {ct:1,cv:200605});
            if (appOk(node)) candidates.push(...behaviorValues(node.data || {}, ['albumID','albumId','album_id','radioID','radioId','radio_id']).filter(v => /^\d{6,12}$/.test(v)));
        }
    } catch (e) { qlog('行为', BEHAVIOR_LABELS[kind] + '候选搜索失败：' + errText(e)); }
    candidates = [...new Set(candidates)];
    for (const id of candidates) {
        if (remaining() < 12000) return [false, '时间不足，下轮继续'];
        try {
            const q = await appNode(data, 'QueryFollowStatus', 'music.follow.FollowStatus',
                {type:isPlaylist ? 500 : 400, id:String(id)}, {ct:1,cv:200605});
            if (!appOk(q)) continue;
            if (followStatus(q.data || {}, id, ['m_user_status','m_singer_status']) !== false) continue;
            const node = isPlaylist
                ? await appNode(data, 'FavPlaylist', 'music.musicasset.PlaylistFavWrite', {v_playlistId:[Number(id)]}, {ct:1,cv:200605})
                : await appNode(data, 'do_favor', 'music.favorSystemWrite.FavorSystem', {reqtype:1,fav_type:1,vec_id:[String(id)]}, {ct:23,cv:0});
            if (!appOk(node)) continue;
        } catch (e) { qlog('行为', BEHAVIOR_LABELS[kind] + '失败：' + errText(e)); continue; }
        const ready = await waitTaskReady(data, task, stats);
        let cleaned = false;
        try {
            const del = isPlaylist
                ? await appNode(data, 'CancelFavPlaylist', 'music.musicasset.PlaylistFavWrite', {v_playlistId:[Number(id)]}, {ct:1,cv:200605})
                : await appNode(data, 'do_favor', 'music.favorSystemWrite.FavorSystem', {reqtype:2,fav_type:1,vec_id:[String(id)]}, {ct:23,cv:0});
            cleaned = appOk(del);
        } catch (e) { qlog('行为', '撤销临时' + BEHAVIOR_LABELS[kind] + '失败：' + errText(e)); }
        const note = cleaned ? '临时收藏已撤销' : '临时收藏撤销失败，可能仍有残留';
        if (!cleaned) stats.issues.push(BEHAVIOR_LABELS[kind] + '临时收藏撤销失败');
        return ready ? [true, note] : [false, '任务状态未更新（' + note + '）'];
    }
    return [false, '没找到可收藏的' + (isPlaylist ? '歌单' : '有声书')];
}
async function tryFollowSinger(data, task, stats) {
    let candidates = [...BEHAVIOR_CANDIDATES.follow_singer];
    try { candidates.push(...await searchCandidates(data, 7)); }
    catch (e) { qlog('行为', '歌手候选搜索失败：' + errText(e)); }
    candidates = [...new Set(candidates)];
    for (const mid of candidates) {
        if (remaining() < 12000) return [false, '时间不足，下轮继续'];
        try {
            const q = await appNode(data, 'cgi_qry_concern_status', 'music.concern.ConcernSystem',
                {vec_userinfo:[{usertype:1,userid:mid}]}, {ct:1,cv:200605});
            if (!appOk(q)) continue;
            if (followStatus(q.data || {}, mid, ['map_singer_status','map_user_status']) !== false) continue;
            const node = await appNode(data, 'cgi_concern_user_v2', 'music.concern.ConcernSystem', {
                bussinesstype:'',source:137,opertype:0,bussinessid:'',userinfo:{userid:mid,usertype:1}
            }, {ct:23,cv:0});
            if (!appOk(node)) continue;
        } catch (e) { qlog('行为', '关注歌手失败：' + errText(e)); continue; }
        const ready = await waitTaskReady(data, task, stats);
        let cleaned = false;
        try {
            const del = await appNode(data, 'cgi_concern_user_v2', 'music.concern.ConcernSystem', {
                bussinesstype:'',source:137,opertype:1,bussinessid:'',userinfo:{userid:mid,usertype:1}
            }, {ct:23,cv:0});
            cleaned = appOk(del);
        } catch (e) { qlog('行为', '撤销临时关注歌手失败：' + errText(e)); }
        const note = cleaned ? '临时关注已撤销' : '临时关注撤销失败，可能仍有残留';
        if (!cleaned) stats.issues.push('关注歌手临时关注撤销失败');
        return ready ? [true, note] : [false, '任务状态未更新（' + note + '）'];
    }
    return [false, '没找到可关注的歌手'];
}
async function doBehaviorTasks(data, stats) {
    const pending = Array.from(stats.tasks.values()).filter(t => behaviorKind(t));
    if (!pending.length) { qlog('行为', '无待完成行为任务（收藏/关注）'); return; }
    qlog('行为', '待完成行为任务 ' + pending.length + ' 项：' + pending.map(t => BEHAVIOR_LABELS[behaviorKind(t)] + '「' + taskTitle(t) + '」').join('、'));
    for (const task of pending) {
        const kind = behaviorKind(task);
        if (!kind) continue;
        if (remaining() < 15000) { qlog('行为', '时间不足，剩余行为任务下轮继续'); break; }
        let ok = false, note = '';
        try {
            if (kind === 'favorite_song') [ok, note] = await tryFavoriteSong(data, task, stats);
            else if (kind === 'follow_singer') [ok, note] = await tryFollowSinger(data, task, stats);
            else [ok, note] = await tryFavByFollow(data, task, stats, kind);
        } catch (e) {
            if (e.kind === 'stop' || e.kind === 'later') throw e;
            note = '异常：' + errText(e);
        }
        if (ok) { stats.behaviorDone++; qlog('行为', '已完成：' + taskTitle(task) + '（' + note + '）'); }
        else { stats.behaviorFail++; qlog('行为', '未完成：' + taskTitle(task) + '（' + note + '）'); }
    }
}

// ===== 吃饭/睡觉打卡（参考 ShuiLiZe/QingLong meal_checkin/sleep_checkin）=====
async function doMealSleep(data, stats) {
    for (const t of Array.from(stats.tasks.values())) {
        if (number(t.Type) === 1610 && number(t.State) === 1 && !isSleepTask(t)) {
            try {
                const r = await appPost(data, 'TaskActDataReport', {module:'music.activeCenter.ActTaskNewSvr', method:'TaskActDataReport', param:{actID:t._actID, taskID:t.ID, actData:1}});
                const d = (r.req_0 || {}).data || {};
                if (number(d.retCode) === 0) { stats.mealDone++; qlog('吃饭', '已登记打卡，待领奖'); }
                else qlog('吃饭', '登记未确认 ret=' + d.retCode);
            } catch (e) { if (e.kind === 'stop' || e.kind === 'later') throw e; qlog('吃饭', '登记失败：' + errText(e)); }
        }
    }
    if (stats.mealDone) { await sleepMs(1500); await queryTasks(data, stats); }
    // 音响力升级金币奖励：通用 TaskActDataReport 上报即可（2026-12-28 实测 State 1->3 直接到账）
    for (const t of Array.from(stats.tasks.values())) {
        if (number(t.State) === 1 && (String(t.TaskActTypID || '') === 'ZGhsG2' || t.Name === '升级金币奖励')) {
            try {
                const r = await appPost(data, 'TaskActDataReport', {module:'music.activeCenter.ActTaskNewSvr', method:'TaskActDataReport', param:{actID:t._actID, taskID:t.ID, actData:1}});
                const d = (r.req_0 || {}).data || {};
                if (number(d.retCode) === 0) {
                    await sleepMs(1500);
                    try { await scan(data, t._src, stats); } catch (_) {}
                    const after = stats.tasks.get(taskKey(t));
                    if (after && number(after.State) === 3) { stats.upgradeDone++; qlog('音响力', '升级金币奖励已上报到账'); }
                    else if (after && number(after.State) === 2) { stats.upgradeDone++; qlog('音响力', '升级金币奖励已上报，待通用领奖'); }
                    else qlog('音响力', '升级上报已提交，状态待下轮核对');
                } else qlog('音响力', '升级上报未确认 ret=' + d.retCode);
            } catch (e) { if (e.kind === 'stop' || e.kind === 'later') throw e; qlog('音响力', '升级上报失败：' + errText(e)); }
        }
    }
    try {
        const node = await appNode(data, 'SleepMainPage', 'music.actCenter.CoinsActiveSvr', {PageID:''}, {ct:1, cv:200605});
        const d = node.data || {};
        const status = String(d.sStatus);
        if (!d.ActID || status === 'undefined') { qlog('睡觉', '无睡觉活动状态'); return; }
        const sleepTask = d.sleepTask || {};
        const extra = d.Extra || {};
        // 北京时间小时（Loon 在国内时区，但按 UTC+8 算更稳）
        const hour = new Date(Date.now() + 28800000).getUTCHours();
        if (['9','10'].includes(status)) { qlog('睡觉', '等待睡觉时段 status=' + status + '（午睡12-14点、晚睡21点后）'); return; }
        if (!['1','2','3','4','5','6','7','8'].includes(status)) { qlog('睡觉', '未知状态 status=' + status); return; }
        const noon = ['1','2','3','4'].includes(status);
        const label = noon ? '午睡' : '晚睡';
        const param = {type: noon ? 1 : 2};
        // 状态机（2026-12-30 实测修正）：1/5=未到时段，2/6=可睡（按钮「我要睡了」），3/7=可起床，4/8=完成
        // 旧版把 6 当等起床，晚睡从未 DoSleep，跨零点 EndSleep 报 100027
        if (['1','5'].includes(status)) { qlog('睡觉', label + '未到睡觉时段 status=' + status); return; }
        const inSleepWindow = noon ? (hour >= 12 && hour < 14) : (hour >= 21);
        const start = ['2','6'].includes(status) && number(sleepTask.State) !== 2 && inSleepWindow;
        const wakeDone = noon ? '4' : '8';
        if (['2','6'].includes(status) && number(sleepTask.State) !== 2 && !inSleepWindow) {
            qlog('睡觉', label + '已过睡觉窗口 status=' + status + '，本轮不打卡'); return;
        }
        if (start) {
            const r = await appNode(data, 'DoSleep', 'music.actCenter.CoinsActiveSvr', param, {ct:1, cv:200605});
            const rd = r.data || {};
            if (number(rd.RetCode) !== 0 && number(rd.retCode) !== 0) { qlog('睡觉', label + '打卡未确认 RetCode=' + (rd.RetCode !== undefined ? rd.RetCode : rd.retCode)); return; }
            stats.sleepDone++; qlog('睡觉', label + '已打卡，等待起床时段');
            return;
        }
        if (['2','6'].includes(status)) {
            // 已打卡等待起床：sleepTask.State=2 只是进度达成，未到起床时段不能领（通用领奖报100026）
            // 午睡起床时段 14:00 后；晚睡跨零点后（0-6点）视为起床时段。未到只等待不报错。
            const wakeTime = noon ? hour >= 14 : hour < 6;
            if (!wakeTime) { qlog('睡觉', label + '已打卡，等待起床时段 status=' + status + ' sleepTask.State=' + sleepTask.State); return; }
            qlog('睡觉', label + '已到起床时段 status=' + status + '，提交起床打卡');
        }
        if (status === wakeDone && number(sleepTask.State) !== 2) { qlog('睡觉', label + '已完成，暂无待领奖励'); return; }
        if (!sleepTask.ID && number(sleepTask.State) !== 2) { qlog('睡觉', label + '无已打卡任务 status=' + status + '，不提交起床'); return; }
        if (status !== wakeDone) {
            const end = await appNode(data, 'EndSleep', 'music.actCenter.CoinsActiveSvr', param, {ct:1, cv:200605});
            const ed = end.data || {};
            const ecode = ed.RetCode !== undefined ? ed.RetCode : ed.retCode;
            if (number(ecode) !== 0) { qlog('睡觉', label + '起床打卡未确认 RetCode=' + ecode + '，等待下轮'); return; }
            qlog('睡觉', label + '起床打卡已提交');
            await sleepMs(1200);
        }
        const prize = await appNode(data, 'GetSleepPrize', 'music.actCenter.CoinsActiveSvr', param, {ct:1, cv:200605});
        const pd = prize.data || {};
        const pcode = pd.RetCode !== undefined ? pd.RetCode : pd.retCode;
        if (number(pcode) !== 0) { qlog('睡觉', label + '领奖未确认 RetCode=' + pcode + '，等待下轮核对'); return; }
        let coins = number(pd.awardValue) || number(pd.RewardGold) || number(pd.coinNum) || number(pd.rewardCoins) || 0;
        if (!coins && pd.reply && typeof pd.reply === 'object') coins = number(pd.reply.awardValue) || number(pd.reply.RewardGold) || number(pd.reply.coinNum) || 0;
        // 复查 sleepTask 是否已领
        let confirmed = coins > 0;
        try {
            const again = await appNode(data, 'SleepMainPage', 'music.actCenter.CoinsActiveSvr', {PageID:''}, {ct:1, cv:200605});
            const ad = again.data || {};
            if (ad.sleepTask && number(ad.sleepTask.State) === 3) confirmed = true;
            qlog('睡觉', '领奖后复查 status=' + ad.sStatus + ' sleepTask.State=' + (ad.sleepTask && ad.sleepTask.State));
        } catch (_) {}
        if (confirmed) {
            stats.sleepDone++;
            if (coins > 0) stats.coins += coins;
            qlog('睡觉', label + '基础奖励已领' + (coins > 0 ? ' +' + coins + ' 金币' : '（接口未返回金额，最高 ' + (extra.Coins || '?') + '）'));
        } else {
            qlog('睡觉', label + '领奖已提交，未确认到账，下轮核对');
        }
    } catch (e) {
        if (e.kind === 'stop' || e.kind === 'later') throw e;
        qlog('睡觉', '未完成：' + errText(e));
    }
}

async function completeAllTasks(data,stats) {
    await queryTasks(data,stats);
    await doMealSleep(data,stats);
    await doBehaviorTasks(data,stats);
    const priority = t => video(t) ? 2 : number(t.Type) === 600 ? 1 : 0;
    const queue = Array.from(stats.tasks.values()).filter(t => classify(t) === 'ready').sort((a,b) => priority(a)-priority(b));
    qlog('任务', '去重后 ' + stats.tasks.size + ' 项，可领取 ' + queue.length + ' 项');
    const touched = new Set(), unavailable = new Set();
    for (const initial of queue) {
        const key = taskKey(initial);
        const task = stats.tasks.get(key);
        if (!task || classify(task) !== 'ready' || stats.tried.has(key) || unavailable.has(task._src)) continue;
        const label = taskTitle(task);
        await pause('领奖：' + label);
        let latest;
        try { latest = (await scan(data,task._src,stats)).get(key); }
        catch (e) {
            unavailable.add(task._src);
            problemAt(stats,'领奖前复查 ' + task._src.label,e);
            continue;
        }
        if (!latest || classify(latest) !== 'ready') {
            qlog('跳过',label + '：当前已非可领状态');
            continue;
        }
        if (remaining() < 3200) throw problem('时间不足，剩余可领项下轮继续','later');
        stats.tried.add(key);
        touched.add(latest._src);
        let reply;
        try {
            reply = await appPost(data,'AwardTaskPrize',{
                module:'music.activeCenter.ActTaskNewSvr',method:'AwardTaskPrize',
                param:{actID:latest._actID,TaskID:latest.ID}
            });
        } catch (e) {
            if (e.kind === 'stop' || e.kind === 'later') throw e;
            stats.unknown.add(key);
            qlog('待核实', label + '：' + errText(e) + '，本轮不重试');
            continue;
        }
        let result;
        try { result = decode(reply,true); }
        catch (e) { problemAt(stats,'领奖 ' + label,e); continue; }
        const status = result.taskStatusInfo || {};
        const amount = number(result.awardValue);
        const advanced = number(status.State) === 3 || (number(status.TaskFinishTime) !== null && number(latest.TaskFinishTime) !== null && number(status.TaskFinishTime) > number(latest.TaskFinishTime));
        if (!(amount > 0 || result.bAwardPrize === true || advanced)) {
            stats.unknown.add(key);
            qlog('待核实',label + '：回执未确认发奖，本轮不重试');
            continue;
        }
        stats.paid.add(key);
        if (amount > 0) stats.coins += amount;
        if (amount === null) stats.noAmount++;
        Object.assign(latest,status);
        qlog('领奖',label + (amount > 0 ? '：回执 +' + amount + ' 金币' : '：已确认领取，未计金币'));
    }
    for (const src of touched) {
        if (remaining() < 4500) break;
        try {
            const group = await scan(data,src,stats);
            for (const [k,t] of group) {
                if (stats.unknown.has(k) && classify(t) === 'done') {
                    stats.unknown.delete(k); stats.reconciled++;
                    qlog('核对',taskTitle(t) + '：已是完成状态，无金额回执，不计入本轮金币');
                }
            }
        } catch (e) { problemAt(stats,'领奖后复查 ' + src.label,e); }
    }
}

async function coinBalance(data) {
    const result = decode(await appPost(data,'QueryWithdrawTierInfo',{
        module:'music.adsEarning.PointWithdrawSvr',method:'QueryWithdrawTierInfo',param:{placeholder:''}
    }), false);
    const balance = number(result.pointBalance);
    if (balance === null || balance < 0) throw problem('余额字段缺失');
    return balance;
}

function summarize(stats) {
    const counts = {ready:0,pending:0,inactive:0,done:0,video:0,timer:0,excluded:0,tier:0,sleep:0,entry:0};
    const tiers = new Map();
    for (const [k,t] of stats.tasks) {
        const kind = stats.paid.has(k) ? 'done' : classify(t);
        if (tier(t)) {
            const group = tiers.get(t._actID) || {progress:null,total:null};
            const progress = number(t.Progress), target = number(t.TargetNum);
            if (Number.isSafeInteger(progress) && progress >= 0 && (group.progress === null || progress > group.progress)) group.progress = progress;
            if (Number.isSafeInteger(target) && target > 0 && (group.total === null || target > group.total)) group.total = target;
            tiers.set(t._actID,group);
            if (kind !== 'ready') continue;
        }
        if (kind === 'ready' && stats.tried.has(k)) continue;
        counts[kind]++;
    }
    const parts = ['任务领奖 ' + stats.paid.size + ' 次，回执 +' + stats.coins + ' 金币'];
    if (stats.mealDone || stats.sleepDone || stats.upgradeDone) parts.push('吃饭打卡 ' + stats.mealDone + ' · 睡觉打卡 ' + stats.sleepDone + (stats.upgradeDone ? ' · 音响力升级 ' + stats.upgradeDone : ''));
    if (stats.behaviorDone || stats.behaviorFail) parts.push('行为任务完成 ' + stats.behaviorDone + ' 项' + (stats.behaviorFail ? '，未完成 ' + stats.behaviorFail + ' 项' : ''));
    if (stats.noAmount) parts.push('其中 ' + stats.noAmount + ' 次未提供金额');
    if (stats.balance !== null) parts.push('余额 ' + stats.balance);
    if (stats.tasks.size) {
        parts.push('待完成 ' + counts.pending + ' · 待计时 ' + counts.timer + ' · 其他视频 ' + counts.video);
        if (!tiers.size) parts.push('累计视频 进度未知');
        for (const g of tiers.values()) {
            if (g.progress === null) parts.push('累计视频 进度未知' + (g.total === null ? '' : '（共 ' + g.total + ' 档）'));
            else parts.push('累计视频 ' + g.progress + '/' + (g.total === null ? '未知' : g.total));
        }
        qlog('状态', '已完成/已领（不含累计视频）' + counts.done + ' · 未开放或状态未知 ' + counts.inactive + ' · 已排除 ' + counts.excluded);
    }
    if (counts.ready) parts.push('留待下轮复查 ' + counts.ready + ' 项');
    if (stats.reconciled) parts.push('另 ' + stats.reconciled + ' 项已完成，未计金额');
    if (stats.unknown.size) parts.push('发奖待核实 ' + stats.unknown.size + ' 项');
    if (stats.draws) parts.push('抽奖 ' + stats.draws + ' 次 ' + stats.gifts.slice(0,4).join('、'));
    parts.push(...stats.daily);
    if (stats.later) parts.push(stats.later);
    if (stats.issues.length) parts.push('异常 ' + stats.issues.length + ' 项：' + stats.issues.slice(0,3).join('；'));
    qlog('汇总',parts.join(' ｜ '));
    if (stats.first || stats.paid.size || stats.behaviorDone || stats.mealDone || stats.sleepDone || stats.upgradeDone || stats.draws || stats.daily.length || stats.issues.length || stats.unknown.size || stats.reconciled || stats.later) {
        $notify('QQ音乐 · ' + VERSION, parts[0], parts.slice(1).join('\n'));
    }
}

function today(value) {
    if (value === day) return true;
    const now = new Date();
    return now.getTimezoneOffset() === -480 && value === now.toDateString();
}

async function run() {
    const data = read(QK, null);
    if (!data || !data.uin || !data.authst) {
        $notify('QQ音乐 · ' + VERSION,'没有本机登录状态','更新并开启 QQ 音乐重写，重开 App 进入金币签到页一次');
        return;
    }
    started = Date.now(); day = businessDay();
    const since = started - Number($prefs.valueForKey(LOCK) || 0);
    if (since >= 0 && since < 240000) { qlog('跳过','上一轮还在运行'); return; }
    lease = String(started);
    if ($prefs.setValueForKey(lease,LOCK) === false) throw problem('无法保存运行锁');
    const stats = {first:!today(data.last_daily),daily:[],tasks:new Map(),tried:new Set(),paid:new Set(),unknown:new Set(),coins:0,noAmount:0,draws:0,gifts:[],issues:[],reconciled:0,balance:null,later:'',behaviorDone:0,behaviorFail:0,mealDone:0,sleepDone:0,upgradeDone:0};
    try {
        qlog('运行','v' + VERSION + ' · 行为任务+领取可领任务 · 间隔 2 秒');
        await pause('本轮启动');
        guard(data);
        if (stats.first && !today(data.last_refresh_day)) {
            try {
                const renew = await refreshKey(data);
                if (!renew.ok) stats.daily.push('续期未完成，使用当前登录状态查询');
                else storeDay(data,'last_refresh_day');
            } catch (e) { problemAt(stats,'续期',e); }
        }
        if (stats.first) {
            try {
                stats.daily.push(await dailySign(data));
                storeDay(data,'last_daily');
            } catch (e) { problemAt(stats,'签到',e); }
        }
        try { await completeAllTasks(data,stats); }
        catch (e) { problemAt(stats,'任务列表',e); }
        if (!today(data.lottery_daily)) {
            try { await lottery(data,stats); }
            catch (e) { problemAt(stats,'抽奖',e); }
        }
        if (remaining() > 1800) {
            try { stats.balance = await coinBalance(data); }
            catch (e) { problemAt(stats,'余额',e); }
        }
    } catch (e) {
        if (e.kind === 'later') stats.later = errText(e);
        else { stats.issues.push(errText(e)); qlog('停止',errText(e)); }
    } finally {
        try { summarize(stats); qlog('运行','任务结束'); }
        finally { if (String($prefs.valueForKey(LOCK)) === lease) $prefs.removeValueForKey(LOCK); }
    }
}

function hash33(text) {
    let hash = 5381;
    for (let i = 0; i < text.length; i++) hash = (hash + (hash << 5) + text.charCodeAt(i)) & 0x7fffffff;
    return hash;
}

function rotateLeft(value, bits) {
    return value << bits | value >>> (32 - bits);
}

function sha1Hex(text) {
    const input = unescape(encodeURIComponent(text));
    const words = [];
    for (let i = 0; i < input.length; i++) words[i >> 2] = (words[i >> 2] || 0) | input.charCodeAt(i) << (24 - i % 4 * 8);
    words[input.length >> 2] = (words[input.length >> 2] || 0) | 0x80 << (24 - input.length % 4 * 8);
    words[((input.length + 8 >> 6) + 1) * 16 - 1] = input.length * 8;
    let h0 = 0x67452301;
    let h1 = 0xefcdab89;
    let h2 = 0x98badcfe;
    let h3 = 0x10325476;
    let h4 = 0xc3d2e1f0;
    const w = new Array(80);
    for (let offset = 0; offset < words.length; offset += 16) {
        for (let i = 0; i < 80; i++) w[i] = i < 16 ? words[offset + i] || 0 : rotateLeft(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
        let a = h0, b = h1, c = h2, d = h3, e = h4;
        for (let i = 0; i < 80; i++) {
            let f, k;
            if (i < 20) {
                f = b & c | ~b & d;
                k = 0x5a827999;
            } else if (i < 40) {
                f = b ^ c ^ d;
                k = 0x6ed9eba1;
            } else if (i < 60) {
                f = b & c | b & d | c & d;
                k = 0x8f1bbcdc;
            } else {
                f = b ^ c ^ d;
                k = 0xca62c1d6;
            }
            const temp = (rotateLeft(a, 5) + f + e + k + w[i]) | 0;
            e = d;
            d = c;
            c = rotateLeft(b, 30);
            b = a;
            a = temp;
        }
        h0 = h0 + a | 0;
        h1 = h1 + b | 0;
        h2 = h2 + c | 0;
        h3 = h3 + d | 0;
        h4 = h4 + e | 0;
    }
    return [h0, h1, h2, h3, h4].map(x => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

function bytesToBase64(bytes) {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let output = "";
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
        const value = a << 16 | b << 8 | c;
        output += chars[value >>> 18 & 63] + chars[value >>> 12 & 63];
        output += i + 1 < bytes.length ? chars[value >>> 6 & 63] : "=";
        output += i + 2 < bytes.length ? chars[value & 63] : "=";
    }
    return output;
}

function zzcSign(payload) {
    const hash = sha1Hex(payload).toUpperCase();
    const one = [23, 14, 6, 36, 16, 7, 19].map(i => hash[i]).join("");
    const two = [16, 1, 32, 12, 19, 27, 8, 5].map(i => hash[i]).join("");
    const scramble = [89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179];
    const bytes = scramble.map((value, i) => value ^ parseInt(hash.slice(i * 2, i * 2 + 2), 16));
    return ("zzc" + one + bytesToBase64(bytes).replace(/[\\/+=]/g, "") + two).toLowerCase();
}

if (typeof $request !== 'undefined') {
    capture().catch(() => console.log('[QQMusic] 本机登录状态未更新')).finally(() => $done({}));
} else {
    run().catch(e => {
        qlog('异常',errText(e));
        $notify('QQ音乐 · ' + VERSION, '本轮中止', errText(e));
    }).finally(() => $done());
}
