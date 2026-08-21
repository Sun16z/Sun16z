# bStock AI PnL 大賽 — 本機工具包

替 [bStock AI PnL 交易大賽](https://web3.binance.com/en/activity/unified-tc/agentic-pnl)
（2026-08-17 09:00 ~ 2026-09-01 00:00 UTC）準備的本機記帳與防坑工具。

**這個 repo 不會幫你下單。** 交易由本機的 Claude Code + BAW skill 執行；
這裡負責把「算對分數」和「別白花錢」這兩件事顧好。

零依賴，只需要 Node.js ≥ 20。

---

## 5 分鐘上手

```bash
# 1. 報名（只能手動，在 Binance App / Web 完成）
#    https://web3.binance.com/en/activity/unified-tc/agentic-pnl

# 2. 記下報名時間 —— 沒有它就判斷不了哪些交易計分
cat > config/campaign.local.json <<'JSON'
{ "registeredAt": "2026-08-21T20:30:00+08:00" }
JSON

# 3. 抓當週合格清單
node tools/status.mjs --refresh-list

# 4. 看現在的狀態
node tools/status.mjs
```

---

## 四個工具

| 指令 | 做什麼 |
|---|---|
| `node tools/status.mjs` | 一鍵總覽：三項門檻、Realized PnL、剩餘時間、待辦 |
| `node tools/pnl.mjs` | FIFO Realized PnL，並列出哪些交易**不計分**及原因 |
| `node tools/jobs.mjs` | Agent Studio 研報憑證保管與取回 |
| `node tools/calls.mjs` | x402 呼叫帳本，判定哪些算數 |

### `pnl.mjs` — 算分主力

```bash
baw wallet tx-history --size 100 --json > data/tx-history.json
node tools/pnl.mjs
node tools/pnl.mjs --what-if NVDAB=185      # 試算平倉後結果
node tools/pnl.mjs --price 0xabc=87.69      # 補上 BNB 計價交易的美元金額
```

會分開給你兩個數字：

- **大賽計分 Realized PnL** —— 只納入報名後、5 種合格付款幣、當週合格 bStock 的交易
- **錢包實際 Realized PnL** —— 所有 bStock 買賣，另外把 gas 單獨列出

兩者的差額就是你「白買」的部分，排除清單會逐筆列出原因（買到 Ondo、付款幣不合格、
不在當週清單、報名前……）。

**為什麼要自己算**：官方規則要求 FIFO 逐筆配對。用平均價會算錯 ——
官方的例子裡，正解 +$5 會被平均價法算成 $0。`test/fifo.test.mjs` 拿這個案例當防呆。

### `jobs.mjs` — 別把錢丟進水裡

`jobId` + `jobToken` 是取回研報的**唯一**憑證，官方沒有「列出我所有 job」的介面。
弄丟就永久取不回、無法申訴，而每次呼叫都已經付過錢。

```bash
# 提交成功後「立刻」存
node tools/jobs.mjs add --job-id <id> --job-token <token> --symbols AAPL,NVDA

# 過幾分鐘再取（研報要跑 2~5 分鐘）
node tools/jobs.mjs poll
```

輪詢會照官方規則處理 429（照 `Retry-After` 等）、503（重放同一份 proof 不重簽）、
`failed` + `retryable`（走 `resume`，不重複收費），而且**絕不重新提交**。

### `calls.mjs` — 判定哪些呼叫算數

```bash
node tools/calls.mjs log --service cmc --tool get_global_metrics_latest --amount 0.01 --token U
node tools/calls.mjs status
```

CMC 只有 `execute_skill`、`get_crypto_metrics`、`get_global_metrics_latest`、
`get_upcoming_macro_events` 這 4 個算數。記到別的 tool 會直接標記「已付費但不計入」。

---

## 文件

| 文件 | 內容 |
|---|---|
| [參賽手冊](docs/參賽手冊.md) | 報名 → 裝環境 → 登入 → 備資金 → AI 呼叫 → 交易 → 結算 |
| [規則重點與踩雷](docs/規則重點與踩雷.md) | Realized PnL 定義、21 條踩雷清單、與坊間說明的三處差異 |
| [指令範本](docs/指令範本.md) | 複製即用的繁中指令，貼給本機 Agent |

---

## 安全

- `data/` 整個目錄已列入 `.gitignore`。裡面有 `jobToken` 等憑證，**絕對不要 commit**。
- `jobs.mjs` 的輸出預設遮蔽 token，要完整值得加 `--show-token`。
- `config/campaign.local.json`（含你的報名時間、錢包位址）也不進 git。

---

## 測試

```bash
npm test
```

35 個測試，零依賴，用 Node 內建 test runner。涵蓋 FIFO 逐筆配對（含官方案例）、
定點數運算、`tx-history` 解析、合格性排除規則，以及用本機 mock server 驗證的
研報輪詢流程（429 / 503 / retryable / 下載落地）。

---

## 已知限制

- **合格清單的抓取是盡力而為。** `--refresh-list` 的 HTML 解析未能對照真實頁面驗證
  （開發環境連不到 `web3.binance.com`）。抓不到或解析不出來時會**明確報錯**，
  不會沿用舊清單，也不會預設放行 —— 這是官方規則的要求。屆時請用
  `node tools/status.mjs --template` 產生範本手動填 `data/eligible.json`。
- **`jobs.mjs poll` 與 `--refresh-list` 只在 mock 環境驗證過**，未對真實端點實測。
- **BNB 計價的買賣無法自動換算美元** —— `tx-history` 不含當時幣價，會標成 `UNPRICED`
  並要求用 `--price` 補。用穩定幣付款帳最乾淨。

---

## 免責

規則、數字、合格清單一律**以官方活動頁為準**。本工具只做記帳與算術，
**不構成投資建議**。買什麼、何時買賣，請自行研究（DYOR）。
