#!/usr/bin/env node
/**
 * x402 呼叫帳本與門檻追蹤。
 *
 * 兩個門檻各需 ≥3 次有效呼叫。最容易踩的坑是「付了錢卻不算數」：
 * CMC 只認 4 個指定 tool，其餘付費 tool 就算扣款成功也不計入門檻；
 * 免費的 tools/list、find_skill、search_* 更不用說。
 *
 * 用法：
 *   node tools/calls.mjs log --service cmc --tool get_global_metrics_latest \
 *        --amount 0.01 --token U [--payment-id <id>] [--tx <hash>]
 *   node tools/calls.mjs log --service agent-studio --symbols AAPL,NVDA --amount 0.1 --token U
 *   node tools/calls.mjs status
 *   node tools/calls.mjs list
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { loadConfig, dataPath, readData } from './lib/config.mjs';
import * as D from './lib/decimal.mjs';

const FILE = 'calls.json';
const load = () => readData(FILE, { calls: [] });

function save(db) {
  mkdirSync(dataPath('.'), { recursive: true });
  writeFileSync(dataPath(FILE), JSON.stringify(db, null, 2) + '\n', 'utf8');
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2), n = argv[i + 1];
      if (n === undefined || n.startsWith('--')) out[k] = true;
      else { out[k] = n; i++; }
    } else out._.push(a);
  }
  return out;
}

function cmdLog(args, db, cfg) {
  const service = args.service;
  if (service !== 'cmc' && service !== 'agent-studio') {
    console.error('--service 必須是 cmc 或 agent-studio');
    process.exit(1);
  }
  const tool = typeof args.tool === 'string' ? args.tool : null;

  // 這是整個工具最重要的一行：判定這次付費到底算不算數
  let counted = true;
  let note = null;
  if (service === 'cmc') {
    if (!tool) {
      console.error('CMC 呼叫必須用 --tool 指明呼叫了哪個 tool，否則無法判定是否計入門檻。');
      console.error(`有效的只有：${cfg.cmcValidTools.join('、')}`);
      process.exit(1);
    }
    if (!cfg.cmcValidTools.includes(tool)) {
      counted = false;
      note = `${tool} 不在 CMC 的 4 個有效 tool 內，就算付款成功也不計入門檻`;
    }
  }

  const entry = {
    ts: new Date().toISOString(),
    service,
    tool,
    symbols: typeof args.symbols === 'string' ? args.symbols.split(',').map((s) => s.trim()) : [],
    paymentId: typeof args['payment-id'] === 'string' ? args['payment-id'] : null,
    txHash: typeof args.tx === 'string' ? args.tx : null,
    amount: typeof args.amount === 'string' ? args.amount : null,
    token: typeof args.token === 'string' ? args.token : null,
    counted,
    note,
  };
  db.calls.push(entry);
  save(db);

  if (counted) {
    console.log(`✅ 已記錄：${service}${tool ? ' / ' + tool : ''}（計入門檻）`);
  } else {
    console.log(`⚠️  已記錄，但${note}。`);
    console.log(`    有效 tool：${cfg.cmcValidTools.join('、')}`);
  }
  report(db, cfg);
}

/** 當日已花費（UTC 日界，對齊 x402 每日限額口徑）。 */
function spentToday(db) {
  const today = new Date().toISOString().slice(0, 10);
  return db.calls
    .filter((c) => c.ts.slice(0, 10) === today && c.amount)
    .reduce((a, c) => D.add(a, D.fromDecimalString(c.amount)), D.ZERO);
}

/** 滾動一小時內的呼叫數（Agent Studio 每錢包每滾動小時 30 次上限）。 */
function callsLastHour(db, service) {
  const cutoff = Date.now() - 3600_000;
  return db.calls.filter((c) => c.service === service && Date.parse(c.ts) >= cutoff).length;
}

function report(db, cfg) {
  const cmc = db.calls.filter((c) => c.service === 'cmc' && c.counted).length;
  const as = db.calls.filter((c) => c.service === 'agent-studio' && c.counted).length;
  const wasted = db.calls.filter((c) => !c.counted).length;
  const needC = cfg.thresholds.cmcCalls;
  const needA = cfg.thresholds.agentStudioCalls;
  const bar = (n, need) => `${n}/${need} ${n >= need ? '✅' : '❌'}`;

  console.log();
  console.log(`  CMC 有效呼叫            ${bar(cmc, needC)}`);
  console.log(`  Agent Studio 有效呼叫   ${bar(as, needA)}`);
  if (wasted) console.log(`  ⚠️  有 ${wasted} 次付費呼叫不計入門檻`);

  const spent = spentToday(db);
  const limit = D.fromNumber(cfg.limits.x402DailyUsd);
  if (D.cmp(spent, D.ZERO) > 0) {
    console.log(`  今日 x402 花費          ${D.fmtUsd(spent)} / ${D.fmtUsd(limit)} USD`);
  }
  const hourly = callsLastHour(db, 'agent-studio');
  if (hourly > 0) {
    console.log(`  Agent Studio 近一小時   ${hourly} / ${cfg.limits.agentStudioCallsPerRollingHour} 次`);
  }
  console.log();
  return { cmc, as, wasted, needC, needA };
}

function cmdList(db) {
  if (!db.calls.length) { console.log('尚無呼叫紀錄。'); return; }
  console.log();
  console.log('  時間                 服務           tool / 標的                     計入');
  console.log('  ' + '─'.repeat(80));
  for (const c of db.calls) {
    console.log(
      '  ' + c.ts.slice(0, 19).padEnd(21) +
      c.service.padEnd(15) +
      String(c.tool ?? c.symbols.join(',') ?? '-').slice(0, 30).padEnd(32) +
      (c.counted ? '✅' : '❌')
    );
    if (c.note) console.log(`      ↳ ${c.note}`);
  }
  console.log();
}

const args = parseArgs(process.argv);
const cfg = loadConfig();
const db = load();
switch (args._[0]) {
  case 'log': cmdLog(args, db, cfg); break;
  case 'list': cmdList(db); break;
  case 'status': report(db, cfg); break;
  default:
    console.log(`用法：
  node tools/calls.mjs log --service cmc --tool <tool 名稱> [--amount 0.01] [--token U] [--payment-id <id>] [--tx <hash>]
  node tools/calls.mjs log --service agent-studio [--symbols AAPL,NVDA] [--amount 0.1] [--token U]
  node tools/calls.mjs status
  node tools/calls.mjs list

CMC 有效 tool（只有這 4 個算數）：
  ${cfg.cmcValidTools.join('\n  ')}`);
}
