// 汽水音乐净化脚本（可莉 SodaMusic_remove_ads + Jard1n QishuiMusic 模块整理合并）
const url = $request.url;
let body = $response.body;
function isMall(item) {
  if (!item || typeof item !== 'object') return false;
  const s = JSON.stringify(item).slice(0, 500);
  return /商城|活动中心/.test(s) || /"(mall|shop|shop_order|activity_center|activity-center)"/i.test(s);
}
function stripMall(node) {
  if (Array.isArray(node)) {
    return node.filter(i => !['mall','shop','activity','activity_center','activity-center'].includes(i) && !isMall(i)).map(stripMall);
  }
  if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) node[k] = stripMall(node[k]);
  }
  return node;
}
try {
  let obj = JSON.parse(body);
  if (url.includes('/get_domains/')) {
    if (obj.data) {
      obj.data.opaque_data_enabled = 0;
      obj.data.ttnet_http_dns_enabled = 0;
      obj.data.ttnet_quic_enabled = 0;
      obj.data.ttnet_tt_http_dns = 0;
      if (Array.isArray(obj.data.ttnet_dispatch_actions)) {
        obj.data.ttnet_dispatch_actions = obj.data.ttnet_dispatch_actions.filter(
          a => a.action !== 'dispatch' && a.action !== 'tc');
      }
    }
  } else if (url.includes('/service/settings/')) {
    obj = stripMall(obj);
    const s = JSON.stringify(obj)
      .replace(/"enable_video_live_tab"\s*:\s*1/g, '"enable_video_live_tab":0')
      .replace(/"video_tab_enable"\s*:\s*true/g, '"video_tab_enable":false')
      .replace(/"disable_preview_popup"\s*:\s*false/g, '"disable_preview_popup":true');
    obj = JSON.parse(s);
  } else if (url.includes('/luna/user/settings')) {
    if (obj.luna_user_settings) obj.luna_user_settings.popup_auto_start_ad = '0';
  } else if (url.includes('/luna/ads/config')) {
    delete obj.splash_config;
    if (Array.isArray(obj.ad_unit_configs)) {
      obj.ad_unit_configs = obj.ad_unit_configs.filter(
        c => !(c.ad_supported_scene && c.ad_supported_scene.ad_type === 1));
    }
  } else if (url.includes('/luna/me?')) {
    delete obj.reward_ad_banner;
    if (obj.me_tab_sidebar && Array.isArray(obj.me_tab_sidebar.sections)) {
      for (const sec of obj.me_tab_sidebar.sections) {
        if (Array.isArray(sec.items)) {
          sec.items = sec.items.filter(i => !['mini_game', 'mini_program', 'shop_order'].includes(i.item_type));
        }
      }
    }
    obj = stripMall(obj);
  } else if (url.includes('/luna/feed/song-tab')) {
    if (Array.isArray(obj.items)) obj.items = obj.items.filter(i => i.type !== 'video_track_mix');
    obj = stripMall(obj);
  } else if (url.includes('/luna/card')) {
    delete obj.preview_guide;
    if (Array.isArray(obj.card_items)) obj.card_items = obj.card_items.filter(i => !('priority_display' in i));
    obj = stripMall(obj);
  } else if (url.includes('/luna/more-panel')) {
    if (Array.isArray(obj.blocks)) obj.blocks = obj.blocks.filter(b => b.type !== 'related_video');
    obj = stripMall(obj);
  } else {
    obj = stripMall(obj);
  }
  body = JSON.stringify(obj);
} catch (e) {}
$done({ body });
