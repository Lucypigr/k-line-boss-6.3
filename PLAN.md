# QuantLab｜跨市場量化交易研究平台
## 完整開發總企劃 V1.0
2026-12-22｜台灣時間｜零額外訂閱費優先｜本機私有研究平台

本文件為主企劃及工程驗收規約，搭配《QuantLab-各階段開發Prompt-V1.0.txt》使用。首次開發建議自 M00 開始；後續每階段直接貼對應 Prompt，依實際專案基準接續。

### 工程進度 · 2026-12-22
M01 v0.1.0 候選已實作。由 m00/workstation 的 9291cfe 延續至 m01/market-data。固定六種週期、日及月封存、來源分隔、UTC 聚合、品質報告與市場管理的實證見 [驗收報告](docs/VERIFICATION_M01.md)。

M02 v0.2.0 候選 m02/chart-features 從 fac984e 接續。完成技術圖表、35 種後端指標與多週期確認時間。逐價成交量分布須等待逐筆資料。[實測與限制](docs/VERIFICATION_M02.md)。
M03 v0.3.0 從 db5d7f1 延續至 m03/backtest。事件式為準、向量化初篩、五個驗證範本及背景回測中心已整合。見 [M03 實測](docs/VERIFICATION_M03.md)。

M04 v0.4.0 候選 m04/workshop 從 f1da96d 延續。完成 16 個範本、結構化編輯、版本保存與同快照比較。見 [策略規格](docs/STRATEGY_SPEC.md) 和 [驗收](docs/VERIFICATION_M04.md)。

M05 v0.5.0 從 b877c62 延續至 m05/price-action。新增 53 個價格行為事件或狀態、25 個數值欄位、8 個策略、逐根重播與證據封存。見 [定義](docs/PRICE_ACTION_SPEC.md) 和 [驗收](docs/VERIFICATION_M05.md)。

M06 v0.6.0 從 ddce508 延續至 m06/research。研究中心提供三種離散搜尋、時間切割、快照、資源管理、事件複驗與比較。見 [研究規格](docs/RESEARCH_SPEC.md) 和 [驗收](docs/VERIFICATION_M06.md)。

M07 v0.7.0 · 2026-12-23（台灣）從 547e8ad 延續至 m07/validation。統計驗證、預登記與一次性保留資料稽核已實作。兩案淘汰。參見 [契約](docs/VALIDATION_SPEC.md)、[驗收](docs/VERIFICATION_M07.md)。該階段止於 M07。

M08 v0.8.0 · 2026-12-23 從 c408b2f 延續至 m08/markets。台美股日線、現股規則、公司行為及三市場研究已整合。[驗收與缺口](docs/VERIFICATION_M08.md)。未啟動 M09。

M09 v0.9.0 · 2026-12-23 從 a14deda 延續至 m09/regimes。12 個狀態標籤、7 因子、36 個定義（27 可回測，9 僅訊號）。[驗收與限制](docs/VERIFICATION_M09.md)。未啟動 M10。

## 01｜產品定位與成功標準

打造可在現有 Windows 電腦運行、手機網頁操作的私有量化研究工作站，涵蓋虛擬貨幣、台股及美股資料、技術指標、價格行為、策略、回測、統計驗證、AI 研究、多策略投資組合、風控、模擬交易及可選實盤交易。

成功不是歷史績效漂亮，而是：
1. 工程成功：真實資料可追溯、功能可操作、回測可重現、測試通過。
2. 研究成功：辨識、比較、否決策略，評估可能的統計優勢與不確定性，避免用同一資料反覆調參。
3. 執行成功：模擬、帳務及訂單狀態有正確因果關係，風控與故障恢復有效。
4. 實盤能力：須經使用者自行開戶、簽署、授權與安全驗證才可啟用，不保證實際獲利。

不承諾收益，不替使用者決定資金配置，不捏造行情、成交或績效。不繞過交易機構規範、資料授權、身分驗證、券商限制或安全機制。LLM 不得根據文字判斷直接觸發真實訂單。

