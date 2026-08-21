/** 設定載入：config/campaign.json 為基底，campaign.local.json 覆蓋（後者不進 git）。 */

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** 讀取設定，local 覆蓋 base（淺層合併，巢狀物件逐鍵合併一層）。 */
export function loadConfig() {
  const base = readJson(resolve(ROOT, 'config/campaign.json'));
  const localPath = resolve(ROOT, 'config/campaign.local.json');
  if (!existsSync(localPath)) return withEnvOverrides(base);
  const local = readJson(localPath);
  const merged = { ...base, ...local };
  for (const k of Object.keys(local)) {
    if (local[k] && typeof local[k] === 'object' && !Array.isArray(local[k]) && base[k]) {
      merged[k] = { ...base[k], ...local[k] };
    }
  }
  return withEnvOverrides(merged);
}

/**
 * 環境變數覆寫。存在的目的是讓測試把端點指向本機 mock server —— 真實端點
 * 在開發環境被網路政策擋住，唯一能驗證輪詢邏輯的方式就是自己起一個服務。
 */
function withEnvOverrides(cfg) {
  const agentStudio = process.env.BSTOCK_AGENT_STUDIO_URL;
  if (agentStudio) {
    return { ...cfg, endpoints: { ...cfg.endpoints, agentStudio } };
  }
  return cfg;
}

/**
 * data/ 底下的檔案路徑。
 * BSTOCK_DATA_DIR 可覆寫，讓測試在暫存目錄跑，不會動到使用者真正的帳本。
 */
export const dataPath = (name) => resolve(process.env.BSTOCK_DATA_DIR || resolve(ROOT, 'data'), name);

/** 讀 data/ 下的 JSON，不存在則回傳 fallback。 */
export function readData(name, fallback) {
  const p = dataPath(name);
  if (!existsSync(p)) return fallback;
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    throw new Error(`${p} 內容不是合法 JSON：${e.message}`);
  }
}
