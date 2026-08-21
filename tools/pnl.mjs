#!/usr/bin/env node
/**
 * FIFO Realized PnL 計算器。
 *
 * 用法：
 *   baw wallet tx-history --size 100 --json > data/tx-history.json
 *   node tools/pnl.mjs
 *
 * 選項：
 *   --input <path>          tx-history JSON（預設 data/tx-history.json）
 *   --price <tx>=<usd>      補上某筆 BNB 計價交易的美元金額，可重複
 *   --what-if <SYM>=<價格>  試算以該單價全數平倉後的已實現損益，可重複
 *   --json                  輸出機器可讀 JSON 而非表格
 *
 * 兩本帳分開算：
 *   ① 大賽計分帳 —— 只納入符合規則的交易（報名後、5 種付款幣、當週合格 bStock）
 *   ② 錢包實際帳 —— 所有 bStock 買賣都算，另外把 gas 單獨列出
 * 兩者會不一樣，而且差額就是你「白買」的部分。
 */

import { readFileSync } from 'node:fs';
import { parseSwaps } from './lib/parse.mjs';
import { loadConfig, dataPath } from './lib/config.mjs';
import { loadEligible, isEligible, classifySymbol } from './lib/eligible.mjs';
import * as D from './lib/decimal.mjs';
import * as F from './lib/fifo.mjs';

const EXCLUDE_LABEL = {
  BEFORE_REGISTRATION: '報名前的交易（不計分）',
  INELIGIBLE_PAY_TOKEN: '付款幣不在 BNB/USDT/USDC/U/USD1（不計分）',
  NOT_IN_WEEKLY_LIST: '不在當週合格清單（不計分）',
  ELIGIBILITY_UNKNOWN: '當週合格清單尚未取得，無法確認是否計分',
  NOT_BSTOCK_ONDO: '買到 Ondo（…on）而非 bStock（…B）',
  NOT_BSTOCK_XSTOCK: '買到 xStocks（…x）而非 bStock（…B）',
  UNPRICED_BNB: 'BNB 計價，tx-history 無當時幣價，需 --price 補價',
  UNPRICED_TOKEN: '對價幣種非穩定幣，無法換算美元金額（可用 --price 補上）',
  AMBIGUOUS: '單側含多種 token，無法判定為單純 swap',
  STOCK_FOR_STOCK: '用另一檔代幣化美股當付款幣，不是合格付款幣（不計分）',
};

function parseArgs(argv) {
  const out = { prices: new Map(), whatIf: new Map(), json: false, input: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--input') out.input = argv[++i];
    else if (a === '--price') {
      const [k, v] = String(argv[++i] ?? '').split('=');
      if (!k || v === undefined) throw new Error('--price 格式應為 <txHash>=<usd>');
      out.prices.set(k.toLowerCase(), D.fromDecimalString(v));
    } else if (a === '--what-if') {
      const [k, v] = String(argv[++i] ?? '').split('=');
      if (!k || v === undefined) throw new Error('--what-if 格式應為 <SYMBOL>=<價格>');
      out.whatIf.set(k.toUpperCase(), D.fromDecimalString(v));
    } else if (a === '-h' || a === '--help') {
      out.help = true;
    } else throw new Error(`未知選項：${a}`);
  }
  return out;
}

/** 把一側的 token 金額換算成美元定點數；換不了就回 null。 */
function toUsd(leg, cfg, prices, txHash) {
  if (cfg.stableTokens.includes(leg.symbol)) return leg.amount;
  const override = prices.get(String(txHash ?? '').toLowerCase());
  if (override !== undefined) return override;
  return null;
}