## 02｜零額外訂閱費契約

| 項目 | 初期作法 | 限制 |
|---|---|---|
| 開發與運算 | 現有 Windows、Python/TypeScript 開源工具 | 電費、硬體與網路仍有成本 |
| 網頁 | 本機服務；同可信區域網路 iPhone 介面 | 電腦關機、休眠或斷網會停止 |
| 資料 | 合法免費公開/券商資料、使用者授權的 CSV/Parquet 匯入 | 覆蓋、歷史深度、點時性、頻率與配額有限 |
| AI | 規則式量化研究器、開源 ML；可選已安裝的本地模型 | 不必購買 OpenAI、Claude 或其他模型 API |
| 測試 | 本機及 GitHub Actions 免費額度（視帳戶） | CI 只做測試與批次工作，不設全天候實盤 |
| 模擬 | 自建 paper adapter、可用官方免費沙盒 | 不需交易本金；模擬不等於真實成交 |
| 實盤 | 具開戶和 API 資格的官方交易介接 | 交易費、稅、滑價等不能免費化 |
| 長期運行 | 本機常駐，另保留可選部署接口 | 雲端主機與付費行情不在免費版強制範圍 |

新增依賴前核對授權、相容性、免費配額、再利用條款。不得自動購買或訂閱。資料不足時顯示未提供/不可用、可匯入替代來源；合成測試資料永久標示，不能冒充真實行情。付費升級必須由使用者另行決定。

## 03｜技術架構

建議預設（實測有理由可修正並寫 ADR）：Python 3.12 系列、FastAPI、Pydantic、NumPy、Polars、DuckDB、Parquet、pytest；TypeScript、React、Vite、Lightweight Charts（核對授權與標示）、Vitest、Playwright；向量引擎搭配事件式成交回測。Numba、Optuna、scikit-learn 視需要採用；PyTorch 只在具研究必要且硬體可負荷時選用。依實際相容版本建立鎖定檔，不宣稱未核實的最新版相容。

以事件式引擎為正式成交判定依據；開源 LEAN 可在 M03 比較是否適合作參考或介接，必須依資料、成交模型與測試結果決策，不無條件相信框架預設，不必因此阻斷 MVP。

資料流：

    市場 Provider / 合法匯入 → Raw immutable data → Quality Gate
             ↓
    Canonical Market Data (Parquet/DuckDB)
             ↓
    Indicators / Features → Strategy DSL / Price Action / ML
             ↓
    Vector Screening → Event-driven Backtester → Statistical Validation
             ↓
    Experiment & Strategy Registry → Portfolio / Risk
             ↓
    Paper OMS → Reconciliation / Alerts
             ↓（獨立授權才可）
    Live Broker Adapter（預設關閉）
             ↓
    FastAPI → 原創 React Web Workstation（桌機/iPhone）

- 後端是唯一帳務及交易權威。前端不得保存交易秘密、直接簽名或代替券商送單。
- HTTP REST + SSE/WebSocket 提供背景工作及行情狀態。UTC 儲存，依交易所/台灣時區展示；精度遵循 tick、lot、幣別。
- SQLite 或等價單寫入持久化事件庫保存工作/交易狀態；DuckDB + Parquet 供研究，避免多程序無管制寫入。研究計算 worker 與交易/風控 worker 分離。
- Windows PowerShell 一鍵啟動與停止，私有 localhost 預設；iPhone LAN 存取需認證及受保護連線，禁止公網裸露交易 API。Docker 可選，不是強制。
- 建議專案 apps/web、apps/api、packages/core、packages/data、packages/indicators、packages/strategies、packages/backtest、packages/research、packages/portfolio、packages/execution、tests、docs。實際路徑可依工程標準調整。數據、秘密、帳戶與私人日誌不得進入 public Git。

## 04｜三大市場資料中心

