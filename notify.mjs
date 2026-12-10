// 雲端通知：GitHub Actions 每 15 分鐘跑一次，用跟網頁 index.html 完全相同的判斷程式。
// 主畫面狀態變成「準備」或「確定」、或準備沒成立回到空手時，發 Discord 通知。
// 需要的設定：GitHub Secrets 裡的 DISCORD_WEBHOOK（不要寫在程式裡）。
import fs from 'fs';

const PAGE = 'https://kellyliaofounder.github.io/btc-signal/';
const STATE = process.env.STATE_FILE || 'state.json';
const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const ENGINE = new Function(html.split('/*ENGINE-START*/')[1].split('/*ENGINE-END*/')[0] + '; return ENGINE;')();

const f0 = x => x == null ? '—' : Math.round(x).toLocaleString('en-US');
const word = d => d === 'short' ? '做空' : '做多';

// 跟網頁的 choose() 一樣：順勢、盈虧比夠；確定優先，其次準備，都沒有就空手
function choose(D) {
  const ok = [];
  D.strats.forEach(s => s.ideas.forEach(i => { if (!i.counter && (i.rr == null || i.rr >= 1.5)) ok.push({strat: s.name, ...i}); }));
  ok.sort((a, b) => (b.rr ?? 3) - (a.rr ?? 3));
  return ok.find(i => i.status === 'now') || ok.find(i => i.status === 'soon') || null;
}

const D = await ENGINE.run(fetch);
const p = choose(D);
const key = p ? `${p.status}|${p.strat}|${p.dir}` : 'flat';
let last = {key: 'flat'};
try { last = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) {}

let msg = null;
if (p && key !== last.key) {
  const head = p.status === 'now' ? `🔴 **確定：${word(p.dir)}，現在送出**` : `🟠 **準備：快要${word(p.dir)}，先把派網填好，還不要送出**`;
  const cond = p.why.find(w => w.startsWith('確定條件'));
  msg = [
    `@everyone ${head}`,
    `策略：${p.strat}`,
    `進場 ${f0(p.entry)}（${p.order}）｜止損 ${f0(p.sl)}｜止盈 ${p.tp == null ? '不設，讓它跑' : f0(p.tp)}`,
    `理由：${p.why[0]}`,
    cond ? cond : '',
    `現價 ${f0(D.px)}　數量、槓桿和派網欄位看網頁：${PAGE}`,
  ].filter(Boolean).join('\n');
} else if (!p && last.key !== 'flat' && last.key.startsWith('soon')) {
  msg = `⚪ **回到空手**：剛才「${last.key.split('|')[1]}」的準備訊號沒有成立，填好的單取消、不要送出。現價 ${f0(D.px)}`;
} else if (!p && last.key !== 'flat') {
  msg = null;  // 確定之後回到空手不用通知（已經在單上的照止損／出場規則走）
}

console.log(new Date().toISOString(), '現價', f0(D.px), '狀態', key, '上次', last.key, msg ? '→ 發通知' : '→ 不通知');
if (msg) {
  console.log(msg);
  const hook = process.env.DISCORD_WEBHOOK;
  if (!hook) console.log('（沒有設定 DISCORD_WEBHOOK，只印出不發送）');
  else {
    const r = await fetch(hook, {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({content: msg, allowed_mentions: {parse: ['everyone']}})});
    if (!r.ok) throw new Error('Discord 回傳 HTTP ' + r.status);
  }
}
fs.writeFileSync(STATE, JSON.stringify({key, at: Date.now()}));

// 手動測試：node notify.mjs --test 會直接發一則測試訊息
if (process.argv.includes('--test')) {
  if (!process.env.DISCORD_WEBHOOK) throw new Error('沒有設定 DISCORD_WEBHOOK，測試訊息沒送出');
  const r = await fetch(process.env.DISCORD_WEBHOOK, {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({content: `@everyone ✅ 測試通知：BTC 下單訊號已經接上 Discord。目前狀態：${key === 'flat' ? '空手' : key.split('|').slice(0, 2).join('／').replace('soon', '準備').replace('now', '確定')}，現價 ${f0(D.px)}`, allowed_mentions: {parse: ['everyone']}})});
  console.log('測試訊息：Discord 回傳 HTTP', r.status);
  if (!r.ok) throw new Error('測試訊息送不出去，檢查 webhook 網址');
}