function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n/, ''));
    return;
  }

  const cfg = loadConfig();
  const list = loadEligible();
  const payTokens = cfg.eligiblePaymentTokens;
  const inputPath = args.input ?? dataPath('tx-history.json');

  let raw;
  try {
    raw = JSON.parse(readFileSync(inputPath, 'utf8'));
  } catch (e) {
    console.error(`讀不到交易紀錄：${inputPath}`);
    console.error(`  ${e.message}`);
    console.error('\n請先在本機執行：');
    console.error('  baw wallet tx-history --size 100 --json > data/tx-history.json');
    process.exit(1);
  }

  const swaps = parseSwaps(raw);
  const registeredAt = cfg.registeredAt ? Date.parse(cfg.registeredAt) : null;

  const campaign = new Map(); // symbol -> ledger（只納入合格交易）
  const wallet = new Map();   // symbol -> ledger（所有 bStock 交易）
  const excluded = [];
  const warnings = [];
  let gasTotal = D.ZERO;
  const ledgerFor = (map, sym) => {
    if (!map.has(sym)) map.set(sym, F.createLedger());
    return map.get(sym);
  };

  for (const s of swaps) {
    gasTotal = D.add(gasTotal, s.gas);

    const sendKind = classifySymbol(s.send.symbol, payTokens);
    const recvKind = classifySymbol(s.receive.symbol, payTokens);

    // 代幣化美股的三個體系都要認出來：買到 Ondo/xStocks 是「買錯了」，
    // 必須列進排除清單讓使用者看到，不能當成無關交易靜默跳過。
    const STOCKISH = ['BSTOCK', 'ONDO', 'XSTOCK'];
    const sendIsStock = STOCKISH.includes(sendKind);
    const recvIsStock = STOCKISH.includes(recvKind);

    // 用什麼幣付款不影響「這是一筆買進」的判定 —— 付款幣不合格是排除理由，
    // 不是忽略理由。用 CAKE 買 bStock 照樣要現形，否則使用者不會知道自己白買。
    const isBuy = recvIsStock;
    const isSell = sendIsStock && !recvIsStock;
    if (!isBuy && !isSell) continue; // 例如 BNB→USDT 的備糧換匯，與大賽無關

    const stock = isBuy ? s.receive : s.send;
    const money = isBuy ? s.send : s.receive;
    const reasons = [];

    if (s.ambiguous) reasons.push('AMBIGUOUS');
    if (isBuy && recvKind === 'ONDO') reasons.push('NOT_BSTOCK_ONDO');
    if (isBuy && recvKind === 'XSTOCK') reasons.push('NOT_BSTOCK_XSTOCK');
    if (registeredAt !== null && s.time && Date.parse(s.time) < registeredAt) {
      reasons.push('BEFORE_REGISTRATION');
    }
    if (!payTokens.includes(money.symbol)) reasons.push('INELIGIBLE_PAY_TOKEN');
    if (isBuy && sendIsStock) reasons.push('STOCK_FOR_STOCK');

    if (recvKind === 'BSTOCK' || sendKind === 'BSTOCK') {
      const elig = isEligible(list, stock.symbol, stock.address);
      if (elig === 'no') reasons.push('NOT_IN_WEEKLY_LIST');
      if (elig === 'unknown') reasons.push('ELIGIBILITY_UNKNOWN');
    }

    const usd = toUsd(money, cfg, args.prices, s.txHash);
    if (usd === null) {
      reasons.push(money.symbol === 'BNB' ? 'UNPRICED_BNB' : 'UNPRICED_TOKEN');
    }

    const record = {
      txHash: s.txHash, time: s.time, side: isBuy ? 'BUY' : 'SELL',
      symbol: stock.symbol, qty: stock.amount,
      moneySymbol: money.symbol, moneyQty: money.amount, usd, reasons,
    };

    // 錢包實際帳：只要是 bStock 且金額換算得出來就記，不管合不合格
    if ((recvKind === 'BSTOCK' || sendKind === 'BSTOCK') && usd !== null) {
      const wl = ledgerFor(wallet, stock.symbol);
      if (isBuy) F.buy(wl, stock.amount, usd, s);
      else F.sell(wl, stock.amount, usd, s);
    }

    // 大賽計分帳：任何一條理由不通過就不進帳
    if (reasons.length === 0) {
      const cl = ledgerFor(campaign, stock.symbol);
      if (isBuy) F.buy(cl, stock.amount, usd, s);
      else F.sell(cl, stock.amount, usd, s);
    } else {
      excluded.push(record);
    }
  }

  if (!cfg.registeredAt) {
    warnings.push('config 未填 registeredAt，無法套用「報名前不計分」的切點。請填入你在活動頁按下 Join 的時間。');
  }
  if (!list.available) {
    warnings.push('尚未取得當週合格清單（data/eligible.json），所有 bStock 都標為「無法確認」。執行 node tools/status.mjs --refresh-list 更新，或手動填入。');
  } else {
    warnings.push(`當週合格清單生效週次：${list.effectiveWeek ?? '未標示'}（抓取於 ${list.fetchedAt ?? '未知'}）。清單每週更新，跨週請重新確認。`);
  }
  for (const [sym, l] of campaign) {
    if (D.isPos(l.unmatchedSellQty)) {
      warnings.push(`${sym}：有 ${D.fmtQty(l.unmatchedSellQty)} 的賣出在計分帳中找不到對應買入批次。通常代表這些持倉是用不合格的方式買進的，賣出所得不會被計分。`);
    }
  }

  const sum = (map) => [...map.values()].reduce((a, l) => D.add(a, l.realized), D.ZERO);
  const campaignPnl = sum(campaign);
  const walletPnl = sum(wallet);

  if (args.json) {
    console.log(JSON.stringify({
      campaignRealizedPnlUsd: D.toString(campaignPnl, 8, { trim: true }),
      walletRealizedPnlUsd: D.toString(walletPnl, 8, { trim: true }),
      gasTotalBnb: D.toString(gasTotal, 18, { trim: true }),
      positions: [...campaign].map(([sym, l]) => ({
        symbol: sym,
        realizedUsd: D.toString(l.realized, 8, { trim: true }),
        openQty: D.toString(F.openQty(l), 8, { trim: true }),
        openCostUsd: D.toString(F.openCost(l), 8, { trim: true }),
      })),
      excluded: excluded.map((e) => ({
        txHash: e.txHash, time: e.time, side: e.side, symbol: e.symbol,
        qty: D.toString(e.qty, 8, { trim: true }),
        reasons: e.reasons,
      })),
      warnings,
    }, null, 2));
    return;
  }

  render({ cfg, campaign, wallet, campaignPnl, walletPnl, gasTotal, excluded, warnings, whatIf: args.whatIf });
}