| 市場 | 基線 | 資料充分且有資格後 |
|---|---|---|
| 虛擬貨幣 | 現貨 OHLCV、商品主檔、時間週期、交易量 | 逐筆成交、order book、資金費率、未平倉量、期現價差研究 |
| 台股 | 上市/上櫃日行情、交易日、商品及公司行為 | 分鐘行情、法人籌碼、財報、借券、處置及零股 |
| 美股 | 合法日行情、商品主檔、交易日、拆股與股息 | 分鐘、延長時段、可辨別 IEX/SIP 等來源，財報/SEC、放空借券、選擇權研究 |
| 跨市場 | 標準化時間、商品、幣別、交易日曆、版本 | 點時性基本面、經濟資料、匯率、歷史成分及退市股票 |

候選官方來源（不是資料完整或開戶資格保證）：
- Binance Public Data：https://github.com/binance/binance-public-data
- TWSE OpenAPI：https://openapi.twse.com.tw/；歷史資料：https://www.twse.com.tw/zh/products/information/history.html
- TPEX：https://www.tpex.org.tw/（實作時查核官方端點）。
- Alpaca Market Data：https://docs.alpaca.markets/us/docs/about-market-data-api （免費行情與完整市場覆蓋不同）。
- Shioaji：https://sinotrade.github.io/；API 資格：https://sinotrade.github.io/tutor/prepare/terms/
- SEC EDGAR：https://www.sec.gov/edgar；FRED：https://fred.stlouisfed.org/（實作時核對授權及 API）。
- 使用者依法持有的 CSV/Parquet，可設定 mapping 及驗證。每來源的端點、費率、資格及免費限制在實作時核對官方文件，不可從候選表推論已能取得完整資料。

資料模型：
- Instrument：穩定 ID、symbol、venue、asset class、currency、tick size、lot size、有效日期、上市/下市及交易日曆。
- Bar/Trade/Quote/Book：instrument/source、exchange_ts_utc、available_at、接收時間、interval、OHLCV 或對應事件欄、是否 final、品質旗標、revision。
- Fundamental/Event/CorporateAction：公開時間、有效時間、調整因子、資料來源和版本。回測只能存取當時已公開資訊。
- Raw 資料不可覆寫；去重、排序、節流、重試、checksum、manifest、範圍及授權。品質檢查 OHLC、負值、時區、缺口、重複、拆股除息及交易日。缺值不得用未來值補，不假造成交量。
- 調整價格可用於研究/總報酬；事件式實際成交需清楚區分未調整價格與公司行為，防止重複調整。
- 歷史 universe/退市資料不全時，標明生存者偏差，不聲稱全市場回測完整。基本面資料無 point-in-time 時不得冒充歷史可用資料。
- 匯入及修正均需版本、來源、品質報告，保留原始值與可重現資料 hash。

各市場獨立執行規則：
- Crypto：24/7、交易所精度、maker/taker、最小名目金額、暫停、價差及流動性；衍生品資金費率、強平、保證金獨立模型。
- 台股：交易日/休市、漲跌幅、撮合、整股與零股、交割、手續費及證交稅、放空/當沖與處置限制。
- 美股：交易所時區與夏令時間、提前收盤、延長時段、公司行為、行情覆蓋、券商費用、監管費與借券限制。
- 費率、稅率、精度、時段、帳戶條件版本化，按生效日檢查；不能硬編一組永久參數。

## 05｜原創 UI 與八大操作中心

專業、高可讀性、手機觸控友善的原創 UI。圖表有來源、時間、資料覆蓋及警示；零資料、錯誤、忙碌、待授權、stale 不顯示假數字。

