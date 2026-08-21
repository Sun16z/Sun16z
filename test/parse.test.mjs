import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSwaps, extractTransactions } from '../tools/lib/parse.mjs';
import { classifySymbol, isEligible, loadEligible } from '../tools/lib/eligible.mjs';
import * as D from '../tools/lib/decimal.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/tx-history.json', import.meta.url), 'utf8'));
const PAY = ['BNB', 'USDT', 'USDC', 'U', 'USD1'];

test('接受 CLI 原始物件、裸陣列與分頁陣列三種外型', () => {
  const n = extractTransactions(fixture).length;
  assert.equal(n, 6);
  assert.equal(extractTransactions(fixture.data.transactions).length, n);
  assert.equal(extractTransactions([fixture, fixture]).length, n * 2);
});

test('send/receive 兩側都取得數量，decimals 換算正確', () => {
  const swaps = parseSwaps(fixture);
  const buy = swaps.find((s) => s.txHash === '0xbuy1');
  assert.equal(buy.send.symbol, 'USDT');
  assert.equal(D.fmtQty(buy.send.amount), '20');
  assert.equal(buy.receive.symbol, 'NVDAB');
  assert.equal(D.fmtQty(buy.receive.amount), '2');

  // USDC 是 6 位小數，換算不能當成 18 位
  const sell = swaps.find((s) => s.txHash === '0xsell1');
  assert.equal(sell.receive.symbol, 'USDC');
  assert.equal(D.fmtQty(sell.receive.amount), '45');
});

test('依成交時間排序 —— FIFO 不能靠檔案順序', () => {
  const swaps = parseSwaps(fixture);
  const times = swaps.map((s) => Date.parse(s.time));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.equal(swaps[0].txHash, '0xprep', '最早的應該是 8/17 的備糧換匯');
});

test('gas 有被抓出來（雖然不計入 PnL）', () => {
  const swaps = parseSwaps(fixture);
  const buy = swaps.find((s) => s.txHash === '0xbuy1');
  assert.equal(D.fmtQty(buy.gas), '0.0003');
  assert.equal(buy.gasSymbol, 'BNB');
});

test('未確認的交易不列入', () => {
  const pending = {
    data: { transactions: [{
      txType: 'swap', txHash: '0xp', txTime: '2026-08-20T00:00:00Z', status: 'pending',
      txHashList: [{ txHash: '0xp', status: 'pending', instructions: {
        send: [{ amount: '1', tokenInfo: { contractAddress: '0xa', symbol: 'USDT', decimals: 18 } }],
        receive: [{ amount: '1', tokenInfo: { contractAddress: '0xb', symbol: 'NVDAB', decimals: 18 } }],
      } }],
    }] },
  };
  assert.equal(parseSwaps(pending).length, 0);
});

test('BNB 不會因為 B 結尾被誤判成 bStock', () => {
  assert.equal(classifySymbol('BNB', PAY), 'PAY');
  assert.equal(classifySymbol('NVDAB', PAY), 'BSTOCK');
  assert.equal(classifySymbol('AAPLon', PAY), 'ONDO');
  assert.equal(classifySymbol('AAPLx', PAY), 'XSTOCK');
  assert.equal(classifySymbol('CAKE', PAY), 'OTHER');
});

test('合格清單抓不到時回 unknown，絕不預設放行', () => {
  const empty = { available: false, symbols: new Set(), addresses: new Set() };
  assert.equal(isEligible(empty, 'NVDAB'), 'unknown');
  assert.notEqual(isEligible(empty, 'NVDAB'), 'yes');
});

test('合格清單可用時，symbol 與位址皆可命中', () => {
  const list = {
    available: true,
    symbols: new Set(['NVDAB']),
    addresses: new Set(['0xaaaa0000000000000000000000000000000000b1']),
  };
  assert.equal(isEligible(list, 'NVDAB'), 'yes');
  assert.equal(isEligible(list, 'xxx', '0xAAAA0000000000000000000000000000000000B1'), 'yes');
  assert.equal(isEligible(list, 'TSLAB'), 'no');
});
