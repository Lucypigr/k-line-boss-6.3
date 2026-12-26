# 實驗室 · 複合條件與逐倉金額

scan/market 從 3f7bdfa 接續。單邊排行榜提供 AND／OR 與新增指標條件，停損、停利可分別選擇固定 USDT 或價格百分比，停利保留 R。金額按實際開倉數量計算毛損益。見 docs/LAB.md 和 docs/VERIFICATION_LAB.md。純研究，不接交易帳戶。

# 特殊策略實驗室 · 分倉與 RSI · 2026-12-24 台灣

scan/market 從 2d23a3b 接續。#lab 的單邊漲跌榜新增「前 10 全開」「只空 RSI 超買」，可設定每倉比例、逐倉停損停利與停損後再次檢查。原設定預設關閉新規則。詳見 docs/LAB.md、docs/VERIFICATION_LAB.md。歷史模擬限定，未接交易服務。

# 特殊策略實驗室 · Lab 1 · 2026-12-24 台灣

scan/market 由 03a327a 接續。平台 v0.9.1，#lab 與市場掃描器並列。14 個研究範本、整點多空模擬、費率對沖及本機批次比較。Pages 可直接讀公開資料，私人工作站離線匯入。詳見 docs/LAB.md 與 docs/VERIFICATION_LAB.md。有限樣本與簡化規格，禁止接真實帳戶，保留舊簽章和 M07 封存區間。公告以同 SHA 的 Actions 與線上 release.json 為準。

# Scanner 3 · 智慧市場雷達 · 2026-12-24 台灣
scan/market 從已發布的 00b4427 接續（含 45937f5），工作站 v0.9.1。#scan 首頁有市場雷達、策略觀察、交易管理和績效分析。預警獨立於回測，保留原 27 策略、跨週期與 23 種 K 棒。公開版無交易後端，私人帳本新增每日虧損鎖、單筆本金預算與曝險限制。見 docs/RADAR.md、docs/VERIFICATION_SCANNER.md。

# Scanner 3 · 2026-12-23 台灣
scan/market 由 45937f5 接續，平台 v0.9.1。首頁直接選全部符合或任一符合並新增條件。新增趨勢線、支撐壓力、VWMA、CMO、ER、Vortex 和 12 種 K 線型態。見 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md。沿用掃描專用擴充與交易隔離，保留既有範本序號和快照。發布核對 release.json 與同版兩平台 Actions。

# Scanner 2 · 2026-12-23 台灣

scan/market 接續 273b99c，平台 v0.9.1。從 #scan 進入，選「四小時均線金叉與十五分吞噬」→ 開始掃描 → K 線與證據 → 整體訊號 → 儲存條件與行情快照。見 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md、ADR 0014。以正式 release.json 找同 SHA Actions，勿混用舊 Worker。保留原交易、研究簽章及股票日曆限制。

# Scanner 1 · 2026-12-23 台灣
從 trading/spot f82dbfa 接續到 scan/market。研究平台仍為 v0.9.1。先讀 docs/SCANNER.md 與 docs/VERIFICATION_SCANNER.md。簡易或專業模式 → 市場掃描器 → 選條件 → 開始掃描 → K 線與證據／一鍵回測。Pages 使用 #scan；正式版本核對 release.json 與同 SHA Actions。交易功能只留原工作站。後續請保留既有簽章與曝光紀錄，股票新日期須先擴充規則日曆。

# Trading 1 · 2026-12-23 台灣
trading/spot 從 m09.1/workstation 41b9974 延續。研究平台版本維持 v0.9.1，保留 M07 驗證簽章、main 和 Pages。依 README 備份安裝後開啟交易管理 → PAPER → 連接並核對 → 開始模擬。程式在 apps/api/trading 及 apps/web/src/Trading.tsx。核對同 SHA Actions 及 docs/VERIFICATION_TRADING.md。簽名交易環境尚待使用者設定及自行核帳，先讀 docs/TRADING.md。不要在開發與 CI 啟用帳戶。

# QuantLab M09.1 · v0.9.1
2026-12-23 台灣。m09.1/workstation 自 m09/regimes ec30daf。請以本分支 HEAD 及同 SHA 的 M09.1 Actions 為準。啟動前停機備份 local/，依 README 更新。簡易市場分析 → 選擇策略 → 一鍵研究 → 詳細研究證據 → 儲存策略。專業模式可直達對應紀錄。見 docs/VERIFICATION_M09_1.md、ADR 0011。

核心為 Simple.tsx、guide.ts、apps/api/guided.py 與 experiments.py。只新增 guided 對照表。不得重新開啟 M07 已用期間。不要把 Pages 靜態報告頁當成本機資料庫。請保留 gh-pages 既有根頁與 main。未測實體 iPhone，無外網後端。停止於 M09.1，未啟動 M10。

# QuantLab M09 · v0.9.0
2026-12-23 台灣。m09/regimes 自 m08/markets a14deda。以 git log -1 與同 SHA Actions 核對版本。升級前停機備份 local/，依 README 重裝鎖定依賴。從市場狀態選日期與同市場商品，工坊進階條件選 Regime，研究中心可選三個 State 範本。核心 packages/advanced、apps/api/advanced.py、apps/web/src/Advanced.tsx。詳見 docs/REGIME_SPEC.md、ADVANCED_RESEARCH_SPEC.md、VERIFICATION_M09.md。乾淨回歸 257 項，162 組雙模式一致。

