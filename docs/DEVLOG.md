# 實驗室 · 複合條件與逐倉金額

scan/market 從 3f7bdfa 接續。單邊排行榜提供 AND／OR 與新增指標條件，停損、停利可分別選擇固定 USDT 或價格百分比，停利保留 R。金額按實際開倉數量計算毛損益。見 docs/LAB.md 和 docs/VERIFICATION_LAB.md。純研究，不接交易帳戶。

# 特殊策略實驗室 · 分倉與 RSI · 2026-12-24 台灣

scan/market 從 2d23a3b 接續。#lab 的單邊漲跌榜新增「前 10 全開」「只空 RSI 超買」，可設定每倉比例、逐倉停損停利與停損後再次檢查。原設定預設關閉新規則。詳見 docs/LAB.md、docs/VERIFICATION_LAB.md。歷史模擬限定，未接交易服務。

# 特殊策略實驗室 · Lab 1 · 2026-12-24 台灣

scan/market 由 03a327a 接續。平台 v0.9.1，#lab 與市場掃描器並列。14 個研究範本、整點多空模擬、費率對沖及本機批次比較。Pages 可直接讀公開資料，私人工作站離線匯入。詳見 docs/LAB.md 與 docs/VERIFICATION_LAB.md。有限樣本與簡化規格，禁止接真實帳戶，保留舊簽章和 M07 封存區間。公告以同 SHA 的 Actions 與線上 release.json 為準。

# 2026-12-22（台灣）QuantLab M00 · v0.0.1
從 main 29c574c 建立 m00/workstation。本機總覽可執行 DuckDB / Parquet 儲存檢查及查看 SQLite 工作。八個中心標記未開放能力。apps/api、apps/web、packages/data、station.py、scripts/、tests/ 與 CI 已建立。Linux 乾淨安裝與建置通過，pytest 8、Vitest 2、Playwright 4 通過，兩種畫面已檢視。未驗證 Windows 桌面與 iPhone 實機。額外費用 NT$0。無市場資料、無送單、無部署。M01 尚未開發。
首輪 Windows CI 發現命令列萬用字元不相容。改用目錄後重跑跨平台驗收。

# 2026-12-22（台灣）QuantLab M01 · v0.1.0
基準 m00/workstation 9291cfe，候選 m01/market-data。市場中心可同步現貨商品、管理自選、下載六週期、取消續傳、增量更新、匯入有權 CSV/Parquet、查詢、匯出與核對 QA。apps/api/market.py、transfers.py、packages/data、apps/web/src/MarketCenter.tsx。SQLite v1→2 保留原工作。真實驗收主樣本 5,856 筆，另測微秒與月封存。乾淨回歸 34 項通過。完整數字、限制、來源及 CI 索引見 VERIFICATION_M01.md。額外 NT$0。未交易、未部署、未進入 M02。

# 2026-12-22（台灣）QuantLab M02 · v0.2.0
m01/market-data fac984e → m02/chart-features。Lightweight Charts 六週期 K 線與量、指標副圖、配置及觸控操作，後端 35 項指標、收盤對齊與快取。保留 M01 schema。乾淨回歸 86 項通過。Binance 90,768 根跨 API 一致，另驗 366 日與 600 點跨週期。12 項首取 739.95 ms、快取中位 77.62 ms。重現與 CI 索引見 VERIFICATION_M02.md。手機為 Chromium 模擬。Volume Profile 缺逐筆資料維持禁用。NT$0，未部署或交易，未進入 M03。

# 2026-12-22（台灣）QuantLab M03 · v0.3.0
基準 m02/chart-features db5d7f1，候選 m03/backtest。完成 packages/backtest 雙層模擬、五個驗證策略、撮合與帳本、績效分析、背景任務、歷史重跑、回測圖表與匯出。乾淨回歸 108 項通過。BTC、ETH 2024 年 1 月共 20 組真實行情雙引擎對照一致。明細與限制見 VERIFICATION_M03.md。手機為模擬。未部署、未接實盤、未進入 M04。額外 NT$0。

# 2026-12-22（台灣）QuantLab M04 · v0.4.0
m03/backtest f1da96d → m04/workshop。策略工坊支援 16 個研究範本、35 個指標、封閉 AST、收盤對齊、持倉與頻率風控、收藏、版本、JSON、訊號診斷及最多四筆同快照比較。新增 packages/strategy、apps/api/strategies.py、Workshop.tsx 與 RuleEditor.tsx，沿用回測中心。乾淨安裝 147 項通過，BTCUSDT、ETHUSDT 64 組雙引擎一致，原五種 20 組對照 M03，另重播兩筆舊報表。1m 事件式中位 379.9 ms，向量 206.1 ms。詳見 VERIFICATION_M04.md 與對應提交 Actions。手機為 Chromium 模擬，未驗實機。NT$0，未部署、未連交易帳戶。停在 M04。