1. 市場中心：watchlist、搜尋、K 線、成交量、週期、游標、指標疊加、資料品質、不同市場切換。
2. 策略工坊：安全視覺化條件編輯、交易規則、參數、範本、策略版本、複製與限制。
3. 回測中心：市場/商品/universe、歷史期間、初始資金、費用及成交模型、基準；非阻塞計算、進度/取消，equity/drawdown、交易點位與明細、統計、成本。
4. 研究中心：多策略比較、全部試驗紀錄、參數熱圖、OOS/WFA、穩健性、失敗策略、PBO/DSR、資料可用性。
5. 市場狀態：多空、震盪、高低波、流動性、信心/不確定性、不可分類原因。
6. 投資組合：多策略、多幣別、現金、權重、曝險、相關性、再平衡、風險貢獻。
7. 模擬/交易中心：環境永久標示、訂單與成交狀態、持倉、資金、每日損益、對帳、風控事件、緊急禁止新單、人工處理既有委託指令。
8. 資料/設定：匯入匯出、來源與授權、資料歷史、品質、憑證狀態（不能顯示 secret）、備份、工作排程、通知。

## 06｜指標、特徵與價格行為

- 趨勢：SMA、EMA、WMA、HMA、MACD、ADX/DMI、Supertrend、Ichimoku、Donchian、Parabolic SAR。
- 動能：RSI、Stochastic、Stoch RSI、ROC、CCI、Williams %R、relative strength。
- 波動：ATR、Bollinger Bands、Keltner、歷史波動率、百分位、squeeze。
- 量價：VWAP（時段或 anchor）、OBV、MFI、CMF、成交量均線、Volume Profile（資料精度充分才啟用）。
- 統計：rolling mean/std、Z-score、returns、beta/correlation、rolling regression、cointegration 檢定、spread。
- 進階：市場廣度、因子、成交方向、訂單簿 imbalance、funding/OI、經濟及財報事件。資料缺失即停用。
- 每個指標需參數/週期驗證、warm-up、NaN 規則、獨立手算或參考實作對照、資料版本及參數快取；多時間框架只使用已完成的 K 線，Ichimoku 等移位特徵不得洩漏未來資料。

Price Action 是使用者重點：swing、HH/HL/LH/LL、突破/假突破、突破回踩、支撐壓力、區間、上下行通道、楔形、趨勢衰竭、波動壓縮/擴張、K 棒結構、量價確認。每個訊號有 confirmed_at、證據點、參數、輸入資料版本；需未來 K 線確認的 pivot，只能在確認後產生可交易訊號。可繪事後型態但明標，不能回填早期訊號。型態是否有優勢需回測及統計驗證。

## 07｜完整策略分類與策略契約

| 類別 | 研究範本 |
|---|---|
| 趨勢 | SMA/EMA、Donchian、ADX/Supertrend |
| 均值回歸 | Bollinger、Z-score、RSI 反轉 |
| 動能 | 多期報酬、相對強度、輪動 |
| 價格行為 | 價格結構、通道/楔形、突破回踩、衰竭 |
| 波動突破 | range/ATR、squeeze |
| 量價 | VWAP、OBV、成交量確認 |
| 統計套利 | 配對價差、rolling beta、cointegration；放空/借券、成本及資料限制|
| 因子投資 | Value、quality、momentum、low-vol；依點時性財報及歷史成分 |
| 微結構 | order book/成交方向/流動性；無逐筆或 L2 資料不可假造 |
| 衍生品 | funding、OI、期現價差；研究優先，無風險模型不可執行 |
| 事件驅動 | 財報、公告、宏觀資料；公開時間至關重要 |
| 機器學習 | logistic/tree、regime、特徵，先與簡單基線比較 |
| 投資組合 | 固定/等權、波動目標、風險平價、約束權重、策略組合 |

策略 schema 包含 market/universe/interval、indicator inputs、entry/exit/filter、position sizing、order type、冷卻/曝險、成本模型、風控政策、benchmark、參數範圍、版本、人類可讀規則。視覺化 DSL 只執行白名單 typed AST，不使用任意 eval、shell、網路、檔案。Python 插件如有需要由本機開發者明確安裝、隔離執行；樣本外結果不得因事後調整策略而覆寫歷史版本。