function render(ctx) {
  const { cfg, campaign, campaignPnl, walletPnl, gasTotal, excluded, warnings, whatIf } = ctx;
  const line = (c = '─') => console.log(c.repeat(66));

  const end = Date.parse(cfg.period.end);
  const left = end - Date.now();
  const days = Math.floor(left / 86400000);
  const hours = Math.floor((left % 86400000) / 3600000);

  console.log();
  line('═');
  console.log('  bStock 大賽 Realized PnL');
  line('═');
  console.log(`  距離活動結束：${left > 0 ? `${days} 天 ${hours} 小時` : '已結束'}`);
  console.log();

  const rule = cfg.thresholds.realizedPnlRule;
  const pass = rule === '>0' ? D.isPos(campaignPnl) : !D.isNeg(campaignPnl);
  console.log(`  大賽計分 Realized PnL    ${D.fmtUsd(campaignPnl).padStart(14)} USD   ${pass ? '✅' : '❌'} 門檻 ${rule}`);
  console.log(`  錢包實際 Realized PnL    ${D.fmtUsd(walletPnl).padStart(14)} USD   （含不計分的交易）`);
  console.log(`  已付 gas                 ${D.fmtQty(gasTotal).padStart(14)} BNB   （不計入 PnL，但實際有花）`);
  console.log();

  if (campaign.size) {
    line();
    console.log('  各標的（計分帳）');
    line();
    console.log('  標的        已實現 USD      未平倉數量        未平倉成本 USD');
    for (const [sym, l] of campaign) {
      console.log(
        '  ' + sym.padEnd(10) +
        D.fmtUsd(l.realized).padStart(13) +
        D.fmtQty(F.openQty(l)).padStart(16) +
        D.fmtUsd(F.openCost(l)).padStart(20)
      );
    }
    console.log();
    const openTotal = [...campaign.values()].reduce((a, l) => D.add(a, F.openQty(l)), D.ZERO);
    if (D.isPos(openTotal)) {
      console.log('  ⚠️  未平倉的部分不計入 Realized PnL。活動結束時沒賣掉就是沒有分數。');
      console.log();
    }
  }

  if (whatIf.size) {
    line();
    console.log('  平倉試算');
    line();
    let projected = campaignPnl;
    for (const [sym, price] of whatIf) {
      const l = campaign.get(sym);
      if (!l) { console.log(`  ${sym}：計分帳中沒有此標的的部位`); continue; }
      const r = F.whatIfLiquidate(l, price);
      projected = D.add(projected, r.pnl);
      console.log(`  ${sym} 以 ${D.fmtUsd(price)} 全數賣出 ${D.fmtQty(r.qty)} 股 → 追加實現 ${D.fmtUsd(r.pnl)} USD`);
    }
    console.log(`  試算後大賽計分 Realized PnL：${D.fmtUsd(projected)} USD`);
    console.log();
  }

  if (excluded.length) {
    line();
    console.log(`  不計分的交易（${excluded.length} 筆）`);
    line();
    for (const e of excluded) {
      console.log(`  ${(e.time ?? '').slice(0, 10)}  ${e.side}  ${D.fmtQty(e.qty)} ${e.symbol}  (${e.txHash ?? '?'})`);
      for (const r of e.reasons) console.log(`      ↳ ${EXCLUDE_LABEL[r] ?? r}`);
    }
    console.log();
  }

  if (warnings.length) {
    line();
    console.log('  提醒');
    line();
    for (const w of warnings) console.log(`  • ${w}`);
    console.log();
  }

  line('═');
  console.log('  PnL 口徑與合格性以官方活動頁為準。本工具只做算術，不構成投資建議。');
  line('═');
  console.log();
}

main();
