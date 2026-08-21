/**
 * 解析 `baw wallet tx-history --json` 的輸出。
 *
 * 為什麼不用 `baw market-order list`：它的回傳只有 `fromTokenQty`，**沒有
 * `toTokenQty`**，等於只知道付出多少、不知道收到多少，算不出成本單價，FIFO
 * 就無從配對。`wallet tx-history` 的 `instructions.send[] / receive[]` 兩邊
 * 都有 `amount`（鏈上原始整數）與 `tokenInfo.decimals`，才是唯一夠用的來源。
 */

import { fromRaw, add, ZERO, isPos } from './decimal.mjs';

/**
 * 把各種可能的輸入外型攤平成 transaction 陣列。
 * 接受：CLI 原始物件、CLI 物件組成的陣列（分頁時逐頁存檔）、或直接的
 * transactions 陣列。使用者手動翻頁合併的檔案格式不會只有一種，寬鬆一點。
 */
export function extractTransactions(input) {
  const out = [];
  const visit = (node) => {
    if (node == null) return;
    if (Array.isArray(node)) {
      // 已經是 transaction 陣列就直接收，否則當成分頁陣列往下走
      if (node.length && node[0] && typeof node[0] === 'object' && 'txType' in node[0]) {
        out.push(...node);
      } else {
        node.forEach(visit);
      }
      return;
    }
    if (typeof node !== 'object') return;
    if (Array.isArray(node.transactions)) { out.push(...node.transactions); return; }
    if (node.data) { visit(node.data); return; }
    if ('txType' in node) { out.push(node); }
  };
  visit(input);
  return out;
}

/**
 * 把單一 token 異動彙總成 { symbol, address, decimals, amount }。
 * 同一側出現多筆同 token 時合併數量。
 */
function aggregate(entries) {
  const byKey = new Map();
  for (const e of entries ?? []) {
    const info = e?.tokenInfo;
    if (!info) continue;
    const address = String(info.contractAddress ?? '').toLowerCase();
    const decimals = Number(info.decimals ?? 18);
    const key = address || String(info.symbol ?? '');
    const amount = fromRaw(e.amount ?? '0', decimals);
    const prev = byKey.get(key);
    if (prev) prev.amount = add(prev.amount, amount);
    else byKey.set(key, { symbol: String(info.symbol ?? '?'), address, decimals, amount });
  }
  return [...byKey.values()].filter((t) => isPos(t.amount));
}

/**
 * 解析成標準化的 swap 清單。
 *
 * 回傳每筆：{ txHash, time, send, receive, gas, ambiguous }
 *   send / receive：{ symbol, address, decimals, amount }
 *   gas：以 BNB 計價的定點數（campaign.md §6：gas 不計入 PnL，但要讓使用者看到）
 *   ambiguous：單側出現多種 token，無法判定是單純 swap 時為 true
 */
export function parseSwaps(input) {
  const swaps = [];
  for (const tx of extractTransactions(input)) {
    if (tx?.txType !== 'swap') continue;

    // 一筆交易可能拆成多個鏈上 hash，逐一處理
    for (const leg of tx.txHashList ?? []) {
      const status = String(leg.status ?? tx.status ?? '').toLowerCase();
      if (status !== 'confirmed') continue;

      const send = aggregate(leg.instructions?.send);
      const receive = aggregate(leg.instructions?.receive);
      if (send.length === 0 || receive.length === 0) continue;

      const fee = leg.networkFee;
      const gas = fee ? fromRaw(fee.feeValue ?? '0', Number(fee.feeTokenDecimals ?? 18)) : ZERO;

      swaps.push({
        txHash: leg.txHash ?? tx.txHash ?? null,
        time: tx.txTime ?? null,
        send: send[0],
        receive: receive[0],
        gas,
        gasSymbol: fee?.feeTokenSymbol ?? 'BNB',
        ambiguous: send.length > 1 || receive.length > 1,
      });
    }
  }
  // 依時間排序：FIFO 必須按實際成交先後配對，不能靠檔案順序
  swaps.sort((a, b) => {
    const ta = a.time ? Date.parse(a.time) : 0;
    const tb = b.time ? Date.parse(b.time) : 0;
    return ta - tb;
  });
  return swaps;
}
