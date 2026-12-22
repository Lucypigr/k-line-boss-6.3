# 2026-12-22（台灣）QuantLab M00 · v0.0.1
從 main 29c574c 建立 m00/workstation。本機總覽可執行 DuckDB / Parquet 儲存檢查及查看 SQLite 工作。八個中心標記未開放能力。apps/api、apps/web、packages/data、station.py、scripts/、tests/ 與 CI 已建立。Linux 乾淨安裝與建置通過，pytest 8、Vitest 2、Playwright 4 通過，兩種畫面已檢視。未驗證 Windows 桌面與 iPhone 實機。額外費用 NT$0。無市場資料、無送單、無部署。M01 尚未開發。
首輪 Windows CI 發現命令列萬用字元不相容。改用目錄後重跑跨平台驗收。

# 2026-12-22（台灣）QuantLab M01 · v0.1.0
基準 m00/workstation 9291cfe，候選 m01/market-data。市場中心可同步現貨商品、管理自選、下載六週期、取消續傳、增量更新、匯入有權 CSV/Parquet、查詢、匯出與核對 QA。apps/api/market.py、transfers.py、packages/data、apps/web/src/MarketCenter.tsx。SQLite v1→2 保留原工作。真實驗收主樣本 5,856 筆，另測微秒與月封存。乾淨回歸 34 項通過。完整數字、限制、來源及 CI 索引見 VERIFICATION_M01.md。額外 NT$0。未交易、未部署、未進入 M02。