本機研究 #8–10，證據 #4 僅開發期。保留 #1–3。2024 現貨、2024 年 1 月合約樣本及 2025 股票均已查看。不得重標未用，禁止消耗原 M07 區間。未具備全市場母體、完整公告、逐秒發布、雙腿或合約帳本、iPhone 實機證據。僅研究，無 M10。

# QuantLab M08 · v0.8.0
2026-12-23 台灣。m08/markets 自 m07/validation c408b2f。候選提交以 git log -1 和同一 SHA Actions 為準。先停機備份整個 local/，再依 README 更新。市場中心 → 台股或美股 → 同步主檔 → 搜尋及下載 → 圖表。股票資料、事件與交易規則在 packages/equity，入口 apps/api/equities.py、apps/web/src/Equity.tsx。見 docs/VERIFICATION_M08.md、MARKET_RULES.md、CORPORATE_ACTIONS.md。235 項本機通過。工作站股票 974 根、研究 #6、#7、證據 #3 僅開發期。M07 #1、#2 原樣保留，兩商品 2025 第四季與 M08 四檔 2025 全年均已查看。禁止將舊資料重新標為未使用。舊版驗證會核對程式簽章，不可覆寫。

尚缺真實 IEX 與美股 ETF、完整歷史公司行為及歷史母體、iPhone 實機。未啟用盤外、零股、當沖或實盤。無 M09。

# QuantLab M07 · v0.7.0
2026-12-23（台灣），m07/validation 自 m06/research 547e8ad。預登記提交 f4af820，最後候選以 git log -1 和同 SHA 的 GitHub Actions 為準。研究中心 → 統計驗證 → 證據紀錄。apps/api/evidence.py、packages/validation、apps/web/src/Evidence.tsx。研究與舊版本保留，先停機備份 local/，依 README 安裝。

M06 研究 1，BTCUSDT #413 及 ETHUSDT #22 均淘汰。2025-10-01 至 12-31 兩商品均已解鎖，禁止以新版本再稱未使用。保留資料庫、原始分區、登記及報告。使用 python -m scripts.verify_validation 1 2 只讀核對本工作站的兩筆封存。新工作站不附本機行情與實驗。詳見 docs/VALIDATION_SPEC.md、docs/VERIFICATION_M07.md。218 項回歸，實體裝置待驗。後續若做新驗證需另取未接觸的區間。無 M08、實盤或部署。

# QuantLab M06 · v0.6.0
2026-12-22 台灣。候選 m06/research 自 m05/price-action ddce508 延續。提交和 CI 以 git log -1 和同 SHA 的 GitHub Actions 為準。未合併、未部署。研究中心 → 新增研究 → 選市場、範本或版本 → 設定參數、切割與成本 → 設預算入列。試驗編號可查事件複驗與另存候選。

先備份 local/，保留 jobs.sqlite、raw、normalized、runs。按 README 更新依賴。apps/api/experiments.py 管理 SQLite 與程序，packages/research 負責搜尋、快取及評分，apps/web/src/Research.tsx 為入口。詳細結果見 docs/VERIFICATION_M06.md，契約見 docs/RESEARCH_SPEC.md。乾淨回歸 204 項通過，五筆研究 680 次、18 次事件複驗，24 策略原 96 組結果一致。驗收副本已核對重啟與時間限制。保留期間禁止用於搜尋。待實體裝置驗證，未啟動 M07 或實盤。

# QuantLab M05 · v0.5.0
2026-12-22 台灣。候選 m05/price-action，基準 m04/workshop b877c62。對照 git log -1 與 GitHub Actions。停機備份 local/，依 README 安裝。技術圖表 → 價格行為 → 搜尋與重播 → 型態證據。策略工坊 → 價格行為 → 選範本或進階 PA → 一鍵回測。保留歷史分區、資料庫與 runs 內的證據封存。

packages/price_action 是唯一辨識核心，packages/strategy/evaluate.py 對齊收盤訊號，apps/api/chart.py、backtest.py 提供圖表及下載。React Action、Charts、Plot 和 RuleEditor 消費同一登錄表。規則詳見 docs/PRICE_ACTION_SPEC.md。乾淨回歸 180 項通過，python -m scripts.verify_action 核對 90,768 根、96 組雙引擎，詳見 docs/VERIFICATION_M05.md。型態為研究定義，不提供獲利承諾。

後續核對候選 SHA 的 Actions，實體 iPhone、Safari 尚待實測。無人工標註的真實辨識準確率。維持 RESEARCH，live=false。未合併、未部署。停在 M05，不啟動 M06 或實盤。

## 2026-12-23 · Pages v0.9.1
根頁更新為四入口網頁版，支援現貨圖表、27 個策略、瀏覽器事件式回測和裝置內保存。保留 m03/ 與 m09-1/。GitHub Actions 建置及部署說明見 docs/PAGES.md。工作站維持 RESEARCH、live=false。

## 2026-12-27 · Lab 2 自由組合

scan/market 從 f11e09a 接續，平台 v0.9.1。#lab 單邊榜的「條件範本」可自由切換 7 個原生週期、巢狀 AND／OR、先篩選或先排名。保留純排名、簡易七指標、逐倉保護與原行情包。計算共用 packages/lab_signals.py 和 scan_rules.py，私有工作站與 Pages 保持交易隔離。見 docs/LAB.md、docs/VERIFICATION_LAB.md 的 5 組真實研究及 744 項對照。發布需同 SHA 的雙平台與 Pages 產物，正式版以 release.json 為準。未驗 iPhone 真機。
