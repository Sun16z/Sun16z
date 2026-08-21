import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../tools/lib/decimal.mjs';

test('浮點數的經典陷阱不會發生', () => {
  const r = D.add(D.fromDecimalString('0.1'), D.fromDecimalString('0.2'));
  assert.equal(D.toString(r, 18, { trim: true }), '0.3');
  assert.notEqual(0.1 + 0.2, 0.3); // 對照組：原生 Number 確實會出錯
});

test('fromRaw 依 decimals 正確換算', () => {
  assert.equal(D.fmtQty(D.fromRaw('1000000000000000000', 18)), '1');
  assert.equal(D.fmtQty(D.fromRaw('123456789', 6)), '123.456789');
  assert.equal(D.fmtQty(D.fromRaw('100', 2)), '1');
});

test('mulDiv 只截斷一次，優於先乘再除', () => {
  const a = D.fromDecimalString('10');
  const b = D.fromDecimalString('1');
  const c = D.fromDecimalString('3');
  const once = D.mulDiv(a, b, c);
  const twice = D.div(D.mul(a, b), c);
  // 兩者都約 3.333…，但 mulDiv 保留較多精度（不會比較差）
  assert.ok(D.cmp(once, twice) >= 0);
  assert.equal(D.toString(once, 4), '3.3333');
});

test('小於 0.01 的非零金額不會被顯示成 0.00', () => {
  assert.equal(D.fmtUsd(D.fromDecimalString('0.004')), '0.004');
  assert.equal(D.fmtUsd(D.fromDecimalString('0')), '0.00');
  assert.equal(D.fmtUsd(D.fromDecimalString('12.5')), '12.50');
});

test('負數顯示正確，且負零不顯示成 -0.00', () => {
  assert.equal(D.fmtUsd(D.fromDecimalString('-3.5')), '-3.50');
  assert.equal(D.fmtUsd(D.fromDecimalString('-0.000')), '0.00');
});

test('不合法輸入會丟錯而不是靜默變成 NaN', () => {
  assert.throws(() => D.fromDecimalString('abc'));
  assert.throws(() => D.fromDecimalString(''));
  assert.throws(() => D.div(D.fromDecimalString('1'), D.ZERO));
});
