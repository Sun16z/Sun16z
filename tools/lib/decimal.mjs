/**
 * BigInt 定點數運算。
 *
 * 為什麼不用 Number：JS 的 Number 是 IEEE-754 雙精度浮點，0.1 + 0.2 !== 0.3。
 * 大賽排名看的是 Realized PnL 的絕對額，累積誤差會直接影響數字，所以全程用
 * BigInt 定點數，內部固定 SCALE 位小數，只在輸出時才轉字串。
 */

/** 內部固定小數位。ERC-20 最大常見 decimals 為 18，取 18 足夠無損承接鏈上原始值。 */
export const SCALE = 18;
const ONE = 10n ** BigInt(SCALE);

/** 定點數零值。 */
export const ZERO = 0n;

/**
 * 由鏈上原始整數字串建立定點數。
 * @param {string|bigint} raw  原始整數（未除以 10^decimals），例如 "1000000000000000000"
 * @param {number} decimals    該 token 的 decimals
 */
export function fromRaw(raw, decimals) {
  const v = BigInt(String(raw).trim());
  const d = Number(decimals);
  if (!Number.isInteger(d) || d < 0 || d > 36) {
    throw new Error(`decimals 不合法: ${decimals}`);
  }
  if (d === SCALE) return v;
  return d < SCALE ? v * 10n ** BigInt(SCALE - d) : v / 10n ** BigInt(d - SCALE);
}

/**
 * 由人類可讀的十進位字串建立定點數，例如 "12.34"、"-0.5"、"1e-3" 不支援。
 * 超出 SCALE 的位數直接截斷（向零），不做四捨五入。
 */
export function fromDecimalString(s) {
  const str = String(s).trim();
  if (!/^-?\d*(\.\d*)?$/.test(str) || str === '' || str === '-' || str === '.' || str === '-.') {
    throw new Error(`不是合法的十進位數字: ${s}`);
  }
  const neg = str.startsWith('-');
  const body = neg ? str.slice(1) : str;
  const [intPart = '0', fracRaw = ''] = body.split('.');
  const frac = (fracRaw + '0'.repeat(SCALE)).slice(0, SCALE);
  const v = BigInt(intPart || '0') * ONE + BigInt(frac || '0');
  return neg ? -v : v;
}

/** 由 Number 建立（僅供測試與非金額用途；金額請走字串以免先被浮點汙染）。 */
export function fromNumber(n) {
  return fromDecimalString(String(n));
}

export const add = (a, b) => a + b;
export const sub = (a, b) => a - b;
export const neg = (a) => -a;
export const abs = (a) => (a < 0n ? -a : a);
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const isZero = (a) => a === 0n;
export const isNeg = (a) => a < 0n;
export const isPos = (a) => a > 0n;
export const min = (a, b) => (a < b ? a : b);

/** a × b。以 ONE 收斂回 SCALE，截斷向零。 */
export function mul(a, b) {
  return divTruncate(a * b, ONE);
}

/** a ÷ b。截斷向零。 */
export function div(a, b) {
  if (b === 0n) throw new Error('除以零');
  return divTruncate(a * ONE, b);
}

/**
 * a × b ÷ c，中間不降精度、只在最後截斷一次。
 *
 * FIFO 按比例攤提成本時（cost × matched ÷ lotQty）必須用這個，
 * 先 mul 再 div 會截斷兩次，逐筆累積後金額會對不上。
 */
export function mulDiv(a, b, c) {
  if (c === 0n) throw new Error('除以零');
  return divTruncate(a * b, c);
}

/** BigInt 除法向零截斷（JS 的 BigInt / 本來就向零，這裡明示語意）。 */
function divTruncate(n, d) {
  const q = n / d;
  return q;
}

/**
 * 轉為顯示字串。
 * @param {bigint} a
 * @param {number} dp 顯示小數位，預設 2
 * @param {{trim?: boolean}} [opts] trim=true 時去掉尾端多餘的 0
 */
export function toString(a, dp = 2, opts = {}) {
  if (dp < 0 || dp > SCALE) throw new Error(`dp 超出範圍: ${dp}`);
  const neg = a < 0n;
  const v = neg ? -a : a;
  let intPart = (v / ONE).toString();
  let frac = (v % ONE).toString().padStart(SCALE, '0');
  frac = frac.slice(0, dp);
  if (opts.trim) frac = frac.replace(/0+$/, '');
  const s = frac.length ? `${intPart}.${frac}` : intPart;
  return neg && !/^0(\.0*)?$/.test(s) ? `-${s}` : s;
}

/**
 * 金額顯示：固定 2 位小數；絕對值小於 0.01 但非零時改用完整精度，
 * 避免把 0.004 顯示成 0.00 讓人誤以為是零。
 */
export function fmtUsd(a) {
  if (a !== 0n && abs(a) < ONE / 100n) return toString(a, SCALE, { trim: true });
  return toString(a, 2);
}

/** 數量顯示：最多 8 位，去尾零。 */
export const fmtQty = (a) => toString(a, 8, { trim: true }) || '0';
