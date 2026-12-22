# QuantLab M05 · v0.5.0
2026-12-22 台灣。候選 m05/price-action，基準 m04/workshop b877c62。對照 git log -1 與 GitHub Actions。停機備份 local/，依 README 安裝。技術圖表 → 價格行為 → 搜尋與重播 → 型態證據。策略工坊 → 價格行為 → 選範本或進階 PA → 一鍵回測。保留歷史分區、資料庫與 runs 內的證據封存。

packages/price_action 是唯一辨識核心，packages/strategy/evaluate.py 對齊收盤訊號，apps/api/chart.py、backtest.py 提供圖表及下載。React Action、Charts、Plot 和 RuleEditor 消費同一登錄表。規則詳見 docs/PRICE_ACTION_SPEC.md。乾淨回歸 180 項通過，python -m scripts.verify_action 核對 90,768 根、96 組雙引擎，詳見 docs/VERIFICATION_M05.md。型態為研究定義，不提供獲利承諾。

後續核對候選 SHA 的 Actions，實體 iPhone、Safari 尚待實測。無人工標註的真實辨識準確率。維持 RESEARCH，live=false。未合併、未部署。停在 M05，不啟動 M06 或實盤。