## 08｜雙層回測引擎

向量化快速篩選，事件式正式驗證；兩種假設與差異必須披露。

- 時序事件流：bar close/next executable event、orders、fills、費用、corporate actions、funding、對帳。預設下一可成交時點執行，不能偷看訊號 bar 未來價。
- 市價、限價、停損、停利；同根 bar 同時碰到停損停利且缺乏較細資料時採明確保守政策並揭露歧義。量能限制、partial fill、價差、滑價、延遲、拒單、撤單、無成交與市場中斷。
- 每市場精度、資金、交割、規則、費用、稅、幣別與匯率。預設 long-only、現金、無槓桿。只有資料及模型充足才研究衍生品/融券。
- 保存 seed、引擎/策略版本、資料 manifest、費率、期間、費用假設、ledger、交易事件序列。可逐筆重現。
- 同期間/同幣別/合理成本的基準：現金、買入持有、簡單策略；不挑方便基準。
- 統計：總報酬、CAGR（適用時）、年化波動、Sharpe/Sortino（年化慣例及無風險率明示）、最大回撤、Calmar、Profit Factor、勝率、平均盈虧、Expectancy、換手、曝險、交易次數、費用、回撤期。樣本不足/零分母回 N/A；不能呈現虛假無限績效。
- 用手算 fixture、時間因果、精度、資金守恆及獨立對照測試；真實來源端到端案例，缺資料須明示。禁止只做概念 UI 或預先填寫績效。

## 09｜研究最佳化與統計驗證

研究前登記假設、候選策略族、參數空間、目標、基準、資料期間、分割、成本及停止規則。Experiment Registry 保存所有 trials（包含失敗）、hash、seed、資料和引擎版本、評估結果；保留最終 OOS 不反覆使用。依時間切割，不 random shuffle；標籤重疊用 purging/embargo，特徵、scaler、模型只能從各折訓練資料擬合。

驗證能力：
- In-Sample / Validation / Out-of-Sample；Walk-Forward（rolling/anchored）。
- 參數敏感性、穩健區間及熱圖，呈現所有結果；不能挑孤立尖峰。
- Monte Carlo/block bootstrap（考慮時序相依）、成本、滑價、延遲壓力、起始點、universe 及市場狀態敏感性。
- PBO/CSCV、Deflated Sharpe Ratio（符合適用條件才計算，披露候選試驗數、非正態/相依假設，缺資料 N/A）。參考：https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2326253 、https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551
- 跨市場驗證（僅適用同類策略）、市場狀態、基準調整、績效集中度及成本歸因。
- 政策狀態：未驗證 → 候選 → 研究中 → OOS 檢驗 → 模擬合格（非實盤保證）→ 使用者審核；失敗隔離與歷史證據保留。不自動晉升 Live。樣本、驗證閾值、成本推演、風險限制在研究前配置；沒有一個通用保證獲利的分數。

## 10｜無付費 AI API 的研究員

本地確定性研究代理：依可用特徵、安全 DSL、策略族提出假設、建立研究卡、提交有限佇列、完成資料和統計閘門、報告候選及淘汰原因。Optuna 或可重現 grid/random 搜尋，試驗數/時間/CPU/RAM 上限，禁止無限暴力搜尋。

可選已合法安裝的本地 LLM 只生成研究假設、DSL 草案及解釋；檢查 schema、由使用者確認，所有績效仍由確定性引擎計算。無模型亦可完整使用研究功能。不需要外部 AI API，不能由模型直接連實盤。

ML pipeline：點時性特徵、label horizon、purged walk-forward、基線、logistic/tree、類別不均衡、校準、資料漂移、表現及成本檢查；PyTorch 等只有必要才使用。輸出可重現、保留模型版本、資料和預測證據。若無可靠策略，必須能回答「未發現可靠優勢」。

## 11｜市場狀態、投資組合及風控