# 2026-12-22（台灣）QuantLab M05 · v0.5.0
m04/workshop b877c62 → m05/price-action。新增 packages/price_action，技術圖表可查 53 個事件或狀態、九圖層及重播。策略工坊可用 PA 及 25 項數值，八個新範本接入 M03 雙引擎，保存型態證據。隔離建置後 180 項回歸通過。90,768 根、137,760 筆重疊型態事件、96 組雙引擎一致。分鐘線新增範本事件式中位 1,540 ms，向量 1,495.2 ms。M03、M04 舊報表三筆重播一致。詳見 VERIFICATION_M05.md、PRICE_ACTION_SPEC.md 與同 SHA Actions。未驗證 iPhone 實機與 Safari。未部署、未交易，NT$0。停在 M05。

# 2026-12-22（台灣）QuantLab M06 · v0.6.0
從 m05/price-action ddce508 建立 m06/research。加入研究精靈、條件式參數、Grid、Random、離散 TPE、九目標、持久佇列、資源限制、複驗、圖表與匯出。保留舊策略、資料與回測。新增 psutil 及 SQLite 兩表。修正取消與寫入競爭、手機圖表高度和測試欄位順序。
兩市場兩年 1h、1d 及兩個月 1m 共 209,350 根。五筆研究 680 次，18 次事件複驗，重跑一致。乾淨回歸 204 項與 M05 96 組通過。限制與量測詳見 VERIFICATION_M06.md，跨平台以同 SHA CI 為準。研究候選未合併、未部署，NT$0。未驗實機，未啟動 M07。

# 2026-12-23（台灣）QuantLab M07 · v0.7.0
m07/validation 延續 547e8ad。加入預登記、統計、時間窗口、保留資料使用紀錄、證據中心及報告。f4af820 固定兩個候選和門檻。BTC、ETH 分別分析 250 個日線設定。兩案 PBO 80%、70%，DSR 88.71%、43.85%，OOS 淨報酬 −1.98%、−4.59%，均淘汰。各解鎖 OOS 及最終段一次。M06 曾做行情 QA，保留污染警示。未調整門檻。
修正審查測試情境名稱與窄版曲線。乾淨隔離回歸 218 項，CI 以候選 SHA 為準。未驗證 iPhone、Safari 及實體 Windows。工程細節與限制見 VERIFICATION_M07.md。未部署、無帳戶與 M08，NT$0。

# 2026-12-23（台灣）QuantLab M08 · v0.8.0
基準 m07/validation c408b2f，候選 m08/markets。新增 packages/equity、apps/api/equities.py、Equity.tsx，接通圖表、策略、雙層回測、研究和驗證。同步 13,531 檔，四項真實股票與 ETF 樣本共 974 日線，96 組雙層一致，另四組 2024 虛擬貨幣一致。手算與交易區間檢查修正了台股每日最低價變數覆蓋。保留兩筆 M07 淘汰證據，股票研究八次無可晉級候選。乾淨本機 235 項通過。真實 IEX、US ETF、完整總報酬及 iPhone 實機未驗。未部署，無新費用或交易。驗收及 Actions 查詢見 VERIFICATION_M08.md。

# 2026-12-23（台灣）QuantLab M09 · v0.9.0
m08/markets a14deda → m09/regimes。市場狀態頁接通確認時序、方向績效、配對、有限集合因子、申報與微結構。Regime 白名單、風控與三個 State 策略經原引擎。36 定義中 27 可回測、9 僅訊號。保留歷史證據，257 項本機通過、162 組事件與向量一致、96 組舊股票結果核對一致。兩項股票研究交易不足，BTC 研究僅開發分析。時間單位、欄位衝突、精度、樣本與統計限制詳見 VERIFICATION_M09.md。GitHub 以同提交 Actions 結論為準。Notion 無對應頁面。未部署、未交易、未開始 M10，額外費用 NT$0。

## 2026-12-23（台灣）QuantLab M09.1 · v0.9.1
從 ec30daf 分支接續，重整手機入口並串接既有研究與驗證。兩種尺寸實測選擇、下載、研究、存檔、自訂及回測。修正動量短週期重複、手機按鈕位置與未開放標示。初驗正報酬仍判淘汰。原始工作站與備份比對一致。Pages 採子路徑讀檔，完整結果見 VERIFICATION_M09_1.md。沒有額外費用或送單。
第二輪回歸另修正統計驗證歷史回應覆蓋新表單，保留首輪與次輪失敗紀錄。

## 2026-12-23 · Pages v0.9.1
根頁更新為四入口網頁版，支援現貨圖表、27 個策略、瀏覽器事件式回測和裝置內保存。保留 m03/ 與 m09-1/。GitHub Actions 建置及部署說明見 docs/PAGES.md。工作站維持 RESEARCH、live=false。
Windows 舊市場狀態驗收兩次逾時，修正工作站每個日分區重建 DuckDB 連線的成本。19 個行情測試及原雙尺寸案例通過。保留原版本凍結證據，詳見 docs/PAGES.md。

# 2026-12-23（台灣）Trading 1
由 41b9974 建立 trading/spot。簡易交易管理與專業交易中心接入 apps/api/trading。研究版本不變。獨立交易 SQLite、公開行情模擬、專戶簽名、提名與授權、斷線查單及停止。公開與測試網各 999 根已收盤分鐘線，兩次隔離模擬均完成買賣。Linux 本機 254 Python、5 Vitest、26 E2E 通過，見 docs/VERIFICATION_TRADING.md。無實盤送單、無帳戶、無付費服務。Pages 維持公開研究站，交易只供本機使用。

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
