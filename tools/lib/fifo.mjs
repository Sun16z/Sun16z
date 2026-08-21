/**
 * FIFO 逐筆（lot-by-lot）配對。
 *
 * 官方 campaign.md §6 明確要求：每次賣出必須先進先出、逐筆從最早的未平倉買入
 * 批次扣減並逐筆計算損益，再加總。**不可以用「(賣價 − 平均買價) × 賣出數量」**。
 *
 * 官方給的反例：買 2 股 @$10（批次 A）→ 買 2 股 @$20（批次 B）→ 賣 3 股 @$15。
 *   正解 FIFO：賣掉的 3 股 = A 的 2 股 + B 的 1 股
 *             = ($15−$10)×2 + ($15−$20)×1 = +$10 − $5 = +$5
 *   平均價法（錯）：平均買價 $15 → (15−15)×3 = $0
 * 差了整整 $5，這就是為什麼一定要逐筆配對。
 */

import { ZERO, add, sub, min, mulDiv, isZero, isPos } from './decimal.mjs';

/**
 * 建立一個 FIFO 帳本。每個標的（symbol）各自一本。
 */
export function createLedger() {
  return {
    /** 未平倉批次佇列，先進先出。{ qty, cost, txHash, time } */
    lots: [],
    /** 已實現損益累計。 */
    realized: ZERO,
    /** 逐筆配對明細，供報表列出。 */
    matches: [],
    /** 賣出數量超過持倉的部分（帳目對不上時才會有）。 */
    unmatchedSellQty: ZERO,
  };
}

/**
 * 記入一筆買進。
 * @param {object} ledger
 * @param {bigint} qty  買到的標的數量
 * @param {bigint} cost 付出的成本（USD 計價定點數）
 * @param {{txHash?: string, time?: string}} meta
 */
export function buy(ledger, qty, cost, meta = {}) {
  if (!isPos(qty)) return;
  ledger.lots.push({ qty, cost, txHash: meta.txHash ?? null, time: meta.time ?? null });
}

/**
 * 記入一筆賣出，逐筆配對並累計已實現損益。
 * @param {object} ledger
 * @param {bigint} qty      賣出的標的數量
 * @param {bigint} proceeds 賣出收到的金額（USD 計價定點數）
 * @param {{txHash?: string, time?: string}} meta
 * @returns {bigint} 這一筆賣出實現的損益
 */
export function sell(ledger, qty, proceeds, meta = {}) {
  if (!isPos(qty)) return ZERO;

  let remaining = qty;
  let realizedThisSell = ZERO;

  while (isPos(remaining) && ledger.lots.length > 0) {
    const lot = ledger.lots[0];
    const matched = min(remaining, lot.qty);

    // 按比例攤提：這批次被吃掉多少數量，就攤多少成本。
    // 用 mulDiv 一次收斂，避免先乘再除截斷兩次。
    const costShare = mulDiv(lot.cost, matched, lot.qty);
    // 賣出所得同樣按比例分攤到這次配對。
    const proceedsShare = mulDiv(proceeds, matched, qty);
    const pnl = sub(proceedsShare, costShare);

    realizedThisSell = add(realizedThisSell, pnl);
    ledger.matches.push({
      qty: matched,
      cost: costShare,
      proceeds: proceedsShare,
      pnl,
      buyTxHash: lot.txHash,
      buyTime: lot.time,
      sellTxHash: meta.txHash ?? null,
      sellTime: meta.time ?? null,
    });

    lot.qty = sub(lot.qty, matched);
    lot.cost = sub(lot.cost, costShare);
    remaining = sub(remaining, matched);

    if (isZero(lot.qty)) ledger.lots.shift();
  }

  // 賣得比持倉多：可能是漏抓交易紀錄，或標的來自本工具看不到的來源。
  // 不靜默吞掉，記下來讓報表示警。
  if (isPos(remaining)) {
    ledger.unmatchedSellQty = add(ledger.unmatchedSellQty, remaining);
  }

  ledger.realized = add(ledger.realized, realizedThisSell);
  return realizedThisSell;
}

/** 目前未平倉總數量。 */
export function openQty(ledger) {
  return ledger.lots.reduce((acc, l) => add(acc, l.qty), ZERO);
}

/** 目前未平倉總成本。 */
export function openCost(ledger) {
  return ledger.lots.reduce((acc, l) => add(acc, l.cost), ZERO);
}

/**
 * 假設以指定單價把未平倉部位全數賣出，會多實現多少損益。
 * 不改動帳本，只回傳試算結果。
 */
export function whatIfLiquidate(ledger, unitPrice) {
  const qty = openQty(ledger);
  if (isZero(qty)) return { qty: ZERO, proceeds: ZERO, cost: ZERO, pnl: ZERO };
  const cost = openCost(ledger);
  const proceeds = mulDiv(qty, unitPrice, 10n ** 18n);
  return { qty, proceeds, cost, pnl: sub(proceeds, cost) };
}
