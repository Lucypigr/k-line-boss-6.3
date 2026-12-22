# QuantLab M02 · v0.2.0
2026-12-22 台灣。m01/market-data fac984e → m02/chart-features。git log -1 核對提交並對照 Actions。保留 M01 的 local/ 與 schema 2，停機備份後按 README 重跑安裝。127.0.0.1:8765 → 現貨歷史資料 → 下載 → 開啟技術圖表；已有資料直接選技術圖表。
apps/api/chart.py 與 packages/indicators 為計算入口，apps/web/src/Charts.tsx、Plot.tsx 管視圖。docs/TESTING.md 回歸 86 項通過，真實資料另跑 python -m scripts.verify_chart，樣本與限制見 docs/VERIFICATION_M02.md。先前驗收保留在 docs/VERIFICATION_M01.md。
iPhone 實機與 Safari 待驗。逐筆成交資料缺席，禁止以 OHLCV 代替 Volume Profile。未部署、未合併。RESEARCH，live=false。停在 M02，待使用者下一階段指示。