Regime：事前定義多頭/空頭/盤整、高低波與流動性；只用已知資訊，記錄切換/信心、未分類；切換策略同樣要 OOS 驗證，不能事後把好績效區間命名為特定狀態。

Portfolio：跨市場/策略持倉和現金、權重、資金及匯率、相關性、流動性、容量、再平衡、曝險、風險貢獻，費用後績效；無匯率不得錯誤加總。等權/固定權重基線，其後波動目標、風險平價/約束最佳化。策略信號、資金分配、風控、OMS 分離。

Risk Policy：事前配置帳戶/商品白名單、可用資金、單筆/總名目金額、單一策略/商品/市場曝險、每日交易頻率、日損益與回撤、價格合理、資料新鮮度/時段、重複委託。資金或風控狀態不確定即 fail closed。預設禁止 live、槓桿、未授權商品；真實閾值由使用者審核，不預設可安全實盤的數字。

## 12｜下單、自動交易、模擬及實盤介接

研究、PAPER、LIVE 三模式資料、資金、憑證、endpoint、識別碼、日誌隔離。PAPER 預設；模擬可用本地 adapter 或官方 sandbox，明標來源，不稱真實成交。

Order Manager 支援 CREATED/VALIDATED/SUBMITTED/ACK/PARTIAL/FILLED/REJECTED/CANCELED/EXPIRED/UNKNOWN，唯一 client_order_id/idempotency key、事件持久化、策略/信號/風控決策及費用。成交回報去重、精度、重啟對帳。網路超時不盲目重送不明訂單，先查 broker；資料 stale、broker unavailable、unknown order、時計錯誤及風控資料缺失即拒絕新單。取消、禁止新單與處理既有委託/持倉為不同操作，不能聲稱停止程式已清倉。

Live 候選：
- Crypto：具當地資格的交易所官方 REST/WebSocket。按帳戶條件核對 API 交易權限，**不開啟提領權限**。
- 台股：Shioaji，使用者自行開戶、簽署、模擬測試及憑證啟用。
- 美股：Alpaca Trading API：https://docs.alpaca.markets/us/docs/trading-api ，paper 候選；正式開戶資格核對。不自動替使用者開戶。
- 設 Adapter Interface（connect/health/account/positions/submit/cancel/query/reconcile/stream fills）。資格不足時可有 mock/sandbox contract test，顯示「未取得資格／未啟用」，絕不聲稱已經真實交易通過。

不可省略的安全閘門：
1. 開機、CI、研究完成、重啟皆不得自動啟用真實交易。
2. 須本機明確 live capability 設定（預設 false）、當次 session 手動解鎖、驗證合法帳戶/憑證、資金與訂單對帳、非空風控政策、白名單和已審查策略版本。安全狀態遇異常失效；需人工重新解鎖。研究代理不可代替。
3. 初次接入只讀/紙上測試、人工檢視；開發、CI 及測試不得發真單；首次真實交易僅使用者自行明確啟用。任何 live 不可用原因可查。
4. API 秘密存 OS credential vault/安全儲存，只有 live worker 可用；前端、Git、日誌、截圖、artifact 不得含金鑰、私鑰或密碼。最小 scope、輪替、TLS、授權、CORS/CSRF、安全日誌、輸入驗證。
5. 比對回測、紙上與 broker 的成交、滑價、費用、資金、持倉；異常先阻擋新單及警示人工核對。風控不得被 UI 或模型繞過。
6. 平台僅個人使用；代客操作、收費投顧、公開付費行情轉播需另行評估法規及授權。

## 13｜持續交易監控及策略衰退

監控資料停滯/斷線、延遲、order reject、unknown、實際/預期成交、滑價、費用、曝險、日損益、回撤、策略績效集中和研究/模擬/實盤漂移、資源狀態。按樣本量和基準展示；不以短期波動直接宣稱策略失效。

