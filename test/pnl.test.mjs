import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = resolve(ROOT, 'test/fixtures/tx-history.json');

/** 在隔離的 data 目錄跑 pnl.mjs，避免動到使用者真正的帳本。 */
function runPnl({ eligible = true, extraArgs = [] } = {}) {
  const dir = mkdtempSync(resolve(tmpdir(), 'bstock-'));
  try {
    if (eligible) cpSync(resolve(ROOT, 'test/fixtures/eligible.json'), resolve(dir, 'eligible.json'));
    const out = execFileSync(process.execPath,
      [resolve(ROOT, 'tools/pnl.mjs'), '--input', FIXTURE, '--json', ...extraArgs],
      { encoding: 'utf8', env: { ...process.env, BSTOCK_DATA_DIR: dir } });
    return JSON.parse(out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('計分帳算出官方案例的 +$5', () => {
  const r = runPnl();
  assert.equal(Number(r.campaignRealizedPnlUsd), 5);
});

test('未平倉部位被單獨列出，不混進已實現損益', () => {
  const r = runPnl();
  const nvda = r.positions.find((p) => p.symbol === 'NVDAB');
  assert.equal(Number(nvda.openQty), 1);
  assert.equal(Number(nvda.openCostUsd), 20);
});

test('買到 Ondo 會被排除並標明原因', () => {
  const r = runPnl();
  const ondo = r.excluded.find((e) => e.symbol === 'AAPLon');
  assert.ok(ondo, '買 Ondo 必須出現在排除清單');
  assert.ok(ondo.reasons.includes('NOT_BSTOCK_ONDO'));
});

test('用不合格付款幣買 bStock 會被抓出來，不會靜默略過', () => {
  const r = runPnl();
  const bad = r.excluded.find((e) => e.txHash === '0xbadpay');
  assert.ok(bad, '用 CAKE 買 TSLAB 必須現形 —— 這正是「白買」的情境');
  assert.ok(bad.reasons.includes('INELIGIBLE_PAY_TOKEN'));
});

test('沒有合格清單時一律不計分（fail-closed）', () => {
  const r = runPnl({ eligible: false });
  assert.equal(Number(r.campaignRealizedPnlUsd), 0, '清單不可用不等於通過白名單');
  assert.ok(r.excluded.some((e) => e.reasons.includes('ELIGIBILITY_UNKNOWN')));
  assert.ok(r.warnings.some((w) => w.includes('合格清單')));
});

test('錢包實際帳與計分帳分開呈現', () => {
  const r = runPnl();
  assert.ok('walletRealizedPnlUsd' in r);
  assert.ok('gasTotalBnb' in r);
  assert.ok(Number(r.gasTotalBnb) > 0, 'gas 要看得到，即使不計入 PnL');
});

test('BNB→USDT 的備糧換匯不會被誤認成大賽交易', () => {
  const r = runPnl();
  assert.ok(!r.excluded.some((e) => e.txHash === '0xprep'));
  assert.ok(!r.positions.some((p) => p.symbol === 'USDT'));
});
