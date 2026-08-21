import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../tools/lib/decimal.mjs';
import * as F from '../tools/lib/fifo.mjs';

const d = D.fromDecimalString;

test('官方跨批次案例：買 2@$10、買 2@$20、賣 3@$15 → +$5（不是 $0）', () => {
  const L = F.createLedger();
  F.buy(L, d('2'), d('20'));   // 2 股，總成本 $20
  F.buy(L, d('2'), d('40'));   // 2 股，總成本 $40
  const realized = F.sell(L, d('3'), d('45')); // 賣 3 股，收 $45

  // FIFO：3 股 = 批次A 2 股 + 批次B 1 股
  //       = ($15-$10)x2 + ($15-$20)x1 = +$10 - $5 = +$5
  assert.equal(D.fmtUsd(realized), '5.00');
  assert.equal(D.fmtUsd(L.realized), '5.00');
  assert.equal(D.fmtQty(F.openQty(L)), '1');
  assert.equal(D.fmtUsd(F.openCost(L)), '20.00');
  assert.equal(L.matches.length, 2, '應該產生兩筆配對明細');
});

test('平均價法會算錯 —— 這就是不能用它的理由', () => {
  // 平均買價 = ($20+$40)/4 = $15，賣價也是 $15 → 誤判為 0 損益
  const avgCost = D.div(D.add(d('20'), d('40')), d('4'));
  const wrong = D.mul(D.sub(d('15'), avgCost), d('3'));
  assert.equal(D.fmtUsd(wrong), '0.00');
  assert.notEqual(D.fmtUsd(wrong), '5.00');
});

test('部分賣出只吃掉最早批次的一部分', () => {
  const L = F.createLedger();
  F.buy(L, d('10'), d('100'));          // 單價 $10
  const r = F.sell(L, d('4'), d('60')); // 賣 4 股收 $60，成本 $40
  assert.equal(D.fmtUsd(r), '20.00');
  assert.equal(D.fmtQty(F.openQty(L)), '6');
  assert.equal(D.fmtUsd(F.openCost(L)), '60.00');
});

test('虧損也要正確計算', () => {
  const L = F.createLedger();
  F.buy(L, d('1'), d('100'));
  const r = F.sell(L, d('1'), d('80'));
  assert.equal(D.fmtUsd(r), '-20.00');
  assert.ok(D.isNeg(L.realized));
});

test('賣超過持倉會被記錄而不是靜默吞掉', () => {
  const L = F.createLedger();
  F.buy(L, d('1'), d('10'));
  F.sell(L, d('3'), d('45'));
  assert.equal(D.fmtQty(L.unmatchedSellQty), '2');
});

test('多次買賣交錯後總帳仍守恆', () => {
  const L = F.createLedger();
  F.buy(L, d('5'), d('50'));
  F.sell(L, d('2'), d('30'));   // +10
  F.buy(L, d('5'), d('80'));
  F.sell(L, d('5'), d('90'));   // 3股@$10成本30 + 2股@$16成本32 = 62，收90 → +28
  assert.equal(D.fmtUsd(L.realized), '38.00');
  assert.equal(D.fmtQty(F.openQty(L)), '3');
  assert.equal(D.fmtUsd(F.openCost(L)), '48.00');
});

test('whatIfLiquidate 不會改動帳本', () => {
  const L = F.createLedger();
  F.buy(L, d('2'), d('20'));
  const before = D.fmtUsd(L.realized);
  const r = F.whatIfLiquidate(L, d('15'));
  assert.equal(D.fmtUsd(r.pnl), '10.00');
  assert.equal(D.fmtUsd(L.realized), before);
  assert.equal(D.fmtQty(F.openQty(L)), '2');
});