策略健康：正常、觀察、隔離、停用；成本改變或漂移有證據時告警並依風控隔離。重新研究只新增版本，不覆寫或自動晉升 live。備份還原、斷線、崩潰恢復、重啟對帳與故障 runbook。通知預設本地，外部免費通知需明確配置，不上傳秘密或帳務。

## 14｜完整開發里程碑

每個 M 是一個完整工作包，一次完成整合、測試、交接；可在內部按順序施工，但不把單一里程碑反覆拆成無限小任務讓使用者催促。每次只推進指定版本，保留已完成成果及資料相容性。

| 階段 | 版本 | 完整成果 |
|---|---|---|
| M00 | v0.0.1 | 專案骨架、Windows 一鍵啟動、原創 UI、CI、基線 |
| M01 | v0.1.0 | Crypto 免費行情、Provider、匯入、資料 QA |
| M02 | v0.2.0 | K 線、指標及因果特徵管線 |
| M03 | v0.3.0 | 向量及事件回測、成交、ledger、報表 |
| M04 | v0.4.0 | 安全 DSL、策略工坊、核心策略範本 |
| M05 | v0.5.0 | Price Action 辨識、可交易規則、因果驗證 |
| M06 | v0.6.0 | 批次、參數搜尋、試驗追蹤及效能 |
| M07 | v0.7.0 | OOS、WFA、MC、PBO、DSR、證據閘門 |
| M08 | v0.8.0 | 台股與美股、三市場規則及資料 |
| M09 | v0.9.0 | Regime、進階策略類別、資料門檻 |
| M10 | v0.10.0 | 投資組合、多幣別、風控 |
| M11 | v0.11.0 | AI 研究員、ML、全自動研究循環 |
| M12 | v0.12.0 | 即時資料、PAPER、OMS、通知 |
| M13 | v0.13.0 | 可選 LIVE 介接及安全閘門（測試不送真單） |
| M14 | v1.0.0 RC → v1.0.0 | 監控、衰退、故障恢復、整體發佈驗收 |

資料與正式券商資格若不足，以清晰能力矩陣、介接/匯入、測試與缺漏阻擋交付，不能把未驗證的資料或 live 宣稱已通過。M13 不需購買行情或投入資金即可開發與 mock/paper 驗證；正式連線仍可能待使用者取得合法資格。

## 15｜測試、交接與發佈

- Unit、integration、API contract、property、golden backtest、Playwright 桌機/iPhone viewport、故障注入、安全、Schema 遷移、備份還原。新增功能需針對驗收條件測試；測試數量不是品質替代。
- 研究真實資料與 fixture 分開，CI 無網路用明標 fixture 確定性測試；另做合法真實資料 smoke。不得以 fixture 冒充真實結果。
- 交易關鍵模組測試精度、資金守恆、因果性、對帳、防重、狀態機、模式隔離、stale、斷線及重啟。
- 效能報告記錄硬體、資料量、CPU/RAM、延遲、任務取消、圖表 UI；先量測再定規模，分批、快取、列式運算及佇列優先，不因追求速度犧牲精確性。測試桌機 1440×900 與手機 390×844 等 viewport；讀取圖表及錯誤可用性。
- 保留 AGENTS.md、PLAN.md、HANDOFF.md、CHANGELOG.md、docs/ARCHITECTURE.md、DATA_SOURCES.md、STRATEGY_SPEC.md、TESTING.md、SECURITY.md、RISK.md、VERIFICATION_Mxx.md、LICENSE/THIRD_PARTY_NOTICES。分支、commit、版本、資料遷移、回復方法、依賴鎖定；不覆蓋未驗證的 main。
- 如有已授權 Notion 專案頁，記錄版本、commit、測試、資料及限制；不因無 Notion 權限而假稱同步。不建立任何未經使用者要求的付費服務。
- 交付回報：完成/未完成、版本、branch/commit（如有）、實際命令及結果、資料範圍、效能、未驗證、風險、啟動方法、額外費用（目標 0）。不得假報測試通過或正式發布。
- 真實行情源、費率、API 資格、法律及授權須以對應時點官方文件復核。開發驗收永遠禁止測試真實下單。
- v1.0.0 發布前完整核對需求、版本、資料與安全基線；非免費取得的進階資料、券商資格與 live 實測不足須清楚列出。允許發布研究/模擬版本，只在明確分類下標示未啟用能力；不宣稱未證實完整 live-ready。

