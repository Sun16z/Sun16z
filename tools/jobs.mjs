#!/usr/bin/env node
/**
 * Agent Studio 研報 job 保管庫。
 *
 * 為什麼需要這個檔：`jobId` + `jobToken` 是取回研報的**唯一**憑證，官方沒有
 * 「列出我所有 job」的介面。憑證一旦遺失就永久取不回、無法申訴，而每次呼叫
 * 都已經付過錢（約 0.1 U），等於白付。所以提交後第一件事就是把憑證寫進檔案，
 * 而不是留在對話或 shell 變數裡。
 *
 * 用法：
 *   node tools/jobs.mjs add --job-id <id> --job-token <token> --symbols AAPL,NVDA [--tx <hash>]
 *   node tools/jobs.mjs list
 *   node tools/jobs.mjs poll [--job-id <id>]
 *   node tools/jobs.mjs show --job-id <id> [--show-token]
 *   node tools/jobs.mjs resume --job-id <id>
 *
 * 絕不做的事：
 *   - 絕不因為「跑太久」就重新提交 —— 重送 = 再付一次錢。
 *   - 收到 429 不立刻重試，照 Retry-After 等。
 *   - 收到 503 settlement_pending 重放同一份 proof，不重新簽名。
 */

import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig, dataPath, readData, ROOT } from './lib/config.mjs';

const JOBS_FILE = 'jobs.json';

function loadJobs() {
  return readData(JOBS_FILE, { jobs: [] });
}

function saveJobs(db) {
  mkdirSync(dataPath('.'), { recursive: true });
  writeFileSync(dataPath(JOBS_FILE), JSON.stringify(db, null, 2) + '\n', 'utf8');
}

/** 遮蔽憑證。研報 token 不該隨手貼進聊天或截圖。 */
const mask = (t) => {
  const s = String(t ?? '');
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
};

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function cmdAdd(args, db) {
  const jobId = args['job-id'];
  const jobToken = args['job-token'];
  if (!jobId || !jobToken || jobId === true || jobToken === true) {
    console.error('必須提供 --job-id 與 --job-token。這兩個值遺失就永遠取不回研報了。');
    process.exit(1);
  }
  if (db.jobs.some((j) => j.jobId === jobId)) {
    console.error(`job ${jobId} 已存在，不重複新增。`);
    process.exit(1);
  }
  const job = {
    jobId,
    jobToken,
    symbols: typeof args.symbols === 'string' ? args.symbols.split(',').map((s) => s.trim()) : [],
    submittedAt: new Date().toISOString(),
    paymentTxHash: typeof args.tx === 'string' ? args.tx : null,
    status: 'submitted',
    reportPath: null,
    lastPolledAt: null,
    lastError: null,
  };
  db.jobs.push(job);
  saveJobs(db);
  console.log(`已保存 job ${jobId}（token ${mask(jobToken)}）→ ${dataPath(JOBS_FILE)}`);
  console.log('研報通常需 2~5 分鐘。稍後執行 node tools/jobs.mjs poll 取回。');
  console.log('⚠️  絕對不要因為等太久就重新提交 —— 重送等於再付一次錢。');
}

function cmdList(db) {
  if (db.jobs.length === 0) {
    console.log('目前沒有任何 job。提交研報後請立刻用 add 指令保存憑證。');
    return;
  }
  console.log();
  console.log('  jobId                    狀態        標的              提交時間            研報');
  console.log('  ' + '─'.repeat(88));
  for (const j of db.jobs) {
    console.log(
      '  ' + String(j.jobId).slice(0, 22).padEnd(24) +
      String(j.status).padEnd(12) +
      (j.symbols.join(',') || '-').slice(0, 16).padEnd(18) +
      String(j.submittedAt ?? '').slice(0, 19).padEnd(20) +
      (j.reportPath ? '✅' : '—')
    );
    if (j.lastError) console.log(`      ↳ ${j.lastError}`);
  }
  console.log();
  console.log(`  憑證存於 ${dataPath(JOBS_FILE)}（已列入 .gitignore，不會被推上 GitHub）`);
  console.log();
}

function cmdShow(args, db) {
  const j = db.jobs.find((x) => x.jobId === args['job-id']);
  if (!j) { console.error('找不到這個 jobId'); process.exit(1); }
  const reveal = args['show-token'] === true;
  console.log(JSON.stringify({ ...j, jobToken: reveal ? j.jobToken : mask(j.jobToken) }, null, 2));
  if (!reveal) console.log('\n（jobToken 已遮蔽，需要完整值請加 --show-token）');
}

