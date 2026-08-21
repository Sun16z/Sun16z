/**
 * 當週合格 bStock 清單。
 *
 * campaign.md §4 把兩件事分得很清楚，不可混為一談：
 *   ① 合約位址來源 = type=3 API（權威、隨時可取、含全部 bStock）
 *   ② 是否計入大賽 = 每週合格清單（每週更新，在清單內才計分）
 * 「有位址」不等於「會計分」。
 *
 * 另外 campaign.md 明文要求：清單抓不到時，必須據實告知「暫時取不到」，
 * **不可以拿舊清單充數**，也不可以把「清單不可用」讀成「這個 token 通過白名單」。
 * 因此本模組在無清單時一律回報 unknown，由呼叫端示警，絕不預設放行。
 */

import { readData } from './config.mjs';

/**
 * 判斷 symbol 是不是 bStock（後綴 B）。
 *
 * 注意 BNB 也是 B 結尾，所以必須先排除付款幣，否則會把 BNB 誤判成 bStock。
 * Ondo 是 `…on`（AAPLon）、xStocks 是 `…x`（AAPLx），兩者都不計分。
 */
export function classifySymbol(symbol, payTokens) {
  const s = String(symbol ?? '');
  if (payTokens.includes(s)) return 'PAY';
  if (/on$/.test(s)) return 'ONDO';
  if (/x$/.test(s)) return 'XSTOCK';
  if (/B$/.test(s)) return 'BSTOCK';
  return 'OTHER';
}

/**
 * 載入 data/eligible.json。
 * 格式：{ "effectiveWeek": "2026-08-17 ~ 2026-08-23", "fetchedAt": "...",
 *         "tokens": [{ "symbol": "NVDAB", "ticker": "NVDA", "address": "0x..." }] }
 */
export function loadEligible() {
  const raw = readData('eligible.json', null);
  if (!raw || !Array.isArray(raw.tokens) || raw.tokens.length === 0) {
    return { available: false, effectiveWeek: null, fetchedAt: null, symbols: new Set(), addresses: new Set() };
  }
  return {
    available: true,
    effectiveWeek: raw.effectiveWeek ?? null,
    fetchedAt: raw.fetchedAt ?? null,
    symbols: new Set(raw.tokens.map((t) => String(t.symbol ?? '').toUpperCase())),
    addresses: new Set(raw.tokens.map((t) => String(t.address ?? '').toLowerCase()).filter(Boolean)),
  };
}

/**
 * 這個標的在不在當週合格清單。
 * @returns {'yes'|'no'|'unknown'} 清單不可用時回 unknown —— 不是 yes。
 */
export function isEligible(list, symbol, address) {
  if (!list.available) return 'unknown';
  const s = String(symbol ?? '').toUpperCase();
  const a = String(address ?? '').toLowerCase();
  if (list.symbols.has(s)) return 'yes';
  if (a && list.addresses.has(a)) return 'yes';
  return 'no';
}
