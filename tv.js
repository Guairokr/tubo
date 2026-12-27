/**
 * 给电视（TVBox / 影视仓 / OK影视 等）用的过滤地址，只允许局域网访问：
 *   /tv/kids    儿童版：动画、动画电影、国产动漫、大陆综艺、纪录片、体育
 *   /tv/family  家庭版：儿童版 + 电影、电视剧、各地综艺和动漫
 * 只放行白名单分类，再按片名、标签、简介逐部过滤；认不出的分类一律不放行。
 * config.json 可选项（改完重启）：
 *   TV_BLOCK_TITLES  追加屏蔽的片名关键词，如 ["某某片"]
 *   TV_ALLOW_TITLES  被误挡时放行的完整片名，如 ["水浒传"]
 */
const w = s => s.split(/\s+/).filter(Boolean);
const KIDS = w('国产动漫 中国动漫 大陆综艺 动画片 动画电影 动漫电影 纪录片 记录片 足球 篮球 网球 斯诺克 台球 NBA');
const FAMILY = KIDS.concat(w('家庭片 家庭篇 动漫 日韩动漫 日本动漫 欧美动漫 港台动漫 海外动漫 国产剧 内地剧 大陆剧 香港剧 港台剧 港澳剧 台湾剧 韩国剧 韩剧 日本剧 日剧 日韩剧 泰国剧 泰剧 马泰剧 海外剧 欧美剧 美剧 综艺 综艺片 港台综艺 日韩综艺 欧美综艺 动作片 喜剧片 科幻片 剧情片 战争片 古装片 历史片 灾难片 奇幻片 悬疑片 西部片'));
const CLASSES = { kids: new Set(KIDS), family: new Set(FAMILY) };
// 儿童版里，国外动漫分类不展示，但搜索这些片名时放行
const KID_ANIME = /哆啦A梦|机器猫|名侦探柯南|樱桃小丸子|宝可梦|神奇宝贝|数码宝贝|龙猫|小猪佩奇|汪汪队|海绵宝宝|猫和老鼠|托马斯|超级飞侠|米奇|小马宝莉|巴塔木|天线宝宝|朵拉|蓝精灵|布鲁伊|花园宝宝|小黄人|奥特曼|魔卡少女樱|灌篮高手|火影忍者|航海王|海贼王|龙珠/;
const ANIME_CLASS = /^(动漫|日韩动漫|日本动漫|欧美动漫|港台动漫|海外动漫)$/;

const NAME = /伦理|倫理|情色|色情|三级片|三級|无码|無碼|人妻|巨乳|爆乳|美乳|(?<!线)性爱|性愛|偷情|少妇|诱惑|誘惑|淫|性感|裸(?!熊|眼)|限制级|限制級|禁片|18\+|18禁|(?<!变|长大|会|我|让)成人|情欲|情慾|色欲|色慾|艳情|艷|欲女|欲望|慾|春药|春宫|金瓶梅|肉蒲团|调教|床戏|私密|出轨|外遇|换妻|一夜情|触手(?!可及)|魅魔|无修正|妓|娼|写真|擦边|里番|援交|处女|红杏|姨太|小妈|情妇|\bsex|erotic|\bporn|\bnude/i;
const TITLES = w('来自深渊 香肠派对 南方公园 瑞克和莫蒂 恶搞之家 马男波杰克 美国老爸 地狱客栈 大嘴巴 机器鸡 开心汉堡 哈莉·奎 无敌少侠 黑袍纠察队 爱，死亡 爱死机 探险活宝：遥远 黄色之星 风筝AKite 一千零一夜1969 不忠2013 德黑兰禁忌 首尔站 心理游戏 色咪咪 天上天下 但丁的地狱之旅 鸣鸟不飞 风与木之诗 未麻的部屋 灰色的迷宫 呼吸过度 课长之恋 纯情罗曼史 授课到天亮 丽兰 麗蘭 悲伤的贝拉多娜 猫妖的诱惑 神的欲望游戏 超有病之勇者 维将 我才不会爱上契约女友 权力的游戏 斯巴达克斯 无耻之徒 亢奋 五十度 本能 色戒 色，戒 洛丽塔 女性瘾者 感官世界 索多玛 大开眼戒 华尔街之狼 蛮横六姐妹 诱惑我小妈 红灯区').map(norm);
const TAG = /伦理|倫理|情色|色情|三级|限制级|18禁|R18|福利|擦边|里番|情欲/;
// 简介：家庭版只挡明确的色情描述；儿童版再加性暴力、嫖娼等
const DESC_F = /情色片|色情片|情色|(?<!线)性爱|做爱|(?<![男女异同])性交(?!往|流|通|警|易)|性虐|性奴|淫乱|淫荡|轮奸|一夜情|18禁|限制级|成人动画|成人向|R18/;
const DESC_K = new RegExp(DESC_F.source + '|强奸|强暴|淫|妓女|嫖|卖淫|裸体|血腥|分尸|虐杀|吸毒');
const TAG_K = /恐怖|惊悚|血腥|犯罪/;

function norm(s) { return String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ''); }
function envList(k) { try { const l = JSON.parse(process.env[k]); return Array.isArray(l) ? l.map(norm).filter(Boolean) : []; } catch { return []; } }

