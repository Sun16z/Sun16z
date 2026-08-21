#!/usr/bin/env node
/**
 * 一鍵總覽：三項門檻 + Realized PnL + 剩餘時間 + 待辦。
 *
 * 用法：
 *   node tools/status.mjs
 *   node tools/status.mjs --refresh-list   嘗試更新當週合格清單
 *   node tools/status.mjs --template       印出 eligible.json 範本供手動填寫
 */

import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig, dataPath, readData, ROOT } from './lib/config.mjs';
import { loadEligible } from './lib/eligible.mjs';

const cfg = loadConfig();
const args = process.argv.slice(2);

const TEMPLATE = {
  effectiveWeek: '2026-08-24 ~ 2026-08-30',
  fetchedAt: new Date().toISOString(),
  source: cfg.endpoints.eligibleListPage,
  tokens: [
    { ticker: 'NVDA', symbol: 'NVDAB', address: '0x…' },
    { ticker: 'AAPL', symbol: 'AAPLB', address: '0x…' },
  ],
};

if (args.includes('--template')) {
  console.log('把下面的內容填好後存成 data/eligible.json：');
  console.log(JSON.stringify(TEMPLATE, null, 2));
  process.exit(0);
}

if (args.includes('--refresh-list')) {
  await refreshList();
}

render();

