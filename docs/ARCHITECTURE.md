# ADR 0001 · 單機研究基線
2026-12-22 採用企劃預設的 Python 3.12、FastAPI、Pydantic、React、TypeScript、Vite、DuckDB 與 Parquet。station.py 在遷移前先獨占 127.0.0.1:8765。FastAPI 同源提供編譯後的 apps/web/dist 與 API。以 .ready / .stop 做本機程序間控制，不提供 HTTP 關機路由。單一程序、單一資料根，禁止多 worker 共寫。

GET /api/health 驗證 jobs 可讀並回傳版本。GET /api/version、/api/capabilities、/api/jobs 分別回傳版本、能力與最近 20 筆工作。POST /api/jobs/storage-check 需要 X-QuantLab 值 research，回傳 202 與 id。單一工作限制由 SQLite 部分唯一索引保證，重入 409。佇列不可用回 503。以 FastAPI BackgroundTasks 處理短診斷，介面提交後讀取結果，工作進行時每 750ms 再查。沒有持續行情，暫無串流需求。

local/jobs.sqlite 使用 PRAGMA user_version，v0→1 建立 jobs(id,created UTC,status,error)。queued → running → done/failed。重啟把未完成工作記為 interrupted，不重複執行。未知新版拒絕開啟。後續遷移須先停止服務、離線備份整個資料根，再以有序交易升版。回復時保留失敗副本，切回對應程式與備份資料根，不做破壞性降版。