## 16｜重要限制

免費版無法保證取得完整美股綜合行情、台股深度歷史籌碼、點時性因子、逐筆及深度訂單簿。缺少資料不能證明策略適用於相關市場或策略族。所有研究可能發現不存在可持續優勢；自動交易涉及本金損失、成本、滑價、流動性、故障及執行風險。資料升級、額外主機及是否實盤由使用者另決定。這份企劃為技術開發藍圖，尚未建立實際倉庫、回測或驗證獲利能力。

## M09.1 · v0.9.1 · 2026-12-23
M09 後的易用性版本。四入口整合既有市場、研究與證據。完整工具留於專業模式。支援匯出至靜態閱讀器。驗收見 docs/VERIFICATION_M09_1.md。交易功能停用，不變更 M10 範圍。

### 2026-12-23 · Trading 1
在 41b9974 的研究平台旁新增獨立 Binance 現貨流程、帳本、風控及交易中心。實盤預設停用，簽名帳戶須自行啟用與驗收。台美股交易保留至取得相應模擬資格及驗證條件。見 docs/TRADING.md。

## Scanner 1 · 2026-12-23 台灣
scan/market 接續 trading/spot f82dbfa。操作與驗收見 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md、ADR 0013。Pages 根頁 #scan 與工作站共用唯讀條件及事件回測。保持前景監控、私有版本與交易隔離。發布時先核對兩平台 CI 和同 SHA 的 quantlab-pages 產物。

## Scanner 2 · 2026-12-23 台灣
基準 273b99c。參閱 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md 及 ADR 0014。跨週期與型態的運算限 packages/scan_rules.py 與掃描入口。先驗兩組範例、保存與重播，再核對同 SHA 的跨平台驗收及公開產物。

## Scanner 3 · 2026-12-23 台灣
scan/market 由 45937f5 接續，平台 v0.9.1。首頁直接選全部符合或任一符合並新增條件。新增趨勢線、支撐壓力、VWMA、CMO、ER、Vortex 和 12 種 K 線型態。見 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md。沿用掃描專用擴充與交易隔離，保留既有範本序號和快照。發布核對 release.json 與同版兩平台 Actions。

## Scanner 3 · 智慧市場雷達 · 2026-12-24 台灣
scan/market 從已發布的 00b4427 接續（含 45937f5），工作站 v0.9.1。#scan 首頁有市場雷達、策略觀察、交易管理和績效分析。預警獨立於回測，保留原 27 策略、跨週期與 23 種 K 棒。公開版無交易後端，私人帳本新增每日虧損鎖、單筆本金預算與曝險限制。見 docs/RADAR.md、docs/VERIFICATION_SCANNER.md。
跨平台測試使用隔離帳本，禁止向交易所送單。保留原帳本識別與安全閘門。Pages 僅發布同一 SHA 經雙平台驗收及公開檔案檢查的產物。

## 2026-12-27 · Lab 2 自由組合

scan/market 從 f11e09a 接續，平台 v0.9.1。#lab 單邊榜的「條件範本」可自由切換 7 個原生週期、巢狀 AND／OR、先篩選或先排名。保留純排名、簡易七指標、逐倉保護與原行情包。計算共用 packages/lab_signals.py 和 scan_rules.py，私有工作站與 Pages 保持交易隔離。見 docs/LAB.md、docs/VERIFICATION_LAB.md 的 5 組真實研究及 744 項對照。發布需同 SHA 的雙平台與 Pages 產物，正式版以 release.json 為準。未驗 iPhone 真機。
