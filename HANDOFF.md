# QuantLab M06 · v0.6.0
2026-12-22 台灣。候選 m06/research 自 m05/price-action ddce508 延續。提交和 CI 以 git log -1 和同 SHA 的 GitHub Actions 為準。未合併、未部署。研究中心 → 新增研究 → 選市場、範本或版本 → 設定參數、切割與成本 → 設預算入列。試驗編號可查事件複驗與另存候選。

先備份 local/，保留 jobs.sqlite、raw、normalized、runs。按 README 更新依賴。apps/api/experiments.py 管理 SQLite 與程序，packages/research 負責搜尋、快取及評分，apps/web/src/Research.tsx 為入口。詳細結果見 docs/VERIFICATION_M06.md，契約見 docs/RESEARCH_SPEC.md。乾淨回歸 204 項通過，五筆研究 680 次、18 次事件複驗，24 策略原 96 組結果一致。驗收副本已核對重啟與時間限制。保留期間禁止用於搜尋。待實體裝置驗證，未啟動 M07 或實盤。

# QuantLab M05 · v0.5.0
2026-12-22 台灣。候選 m05/price-action，基準 m04/workshop b877c62。對照 git log -1 與 GitHub Actions。停機備份 local/，依 README 安裝。技術圖表 → 價格行為 → 搜尋與重播 → 型態證據。策略工坊 → 價格行為 → 選範本或進階 PA → 一鍵回測。保留歷史分區、資料庫與 runs 內的證據封存。

packages/price_action 是唯一辨識核心，packages/strategy/evaluate.py 對齊收盤訊號，apps/api/chart.py、backtest.py 提供圖表及下載。React Action、Charts、Plot 和 RuleEditor 消費同一登錄表。規則詳見 docs/PRICE_ACTION_SPEC.md。乾淨回歸 180 項通過，python -m scripts.verify_action 核對 90,768 根、96 組雙引擎，詳見 docs/VERIFICATION_M05.md。型態為研究定義，不提供獲利承諾。

後續核對候選 SHA 的 Actions，實體 iPhone、Safari 尚待實測。無人工標註的真實辨識準確率。維持 RESEARCH，live=false。未合併、未部署。停在 M05，不啟動 M06 或實盤。
