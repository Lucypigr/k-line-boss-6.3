# QuantLab M03 · v0.3.0
2026-12-22 台灣。基準 m02/chart-features db5d7f1，候選 m03/backtest。git log -1 對照 GitHub Actions。停機備份 local/，依 README 重跑安裝。工作站 → 回測中心 → 事件式 → 執行回測。先由市場中心準備合法行情。
packages/backtest 管模型與統計，apps/api/backtest.py 管背景執行、歷史與輸出。apps/web/src/Backtest.tsx 共用 Plot.tsx。保留 SQLite v2、runs 表、local/runs 及 manifest 舊分區。依 docs/TESTING.md 乾淨回歸 108 項通過。python -m scripts.verify_backtest 對照 20 組真實樣本，見 docs/VERIFICATION_M03.md、BACKTEST.md。
單商品現貨 Long-only；無逐筆成交路徑。手機為 Chromium 觸控模擬，Safari 和實機待驗。未合併、未部署。RESEARCH，live=false，無帳戶或下單。停在 M03，不啟動 M04。