/** 返回屏蔽原因；空字符串表示放行 */
function why(mode, v, type, search) {
  const n = norm(v.vod_name);
  const ok = CLASSES[mode].has(type) || (mode === 'kids' && search && ANIME_CLASS.test(type) && KID_ANIME.test(v.vod_name));
  if (!ok) return '分类:' + type;
  if (envList('TV_ALLOW_TITLES').includes(n)) return '';
  const t = TITLES.concat(envList('TV_BLOCK_TITLES')).find(x => n.includes(x));
  if (t) return '片名单:' + t;
  let m = NAME.exec(v.vod_name || ''); if (m) return '片名:' + m[0];
  const tag = [v.vod_class, v.vod_tag, v.vod_remarks].join(' ');
  m = TAG.exec(tag) || (mode === 'kids' && TAG_K.exec(tag)); if (m) return '标签:' + m[0];
  const d = String(v.vod_content || '') + ' ' + String(v.vod_blurb || '');
  m = (mode === 'kids' ? DESC_K : DESC_F).exec(d); if (m) return '简介:' + m[0];
  return '';
}

const isLan = a => { a = String(a || '').replace(/^::ffff:/, ''); return a === '::1' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|f[cd]|fe80)/i.test(a); };

function make({ sources, getJson, json }) {
  async function classMap(src) {
    const d = await getJson(src.url + '?ac=list', 10 * 60000);
    const all = (Array.isArray(d.class) ? d.class : []).map(c => ({ type_id: c.type_id, type_name: String(c.type_name || '').trim() }));
    return { all, byId: new Map(all.map(c => [String(c.type_id), c.type_name])), sig: d.total + '|' + all.map(c => c.type_id + c.type_name).join() };
  }

  async function config(mode, host) {
    const seen = new Set(), sites = [];
    const res = await Promise.all(sources().map(s => classMap(s).catch(e => ({ e }))));
    sources().forEach((s, i) => {
      const r = res[i];
      if (r.e) { if (r.e.final) return; } // 4xx 视为已失效；超时可能是暂时的，保留
      else {
        if (seen.has(r.sig) || !r.all.some(c => CLASSES[mode].has(c.type_name))) return; // 去掉同后端的重复源
        seen.add(r.sig);
      }
      sites.push({ key: mode + '_' + i, name: s.name, type: 1, api: `http://${host}/tv/${mode}/${i}`, searchable: 1, quickSearch: 1, filterable: 0 });
    });
    const lives = (() => { try { return JSON.parse(process.env.DEFAULT_LIVE_SOURCES) || []; } catch { return []; } })()
      .filter(l => !/GNTV/.test(l.url)).map(l => ({ name: l.name, type: 0, url: l.url, epg: l.epg || '' }));
    return { spider: '', wallpaper: '', sites, lives, parses: [], flags: [] };
  }

  async function api(mode, i, q) {
    const src = sources()[i];
    if (!src) return { code: 0, msg: '没有这个源', class: [], list: [] };
    const cm = await classMap(src);
    const cls = cm.all.filter(c => CLASSES[mode].has(c.type_name));
    const t = q.get('t') || '', wd = (q.get('wd') || '').trim().slice(0, 100), ids = q.get('ids') || '';
    const pg = Math.max(1, Math.min(99999, parseInt(q.get('pg'), 10) || 1));
    const empty = { code: 1, msg: '', page: pg, pagecount: pg, limit: '20', total: 0, class: cls, list: [] };
    let u = src.url + '?ac=videolist';
    if (ids) { if (!/^[\w,-]{1,400}$/.test(ids)) return empty; u += '&ids=' + ids; }
    else if (wd) u += '&wd=' + encodeURIComponent(wd) + '&pg=' + pg;
    else if (t) { if (!cls.some(c => String(c.type_id) === t)) return empty; u += '&t=' + t + '&pg=' + pg; }
    else u += '&pg=' + pg;
    const d = await getJson(u, 5 * 60000);
    const list = (Array.isArray(d.list) ? d.list : []).filter(v => !why(mode, v, cm.byId.get(String(v.type_id)) || '', !!(wd || ids)));
    return { code: 1, msg: '', page: pg, pagecount: parseInt(d.pagecount, 10) || 1, limit: '20', total: parseInt(d.total, 10) || list.length, class: cls, list };
  }

  /** 返回 true 表示已处理 */
  return function (req, res, url) {
    const m = /^\/tv\/(kids|family)(?:\/(\d+))?\/?$/.exec(url.pathname);
    if (!m) return false;
    if (!isLan(req.socket.remoteAddress)) return json(res, 403, { error: '只允许局域网访问' }), true;
    const host = /^[\w.:[\]-]+$/.test(req.headers.host || '') ? req.headers.host : '127.0.0.1';
    const job = m[2] === undefined ? config(m[1], host) : api(m[1], Number(m[2]), url.searchParams);
    job.then(o => json(res, 200, o)).catch(e => { console.error('[tv] ' + e.message); json(res, 200, { code: 0, msg: e.message, class: [], list: [] }); });
    return true;
  };
}
module.exports = { make, why, isLan };
