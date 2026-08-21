import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * 起一個本機 mock server 代替 Agent Studio。
 * 真實端點在開發環境被網路政策擋住，這是唯一能驗證輪詢邏輯的方式。
 */
function withServer(handler, fn) {
  return new Promise((done, fail) => {
    const srv = createServer(handler);
    srv.listen(0, '127.0.0.1', async () => {
      const url = `http://127.0.0.1:${srv.address().port}`;
      try { await fn(url); done(); }
      catch (e) { fail(e); }
      finally { srv.close(); }
    });
  });
}

function setupVault() {
  const dir = mkdtempSync(resolve(tmpdir(), 'bstock-jobs-'));
  writeFileSync(resolve(dir, 'jobs.json'), JSON.stringify({
    jobs: [{
      jobId: 'job-abc-123', jobToken: 'tok-secret-999', symbols: ['AAPL'],
      submittedAt: '2026-08-21T00:00:00Z', paymentTxHash: '0xpay',
      status: 'submitted', reportPath: null, lastPolledAt: null, lastError: null,
    }],
  }, null, 2));
  return dir;
}

// 必須用非同步版本：mock server 跑在這個 process 裡，若用 execFileSync 阻塞
// event loop，server 就永遠沒機會回應，測試會直接卡死。
async function runJobs(dir, url, args) {
  const { stdout } = await execFileAsync(process.execPath,
    [resolve(ROOT, 'tools/jobs.mjs'), ...args],
    { encoding: 'utf8', env: { ...process.env, BSTOCK_DATA_DIR: dir, BSTOCK_AGENT_STUDIO_URL: url } });
  return stdout;
}

test('succeeded 時下載研報並落地存檔', async () => {
  const dir = setupVault();
  let sawToken = null;
  await withServer((req, res) => {
    if (req.url.startsWith('/x402/jobs/job-abc-123')) {
      sawToken = req.headers['x-job-token'];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'succeeded', downloadUrl: `http://127.0.0.1:${req.socket.localPort}/dl` }));
    } else if (req.url === '/dl') {
      res.writeHead(200); res.end('# AAPL 研報\n評級：買入\n');
    } else { res.writeHead(404); res.end(); }
  }, async (url) => {
    const out = await runJobs(dir, url, ['poll']);
    assert.match(out, /完成/);
    assert.equal(sawToken, 'tok-secret-999', '必須帶 X-Job-Token');
    const db = JSON.parse(readFileSync(resolve(dir, 'jobs.json'), 'utf8'));
    assert.equal(db.jobs[0].status, 'done');
    assert.ok(existsSync(db.jobs[0].reportPath));
    assert.match(readFileSync(db.jobs[0].reportPath, 'utf8'), /評級/);
    rmSync(db.jobs[0].reportPath, { force: true });
  });
  rmSync(dir, { recursive: true, force: true });
});

test('429 限流時提示等待，不重試也不重新簽名', async () => {
  const dir = setupVault();
  let hits = 0;
  await withServer((req, res) => {
    hits++;
    res.writeHead(429, { 'retry-after': '120' });
    res.end(JSON.stringify({ error: 'wallet_rate_limited' }));
  }, async (url) => {
    const out = await runJobs(dir, url, ['poll']);
    assert.match(out, /限流/);
    assert.match(out, /120/, '應該把 Retry-After 秒數告訴使用者');
    assert.equal(hits, 1, '收到 429 後不可以立刻再打一次');
  });
  rmSync(dir, { recursive: true, force: true });
});

test('503 settlement_pending 時要求重放同一份 proof，不重簽', async () => {
  const dir = setupVault();
  await withServer((req, res) => {
    res.writeHead(503); res.end(JSON.stringify({ error: 'settlement_pending' }));
  }, async (url) => {
    const out = await runJobs(dir, url, ['poll']);
    assert.match(out, /結算處理中/);
    assert.match(out, /不要重新簽名/);
  });
  rmSync(dir, { recursive: true, force: true });
});

test('failed 且 retryable 時走 resume，明講不重複收費', async () => {
  const dir = setupVault();
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'failed', retryable: true }));
  }, async (url) => {
    const out = await runJobs(dir, url, ['poll']);
    assert.match(out, /resume/);
    assert.match(out, /不會重複收費/);
    const db = JSON.parse(readFileSync(resolve(dir, 'jobs.json'), 'utf8'));
    assert.equal(db.jobs[0].status, 'retryable');
  });
  rmSync(dir, { recursive: true, force: true });
});

test('failed 且不可重試時，明確叫使用者不要自己開新 job', async () => {
  const dir = setupVault();
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'failed', retryable: false }));
  }, async (url) => {
    const out = await runJobs(dir, url, ['poll']);
    assert.match(out, /永久失敗/);
    assert.match(out, /再付一次錢/, '必須警告重開新 job 會重複付費');
  });
  rmSync(dir, { recursive: true, force: true });
});

test('running 狀態只回報等待，不會重送', async () => {
  const dir = setupVault();
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'running' }));
  }, async (url) => {
    const out = await runJobs(dir, url, ['poll']);
    assert.match(out, /running/);
    assert.match(out, /切勿重送/);
  });
  rmSync(dir, { recursive: true, force: true });
});

test('list 預設遮蔽 jobToken，不會把憑證印出來', async () => {
  const dir = setupVault();
  const out = execFileSync(process.execPath, [resolve(ROOT, 'tools/jobs.mjs'), 'show', '--job-id', 'job-abc-123'],
    { encoding: 'utf8', env: { ...process.env, BSTOCK_DATA_DIR: dir } });
  assert.ok(!out.includes('tok-secret-999'), '完整 token 不該出現在預設輸出');
  assert.match(out, /tok-…-999|tok-…t-999|tok-…/);
  rmSync(dir, { recursive: true, force: true });
});
