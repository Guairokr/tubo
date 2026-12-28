/**
 * 途播频道表生成器（在 GitHub Actions 上运行，每 6 小时一次）
 * 改片单：编辑 config.json 的 kids；改源：编辑 sources
 * 屏蔽片名：blockTitles；被误挡的完整片名：allowTitles
 */
const fs = require('fs'), path = require('path');
const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
process.env.TUBO_KIDS = JSON.stringify(CFG.kids || []);
process.env.TV_BLOCK_TITLES = JSON.stringify(CFG.blockTitles || []);
process.env.TV_ALLOW_TITLES = JSON.stringify(CFG.allowTitles || []);
const { why } = require('./tv');
const DEF_KIDS = ['小马宝莉', '汪汪队', '超级飞侠', '小猪佩奇', '布鲁伊', '熊出没', '海底小纵队', '喜羊羊', '小羊肖恩', '托马斯和他的朋友们'];
const ALIAS = { '小马宝莉': ['我的小马驹'], '托马斯和他的朋友们': ['托马斯小火车'] };
const ANIME = /动漫|动画/;
const SOFT = /床|激情|欲|撩|吻|禁忌|出轨|偷|情人|暧昧|艳|色|性|夜店|夜场|勾引|诱/; // 孩子也在看，热门区片名再严一点
const norm = s => String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
const env = (k, d) => { try { return JSON.parse(process.env[k]) ?? d; } catch { return d; } };
const OUT = __dirname;
const FILE = path.join(OUT, 'tubo.m3u');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function episodes(v) {
  const groups = String(v.vod_play_url || '').split('$$$');
  const g = groups.find(x => x.includes('.m3u8'));
  if (!g) return [];
  return g.split('#').map(e => { const i = e.indexOf('$'); return i < 0 ? ['正片', e] : [e.slice(0, i).trim() || '正片', e.slice(i + 1).trim()]; })
    .filter(e => /^https?:\/\/\S+$/.test(e[1]));
}
const okKids = (v, type) => { const r = why('kids', v, type, true); return !r || (r.startsWith('分类:') && ANIME.test(type) && !why('kids', v, '动画片', true)); };