async function pollOne(job, cfg) {
  const base = cfg.endpoints.agentStudio;
  const url = `${base}/x402/jobs/${encodeURIComponent(job.jobId)}`;
  const res = await fetch(url, { headers: { 'X-Job-Token': job.jobToken, Accept: 'application/json' } });

  // 限流：照 Retry-After 等，不要立刻重試，更不要重新簽名付款
  if (res.status === 429) {
    const retry = res.headers.get('retry-after');
    return { action: 'rate_limited', message: `已被限流（429）。請於 ${retry ?? '稍後'} 秒後再試，不要重複提交。` };
  }
  // 結算未完成：重放同一份 proof，不重新簽名（重簽有再扣一次款的風險）
  if (res.status === 503) {
    return { action: 'pending', message: '結算處理中（503 settlement_pending）。稍後重試同一個 job，不要重新簽名。' };
  }
  if (!res.ok) {
    return { action: 'error', message: `HTTP ${res.status}：${(await res.text()).slice(0, 200)}` };
  }

  const body = await res.json();
  // 官方文件提醒 shell 腳本別用 status 當變數名；這裡是 JS，但沿用 job_status 語意
  const jobStatus = body.status ?? body.state ?? 'unknown';

  if (jobStatus === 'succeeded') {
    const downloadUrl = body.downloadUrl ?? body.download_url;
    if (!downloadUrl) return { action: 'error', message: '狀態為 succeeded 但沒有 downloadUrl' };
    const rep = await fetch(downloadUrl);
    if (!rep.ok) return { action: 'error', message: `下載研報失敗：HTTP ${rep.status}` };
    const md = await rep.text();
    const dir = resolve(ROOT, 'reports');
    mkdirSync(dir, { recursive: true });
    const name = `${(job.symbols.join('-') || 'report')}-${job.jobId.slice(0, 8)}.md`;
    const path = resolve(dir, name);
    writeFileSync(path, md, 'utf8');
    return { action: 'done', reportPath: path, bytes: md.length };
  }

  if (jobStatus === 'failed') {
    // resume 不重複收費；retryable 為 false 就是永久結束，別另開新的付費 job 繞過
    return body.retryable === true
      ? { action: 'retryable', message: '任務失敗但可續跑。執行 node tools/jobs.mjs resume --job-id <id>（不會重複收費）。' }
      : { action: 'failed', message: '任務永久失敗（retryable=false）。不要自行重開新 job，那會再付一次錢；請聯繫官方客服。' };
  }

  return { action: 'waiting', jobStatus };
}

async function cmdPoll(args, db, cfg) {
  const targets = args['job-id'] && args['job-id'] !== true
    ? db.jobs.filter((j) => j.jobId === args['job-id'])
    : db.jobs.filter((j) => !['done', 'failed'].includes(j.status));

  if (targets.length === 0) { console.log('沒有需要輪詢的 job。'); return; }

  for (const job of targets) {
    process.stdout.write(`輪詢 ${job.jobId.slice(0, 12)}… `);
    let r;
    try {
      r = await pollOne(job, cfg);
    } catch (e) {
      r = { action: 'error', message: `連線失敗：${e.message}` };
    }
    job.lastPolledAt = new Date().toISOString();
    job.lastError = null;

    switch (r.action) {
      case 'done':
        job.status = 'done';
        job.reportPath = r.reportPath;
        console.log(`✅ 完成，研報已存至 ${r.reportPath}（${r.bytes} bytes）`);
        break;
      case 'waiting':
        job.status = r.jobStatus;
        console.log(`⏳ ${r.jobStatus}（研報通常 2~5 分鐘，請耐心等，切勿重送）`);
        break;
      case 'retryable':
        job.status = 'retryable';
        job.lastError = r.message;
        console.log(`⚠️  ${r.message}`);
        break;
      case 'failed':
        job.status = 'failed';
        job.lastError = r.message;
        console.log(`❌ ${r.message}`);
        break;
      default:
        job.lastError = r.message;
        console.log(`⚠️  ${r.message}`);
    }
  }
  saveJobs(db);
}

async function cmdResume(args, db, cfg) {
  const job = db.jobs.find((j) => j.jobId === args['job-id']);
  if (!job) { console.error('找不到這個 jobId'); process.exit(1); }
  const url = `${cfg.endpoints.agentStudio}/x402/jobs/${encodeURIComponent(job.jobId)}/resume`;
  const res = await fetch(url, { method: 'POST', headers: { 'X-Job-Token': job.jobToken } });
  if (res.status === 409 || res.status === 410) {
    job.status = 'failed';
    job.lastError = `resume 回傳 ${res.status}，此 job 已永久結束。不要另開新的付費 job 繞過。`;
    saveJobs(db);
    console.error(job.lastError);
    process.exit(1);
  }
  if (!res.ok) { console.error(`resume 失敗：HTTP ${res.status}`); process.exit(1); }
  job.status = 'running';
  job.lastError = null;
  saveJobs(db);
  console.log('已請求續跑（不重複收費）。稍後執行 poll 取回研報。');
}

async function main() {
  const args = parseArgs(process.argv);
  const cmd = args._[0];
  const cfg = loadConfig();
  const db = loadJobs();

  switch (cmd) {
    case 'add': cmdAdd(args, db); break;
    case 'list': cmdList(db); break;
    case 'show': cmdShow(args, db); break;
    case 'poll': await cmdPoll(args, db, cfg); break;
    case 'resume': await cmdResume(args, db, cfg); break;
    default:
      console.log(`用法：
  node tools/jobs.mjs add --job-id <id> --job-token <token> [--symbols AAPL,NVDA] [--tx <hash>]
  node tools/jobs.mjs list
  node tools/jobs.mjs poll [--job-id <id>]
  node tools/jobs.mjs show --job-id <id> [--show-token]
  node tools/jobs.mjs resume --job-id <id>

提交研報後請「立刻」執行 add 保存 jobId 與 jobToken —— 這是唯一取回途徑，遺失無法申訴。`);
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