async function refreshList() {
  const url = cfg.endpoints.eligibleListPage;
  console.log(`抓取當週合格清單：${url}`);
  let html;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'bstock-toolkit/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    html = await res.text();
  } catch (e) {
    // campaign.md 明文要求：抓不到就據實說，不可拿舊清單充數，
    // 也不可以把「清單不可用」當成「這個 token 通過白名單」。
    console.error(`\n❌ 合格清單暫時取不到：${e.message}`);
    console.error('   不會沿用舊清單，也不會預設放行 —— 這是官方規則的要求。');
    console.error('   請直接開上面的網址人工核對，或用 --template 產生範本手動填入 data/eligible.json。\n');
    return;
  }

  mkdirSync(dataPath('.'), { recursive: true });
  writeFileSync(dataPath('eligible-raw.html'), html, 'utf8');

  // 盡力而為的抽取：官方文件頁的 HTML 結構未經本工具驗證（開發環境無法連線），
  // 抽不到就老實說抽不到，交由人工填寫，不硬猜。
  const tokens = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  for (const m of html.matchAll(rowRe)) {
    const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
      .map((c) => c[1].replace(/<[^>]*>/g, '').trim());
    if (cells.length < 2) continue;
    const address = cells.find((c) => /^0x[0-9a-fA-F]{40}$/.test(c));
    const symbol = cells.find((c) => /^[A-Z0-9.]{1,12}B$/.test(c));
    if (address && symbol) {
      tokens.push({ ticker: symbol.replace(/B$/, ''), symbol, address: address.toLowerCase() });
    }
  }

  const weekMatch = html.match(/(20\d\d[-/]\d\d[-/]\d\d)\s*[~–-]\s*(20\d\d[-/]\d\d[-/]\d\d)/);

  if (tokens.length === 0) {
    console.error('\n⚠️  頁面抓到了，但沒能從中解析出合格 token 表格。');
    console.error(`   原始 HTML 已存於 ${dataPath('eligible-raw.html')}，請人工核對後填入 data/eligible.json。`);
    console.error('   （用 node tools/status.mjs --template 產生範本）\n');
    return;
  }

  const out = {
    effectiveWeek: weekMatch ? `${weekMatch[1]} ~ ${weekMatch[2]}` : null,
    fetchedAt: new Date().toISOString(),
    source: url,
    tokens,
  };
  writeFileSync(dataPath('eligible.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(`✅ 已更新 ${tokens.length} 個合格 token（生效週次：${out.effectiveWeek ?? '未標示，請人工確認'}）\n`);
}

function pnlSummary() {
  try {
    const raw = execFileSync(process.execPath, [resolve(ROOT, 'tools/pnl.mjs'), '--json'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function render() {
  const calls = readData('calls.json', { calls: [] });
  const jobs = readData('jobs.json', { jobs: [] });
  const list = loadEligible();
  const pnl = pnlSummary();

  const end = Date.parse(cfg.period.end);
  const left = end - Date.now();
  const days = Math.floor(left / 86400000);
  const hours = Math.floor((left % 86400000) / 3600000);

  const cmc = calls.calls.filter((c) => c.service === 'cmc' && c.counted).length;
  const as = calls.calls.filter((c) => c.service === 'agent-studio' && c.counted).length;
  const needC = cfg.thresholds.cmcCalls;
  const needA = cfg.thresholds.agentStudioCalls;

  const rule = cfg.thresholds.realizedPnlRule;
  let pnlOk = null, pnlStr = '尚無資料';
  if (pnl) {
    const v = Number(pnl.campaignRealizedPnlUsd);
    pnlOk = rule === '>0' ? v > 0 : v >= 0;
    pnlStr = `${v.toFixed(2)} USD`;
  }

  const mark = (ok) => (ok === null ? '❔' : ok ? '✅' : '❌');
  const line = (c = '─') => console.log(c.repeat(64));

  console.log();
  line('═');
  console.log('  bStock AI PnL 大賽 — 參賽狀態');
  line('═');
  console.log(`  距離活動結束：${left > 0 ? `${days} 天 ${hours} 小時` : '已結束'}`);
  console.log(`  （台北時間 ${new Date(end).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })}）`);
  console.log();
  console.log('  三項門檻（缺一不可，全部達標才進榜）');
  line();
  console.log(`  ${mark(cmc >= needC)}  ① CMC x402 有效呼叫          ${cmc}/${needC}`);
  console.log(`  ${mark(as >= needA)}  ② Agent Studio x402 呼叫     ${as}/${needA}`);
  console.log(`  ${mark(pnlOk)}  ③ Realized PnL ${rule.padEnd(13)} ${pnlStr}`);
  console.log();

  const todo = [];
  if (!cfg.registeredAt) todo.push('把報名時間填進 config/campaign.local.json 的 registeredAt（沒有它就判斷不了哪些交易計分）');
  if (cmc < needC) todo.push(`還差 ${needC - cmc} 次 CMC 有效呼叫`);
  if (as < needA) todo.push(`還差 ${needA - as} 次 Agent Studio 呼叫`);
  if (!list.available) todo.push('更新當週合格清單：node tools/status.mjs --refresh-list');
  const pending = jobs.jobs.filter((j) => !['done', 'failed'].includes(j.status));
  if (pending.length) todo.push(`有 ${pending.length} 個研報還沒取回：node tools/jobs.mjs poll`);
  if (pnl && Number(pnl.campaignRealizedPnlUsd) === 0 && pnl.positions?.some((p) => Number(p.openQty) > 0)) {
    todo.push('有未平倉部位。未賣出的部分不計入 Realized PnL —— 活動結束前沒賣掉就沒有分數');
  }
  if (pnl?.excluded?.length) todo.push(`有 ${pnl.excluded.length} 筆交易不計分，執行 node tools/pnl.mjs 看原因`);

  if (todo.length) {
    console.log('  待辦');
    line();
    todo.forEach((t, i) => console.log(`  ${i + 1}. ${t}`));
    console.log();
  }

  if (list.available) {
    console.log(`  合格清單生效週次：${list.effectiveWeek ?? '未標示'}（每週更新，跨週要重抓）`);
  } else {
    console.log('  ⚠️  尚未取得合格清單，所有 bStock 都無法確認是否計分');
  }
  console.log();
  line('═');
  console.log('  一切口徑以官方活動頁為準。本工具只做記帳與提醒，不構成投資建議。');
  line('═');
  console.log();
}
