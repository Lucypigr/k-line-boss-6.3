# QuantLab 工程約定
先核對分支、版本、HANDOFF、PLAN、CHANGELOG、相應階段 Prompt 和驗收報告。只執行指派里程碑。package.json 為版本來源。鎖定 Python 3.12 及 Node 24 相容依賴。修改架構時記錄 ADR。
以繁中和台灣日期更新交接及開發日誌。依 docs/TESTING.md 完整回歸。驗收前不覆蓋 main。
不得購買服務、公開資料目錄、上傳帳戶或秘密、以 fixture 充當市場資料或在測試送單。M00 至 M07 僅 RESEARCH，live 固定 false。

M01 以 docs/DATA_SOURCES.md 與 docs/VERIFICATION_M01.md 接續。CI 僅使用隔離 fixture，真實行情須單獨執行 scripts.verify_spot 驗證。

M02 先讀 docs/VERIFICATION_M02.md、INDICATORS.md。公式只在 packages/indicators 改，更新版本、暖機、文件、參考值與截斷測試。禁止用尚未確認的列、未來值或 OHLCV 推造逐價分布。真實資料另跑 python -m scripts.verify_chart，不提交行情或 local/。

M03 先讀 docs/BACKTEST.md、VERIFICATION_M03.md 與 ARCHITECTURE.md。訊號以確認時點為限，事件式作正式驗證。撮合改動須核對手算、兩條路徑、版本重跑與實際資料 scripts.verify_backtest。不得將本機報表和行情推到遠端。

M04 先讀 docs/STRATEGY_SPEC.md、VERIFICATION_M04.md 及 M02、M03 契約。規則限結構化白名單，禁止字串執行與任意檔案讀取。保留版本、歷史行情快照及原五策略。變動需驗惡意輸入、截斷、雙引擎、版本重播與真實資料 scripts.verify_workshop。

M05 先讀 docs/PRICE_ACTION_SPEC.md、VERIFICATION_M05.md、STRATEGY_SPEC.md。packages/price_action 的 push 只消費當下已知資料。不得回填轉折訊號。修改必須保留公式版本、證據與失效時間，驗證標準型態、前綴、圖表重播、策略雙引擎及 scripts.verify_action。不得上傳本機型態封存或行情。

M06 先讀 docs/RESEARCH_SPEC.md、VERIFICATION_M06.md。研究只可使用凍結的訓練版本計分，禁止用初驗或保留段選參。保留失敗、取消與略過紀錄，原版本不可覆寫。變更提案、公式、引擎或資料對齊時同步版本及重現測試。單工作站只允許一個研究協調器。真實研究離線執行 scripts.verify_research，不提交本機實驗或行情。

M07 先讀 docs/VALIDATION_SPEC.md、VERIFICATION_M07.md。只用隔離合成資料做驗證回歸。禁止以正式保留行情反覆開發、透過還原備份規避使用紀錄、查看正式結果後換參重測同段或覆蓋舊證據。程式變動不得修改已凍結簽章。真實封存使用 scripts.verify_validation 唯讀核對，不提交行情或 SQLite。

M08 先讀 docs/MARKET_RULES.md、CORPORATE_ACTIONS.md、VERIFICATION_M08.md。股票依交易日及實際原價模擬，研究價與成交價分離。不可把休市當缺漏、把應收當可用資金、把 IEX 當 SIP、混合幣別或宣稱完整總報酬。保留既有股票與虛擬貨幣曝光紀錄，測試僅用隔離樣本。新日曆或規則要更新版本與手算回歸。全系統僅 RESEARCH，live=false。

M09 先讀 docs/REGIME_SPEC.md、ADVANCED_RESEARCH_SPEC.md、VERIFICATION_M09.md。Regime 只看確認資料，變更要重驗截斷、多週期、遲滯、風控及 M07。配對、因子、微結構、事件僅在可驗證的資料精度下研究，不得接單邊績效。新增資料或分析須記錄接觸區間。保留先前證據與研究，不得上傳本機行情與實驗。維持 RESEARCH，live 固定 false。

M09.1 先讀 docs/VERIFICATION_M09_1.md。回歸需同時測預設簡易與專業模式。引導任務只執行 study，不得自動解鎖正式樣本。Pages 依 docs/PAGES.md 發布網頁版與報告閱讀器，不含任何報告或本機資料。

Trading 1 限 trading/spot。先讀 docs/TRADING.md、SECURITY.md、VERIFICATION_TRADING.md。公開 Pages 限研究。開發與 CI 禁止使用帳戶或送出真實委託，簽名測試僅限隔離替身。保留研究簽章、提名與使用紀錄。禁止提交 local/、授權碼、帳戶或憑證。

## Scanner 1 · 2026-12-23 台灣
scan/market 接續 trading/spot f82dbfa。操作與驗收見 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md、ADR 0013。Pages 根頁 #scan 與工作站共用唯讀條件及事件回測。保持前景監控、私有版本與交易隔離。發布時先核對兩平台 CI 和同 SHA 的 quantlab-pages 產物。

## Scanner 2 · 2026-12-23 台灣
基準 273b99c。參閱 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md 及 ADR 0014。跨週期與型態的運算限 packages/scan_rules.py 與掃描入口。先驗兩組範例、保存與重播，再核對同 SHA 的跨平台驗收及公開產物。

## Scanner 3 · 2026-12-23 台灣
scan/market 由 45937f5 接續，平台 v0.9.1。首頁直接選全部符合或任一符合並新增條件。新增趨勢線、支撐壓力、VWMA、CMO、ER、Vortex 和 12 種 K 線型態。見 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md。沿用掃描專用擴充與交易隔離，保留既有範本序號和快照。發布核對 release.json 與同版兩平台 Actions。

## Scanner 3 · 智慧市場雷達 · 2026-12-24 台灣
scan/market 從已發布的 00b4427 接續（含 45937f5），工作站 v0.9.1。#scan 首頁有市場雷達、策略觀察、交易管理和績效分析。預警獨立於回測，保留原 27 策略、跨週期與 23 種 K 棒。公開版無交易後端，私人帳本新增每日虧損鎖、單筆本金預算與曝險限制。見 docs/RADAR.md、docs/VERIFICATION_SCANNER.md。
跨平台測試使用隔離帳本，禁止向交易所送單。保留原帳本識別與安全閘門。Pages 僅發布同一 SHA 經雙平台驗收及公開檔案檢查的產物。

## 特殊策略實驗室 · 2026-12-24
見 docs/LAB.md。回歸保留原掃描器和 M07 隔離，歷史規格不得回填，私人工作站只用離線包。

## 2026-12-27 · Lab 2 自由組合

scan/market 從 f11e09a 接續，平台 v0.9.1。#lab 單邊榜的「條件範本」可自由切換 7 個原生週期、巢狀 AND／OR、先篩選或先排名。保留純排名、簡易七指標、逐倉保護與原行情包。計算共用 packages/lab_signals.py 和 scan_rules.py，私有工作站與 Pages 保持交易隔離。見 docs/LAB.md、docs/VERIFICATION_LAB.md 的 5 組真實研究及 744 項對照。發布需同 SHA 的雙平台與 Pages 產物，正式版以 release.json 為準。未驗 iPhone 真機。