const cache = new Map();
async function getJson(url) {
  if (cache.has(url)) return cache.get(url);
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json,*/*' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = JSON.parse((await r.text()).replace(/^\uFEFF/, ''));
      cache.set(url, d); return d;
    } catch (e) { err = e; await new Promise(r => setTimeout(r, 1500)); }
  }
  throw err;
}
function make({ sources, getJson }) {
  let busy = false, last = { at: 0, lines: 0, msg: '还没有生成' };
  async function classIdx(src) {
    const d = await getJson(src.url + '?ac=list', 3600e3);
    return new Map((d.class || []).map(c => [String(c.type_id), String(c.type_name || '').trim()]));
  }
  async function search(src, wd, pages = 3) {
    const cm = await classIdx(src), out = [];
    for (let p = 1; p <= pages; p++) {
      const d = await getJson(src.url + '?ac=videolist&wd=' + encodeURIComponent(wd) + '&pg=' + p, 3600e3);
      for (const v of d.list || []) out.push([v, cm.get(String(v.type_id)) || v.type_name || '']);
      if (p >= (parseInt(d.pagecount, 10) || 1)) break;
    }
    return out;
  }
  const order = () => { const s = sources(); const pri = ['金鹰', '暴风', '速播', '非凡', '魔都', 'U酷', '360', '最大', '优质']; return pri.map(k => s.find(x => x.name.includes(k))).filter(Boolean); };

  async function kids() {
    const groups = [];
    for (const show of env('TUBO_KIDS', DEF_KIDS)) {
      const keys = [show, ...(ALIAS[show] || [])], seen = new Set(), items = [];
      for (const src of order()) {
        for (const k of keys) {
          let res; try { res = await search(src, k); } catch { continue; }
          for (const [v, type] of res) {
            const n = norm(v.vod_name);
            if (!keys.some(x => n.includes(norm(x))) || seen.has(n) || !okKids(v, type)) continue;
            const eps = episodes(v); if (!eps.length) continue;
            seen.add(n); items.push({ name: String(v.vod_name).trim(), eps });
          }
        }
      }
      items.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }));
      // 每部动画最多 CAP 集，从前往后取整季，避免列表太长
      const cap = CFG.maxEpisodesPerShow || 400; let n = 0;
      for (const it of items) { if (n >= cap) it.eps = []; else { it.eps = it.eps.slice(0, cap - n); n += it.eps.length; } }
      for (let i = items.length - 1; i >= 0; i--) if (!items[i].eps.length) items.splice(i, 1);
      if (items.length) groups.push({ group: show.replace('和他的朋友们',''), items });
    }
    return groups;
  }

  async function douban(type, tag, n) {
    const u = `https://movie.douban.com/j/search_subjects?type=${type}&tag=${encodeURIComponent(tag)}&sort=recommend&page_limit=${n}&page_start=0`;
    const r = await fetch(u, { headers: { 'User-Agent': UA, Referer: 'https://movie.douban.com/' }, signal: AbortSignal.timeout(12000) });
    return ((await r.json()).subjects || []).map(s => String(s.title || '').trim()).filter(Boolean);
  }
  async function find(title) {
    const t = norm(title);
    for (const src of order()) {
      let res; try { res = await search(src, title, 1); } catch { continue; }
      const hit = res.find(([v]) => norm(v.vod_name) === t) || res.find(([v]) => norm(v.vod_name).startsWith(t) && norm(v.vod_name).length - t.length <= 4);
      if (!hit) continue;
      const [v, type] = hit;
      if (why('family', v, type, true) || SOFT.test(v.vod_name)) return null;
      const eps = episodes(v); if (eps.length) return { name: String(v.vod_name).trim(), eps };
    }
    return null;
  }
  async function hot() {
    const groups = [], used = new Set();
    const lists = [['电视剧', 'tv', '国产剧', 25], ['电视剧', 'tv', '热门', 15], ['综艺', 'tv', '综艺', 15], ['电影', 'movie', '热门', 40]];
    const movies = [], dramas = [], shows = [], tw = [];
    for (const [label, type, tag, n] of lists) {
      let titles = []; try { titles = await douban(type, tag, n); } catch (e) { console.error('[tubo] 豆瓣 ' + tag + '：' + e.message); }
      for (const t of titles) {
        if (used.has(norm(t))) continue; used.add(norm(t));
        const it = await find(t); if (!it) continue;
        (label === '电影' ? movies : label === '综艺' ? shows : dramas).push(it);
      }
    }
    // 台剧：豆瓣没有单独榜单，取源里今年更新的台湾剧
    const yr = new Date().getFullYear();
    for (const src of order()) {
      let cm; try { cm = await classIdx(src); } catch { continue; }
      const id = [...cm].find(([, n]) => n === '台湾剧'); if (!id) continue;
      let n = 0;
      for (let p = 1; p <= 2 && n < 12; p++) {
        let d; try { d = await getJson(src.url + '?ac=videolist&t=' + id[0] + '&pg=' + p, 3600e3); } catch { break; }
        for (const v of d.list || []) {
          if (n >= 12 || parseInt(v.vod_year, 10) < yr - 1 || used.has(norm(v.vod_name)) || why('family', v, '台湾剧', true) || SOFT.test(v.vod_name)) continue;
          const eps = episodes(v); if (!eps.length) continue;
          used.add(norm(v.vod_name)); n++; tw.push({ name: String(v.vod_name).trim(), eps });
        }
      }
      if (n) break;
    }
    for (const [g, items, movie] of [['热门电视剧', dramas], ['热门综艺', shows], ['台剧', tw], ['热门电影', movies, true]]) if (items.length) groups.push({ group: g, items, movie });
    return groups;
  }

  // 直播源：合并成一份，按频道类型分组（不按来源）
  const LIVE_ORDER = ['央视', '卫视', '少儿频道', '体育', 'NBA', '足球', '电影电视剧', '新闻财经', '纪录片', '音乐戏曲', '春晚晚会', '港澳台', '地方台', '国际体育', '海外'];
  function liveGroup(name, grp) {
    const n = name, all = name + ' ' + grp;
    if (/卡通|动画|少儿|卡酷|炫动|优漫|嘉佳|哈哈|金鹰卡通|Cartoon|Nick|Disney|Boomerang|Baby|Kids/i.test(n)) return '少儿频道';
    if (/NBA|篮球/i.test(n)) return 'NBA';
    if (/beIN|Canal\+|Arena Sport|DAZN|LaLiga|La ?Liga|Movistar|Golazo|Sky Sport|Eleven|UEFA|Champions|Premier Sport|Polsat Sport|Sport Klub|Nova Sport|Setanta|Viaplay|足球|欧冠|西甲|英超|Football|Futbol|Fútbol/i.test(n)) return '足球';
    if (/CCTV-?5|体育|五星|纬来体育|博斯|爱尔达体育|ELTA/i.test(n)) return '体育';
    if (/^CCTV|CGTN|中央/i.test(n)) return '央视';
    if (/卫视/.test(n) && !/凤凰|星空|华娱|澳门|香港|台湾|东森|中天|寰宇/.test(n)) return '卫视';
    if (/TVB|翡翠|明珠|无线|J2|ViuTV|有线|凤凰|华视|民视|TVBS|中视|台视|公视|东森|中天|三立|八大|寰宇|纬来|年代|非凡|壹|澳门|澳视|星空|华娱|龙华|靖天|港台|香港|台湾/.test(all)) return '港澳台';
    if (/ESPN|TNT|NBC Sports|Fox Sports|Sportsnet|TSN|Sport|Golf|Tennis|F1|Racing|Fight|UFC|WWE/i.test(n)) return '国际体育';
    if (/春晚|晚会|跨年/.test(n)) return '春晚晚会';
    if (/[\u4e00-\u9fa5]/.test(n)) {
      if (/电影|影院|影视|剧场|院线|大片|武侠|喜剧|动作|经典剧|电视剧/.test(n)) return '电影电视剧';
      if (/新闻|财经|资讯|证券|股市/.test(n)) return '新闻财经';
      if (/纪录|纪实|探索|地理|发现/.test(n)) return '纪录片';
      if (/音乐|戏曲|戏剧|京剧|曲艺|MTV|KTV|歌/.test(n)) return '音乐戏曲';
      return '地方台';
    }
    return '海外';
  }
  async function lives() {
    const block = (CFG.blockChannels || []).map(x => x.toLowerCase());
    const buckets = new Map(LIVE_ORDER.map(k => [k, []])); const seen = new Set(), names = new Map();
    for (const l of CFG.lives || []) {
      let txt; try { const r = await fetch(l.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); txt = await r.text(); }
      catch (e) { console.error('[tubo] 直播 ' + l.name + '：' + e.message); continue; }
      let inf = null, n = 0;
      for (const raw of txt.split(/\r?\n/)) {
        const line = raw.trim();
        if (line.startsWith('#EXTINF')) { inf = line; continue; }
        if (!inf || !/^https?:\/\//.test(line)) { if (line && !line.startsWith('#')) inf = null; continue; }
        let name = inf.slice(inf.lastIndexOf(',') + 1).trim();
        const grp = (/group-title="([^"]*)"/.exec(inf) || [])[1] || '';
        const logo = (/tvg-logo="[^"]*"/.exec(inf) || [''])[0];
        inf = null;
        if (block.some(b => (name + ' ' + grp).toLowerCase().includes(b)) || seen.has(line)) continue;
        seen.add(line); n++;
        name = name.replace(/\s*\((?:\d{3,4}p|720p|1080p)\)|\s*\[[^\]]*\]|\s+HD$/gi, '').replace(/[\r\n",]/g, ' ').trim() || '未命名';
        const g = liveGroup(name, grp);
        const k = g + '|' + name, c = (names.get(k) || 0) + 1; names.set(k, c);
        buckets.get(g).push({ name: c > 1 ? name + ' 线路' + c : name, url: line, logo });
      }
      console.log('[tubo] 直播 ' + l.name + '：' + n + ' 个频道');
    }
    const out = [];
    for (const [g, list] of buckets) {
      list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }));
      for (const c of list) out.push(`#EXTINF:-1 ${c.logo} group-title="${g}",${c.name}`.replace('  ', ' '), c.url);
    }
    return out.length ? out.join('\n') + '\n' : '';
  }

  function render(groups) {
    const q = s => String(s).replace(/[",\r\n]/g, ' ').trim();
    const out = ['#EXTM3U'];
    for (const g of groups) for (const it of g.items) for (const [ep, url] of it.eps) {
      const title = g.movie || it.eps.length === 1 ? it.name : it.name + ' ' + ep;
      out.push(`#EXTINF:-1 group-title="${q(g.group)}",${q(title)}`, url);
    }
    return out.join('\n') + '\n';
  }

  async function upload(text) {
    const gh = env('TUBO_GITHUB', null);
    if (!gh || !gh.token || !/^[\w.-]+\/[\w.-]+$/.test(gh.repo || '')) return '';
    const p = (gh.path || 'tubo.m3u').replace(/^\/+/, '');
    const api = `https://api.github.com/repos/${gh.repo}/contents/${encodeURI(p)}`;
    const h = { Authorization: 'Bearer ' + gh.token, 'User-Agent': 'LibreTV-tubo', Accept: 'application/vnd.github+json' };
    let sha; const g = await fetch(api, { headers: h }); if (g.ok) sha = (await g.json()).sha;
    const r = await fetch(api, { method: 'PUT', headers: h, body: JSON.stringify({ message: 'update ' + new Date().toISOString(), content: Buffer.from(text).toString('base64'), sha }) });
    if (!r.ok) throw new Error('GitHub 上传失败 ' + r.status + ' ' + (await r.text()).slice(0, 120));
    return `https://raw.githubusercontent.com/${gh.repo}/main/${p}`;
  }

  async function build() {
    if (busy) return last; busy = true;
    try {
      const groups = [...await kids(), ...await hot()];
      const text = render(groups) + await lives();
      const lines = (text.match(/#EXTINF/g) || []).length;
      if (lines < +(process.env.TUBO_MIN||200)) throw new Error('只拿到 ' + lines + ' 条，可能源站连不上，保留旧文件');
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(FILE + '.tmp', text); fs.renameSync(FILE + '.tmp', FILE);
      const url = '';
      last = { at: Date.now(), lines, groups: groups.length, url, msg: 'ok' };
      if (0) fs.writeFileSync(path.join(OUT, '说明.txt'), '\uFEFF途播频道表，最近生成：' + new Date().toLocaleString('zh-CN') + '\r\n共 ' + lines + ' 集 / ' + groups.length + ' 组\r\n' + (url ? '途播里填：' + url + '\r\n' : '还没设置上传，手机在外面用不了。请在 config.json 里填 TUBO_GITHUB。\r\n'));
      console.log('[tubo] 已生成 ' + lines + ' 集' + (url ? '，已上传 ' + url : ''));
    } catch (e) { last = { ...last, msg: e.message }; console.error('[tubo] ' + e.message); }
    finally { busy = false; }
    return last;
  }

  return build;
}

make({ sources: () => CFG.sources, getJson })().then(r => {
  console.log(JSON.stringify(r));
  if (r.msg !== 'ok') process.exit(1);
});
