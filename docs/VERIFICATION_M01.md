# M01 · v0.1.0 · 2026-12-22（台灣）
m01/market-data 從 m00/workstation 的 9291cfe5b919479aa88a6b1049adb805026c8789 建立。驗證命令見 TESTING.md。遠端結果以[本分支 Actions](https://github.com/Lucypigr/k-line-boss-6.3/actions?query=branch%3Am01%2Fmarket-data) 對應提交為準。

## 真實來源
執行 python -m scripts.verify_spot，經實際 HTTP、FastAPI TestClient、SQLite、DuckDB 與 Parquet。Binance 公開 exchangeInfo 有 3,733 筆允許現貨的商品記錄，含不同狀態，並非全部都能交易或擁有連續歷史。從 data.binance.vision 下載 ZIP 與 .CHECKSUM，驗證後寫入。未送單、未使用私鑰、未購買服務。

2024-01-01 至 01-02 UTC（含），毫秒格式。先下載一天，再延長到第二天，再重送原期間。下列為單次牆鐘秒數，含網路、解析、分區寫入及工作狀態查詢。

|交易對|週期|筆數|Parquet bytes|首日|增量|重跑|
|---|---|---:|---:|---:|---:|---:|
|BTCUSDT|1m|2880|110987|1.120|0.838|0.016|
|BTCUSDT|1h|48|5573|0.894|0.692|0.011|
|ETHUSDT|1m|2880|102182|0.730|0.797|0.011|
|ETHUSDT|1h|48|5425|1.173|1.056|0.011|

8 個日檔，原始 ZIP 280,046 bytes，Parquet 224,167 bytes，不含 SQLite 及檔案系統開銷。5,856 根，四組覆蓋缺漏 0。增量每組只取 1 天，重跑各略過 2 天。分鐘聚合與官方小時逐列相等，共 96 根。BTCUSDT 1m API 查 2,880 筆含 JSON 解碼 0.063 秒。CSV 2,880 筆與 Parquet 1,440 筆各匯入兩次，第二次版本未變，回讀一致。測量為 Linux x86_64 AMD EPYC 9V74 共享環境的短樣本，不推論長期或手機吞吐。

2025-01-01 BTCUSDT 微秒日檔 1m、5m、15m、1h、4h、1d 全部成功，1,855 筆，完整分組比對無差異。另驗證 ETHUSDT 2024-02 月檔 1h，閏月 29 日、696 筆，1 個官方 ZIP，Parquet 78,401 bytes，1.633 秒。月檔 SHA-256 為 f080ff288b2f7e85e78c5370a8a3258b93f85531ff96b4131c1b7889649a8ba4。以上分開計算，未把暫存匯入副本當新行情。

## 離線回歸與操作
Python 3.12.14、Node 24.22.3、Chromium 156。Git index 乾淨副本重建 venv、pip install/check、npm ci、Ruff、Biome、TypeScript、Vite 通過。JS gzip 81.50 kB。pytest 26/26、Vitest 2/2、Playwright 6/6，退出 0，無跳過。包括 M00 舊工作保留及啟停、LIVE 關閉、空檔與授權拒絕、錯時區及精度、未收盤、OHLCV、重複衝突、日聚合、版本回讀、429、校驗失敗、取消與中斷復原。舊測試中版本號與 CRYPTO 狀態依 M01 契約更新，台美股保持未啟用。
獨立實際瀏覽器路徑為總覽 → 虛擬貨幣 → 同步商品 → 搜尋與自選 → 指定日期與週期 → 取消 → 續傳 → 目錄、版本與預覽。桌面 1440×900 BTCUSDT 1m 2,880 筆，手機 390×844 觸控模擬 ETHUSDT 1h 48 筆，已檢視截圖。頁面無橫向溢出，內表可水平滑動。CI 的上傳與匯出採隔離合成 fixture。

首輪標頭空檔觸發 KeyError，補零筆統計。實際手機操作曾選到較早的續傳，改為標記商品、週期及過濾被取代的工作；重新驗證正確序列。乾淨測試遇到先前報告尚在畫面的時序問題，改為等待指定商品與日期的報告才展開，整套重測通過。Starlette 的 httpx 測試客戶端棄用與 Lucide 模組指令仍有非阻斷提示。
未驗證 iPhone 實機、所有商品及歷史區間。未核實使用者私人檔案的法律權利，依明確聲明與授權依據記錄。未公開部署、未實作 M02。

## 核對日檔
順序為商品、週期、UTC 日起點（秒）、筆數、Parquet bytes、原始 SHA-256、標準化 SHA-256。演算法見 ARCHITECTURE.md。

```text
BTCUSDT 1m 1704067200 1440 54092 4ec2915e610ab4e9a4d5e86a5ada1c15bbf6b5db343cdb385681d6ac97166a4e 4e6e8ea296debd04f686ae0fed5fbe0b390efdcead0632344768636d1037cd2d
BTCUSDT 1m 1704153600 1440 56895 a62e80cef21a363510afbdd3c0f4e2cedf2ba08546969b5f1e39abb30152e26f 55985b95ba18b97900e249777f4b21c854edceed9398b81cded42dc7a1a6f826
BTCUSDT 1h 1704067200 24 2783 2ec7867e1dc5454505b39898a15a06bad23142114ea917f87ef013b58867969a 65c3730f2194ec815644d7b19db4f574503a9124e0c338f5259c7686b095e865
BTCUSDT 1h 1704153600 24 2790 2ee65c1672836b8a2ce2531e646b59a82ea5e3e7be105d622e7f92e128df2ea7 e7f2a105cb52563a97cefc463e0bad8cf308e52b37949243d3239ed1e1bdeb91
ETHUSDT 1m 1704067200 1440 50165 8b5716ee42cb2d236ec7be41a1ae264f61395b4c04b476a55aa2aacc24f086ed 8ea417e3ab8834ee02ad5fb2b23a190d7073dca24b23cb84406e92f8b1d9579a
ETHUSDT 1m 1704153600 1440 52017 29393c1435ebad55bc01ea4e33577bb0f0d1b919fb9c64ca495422fb38f8738e edb7524ae941231c4ac15fed4d5c2b397a019280a9408b66a64b33faac76a1d5
ETHUSDT 1h 1704067200 24 2704 f95f9e607758bee89df105daf55125ba404ac7aaa3e2f7a7d48d83a9932d8891 bf4d9924a827773480efc4f512e566a0b471b63d8f8d6cdeccb12ebf9f4bddbe
ETHUSDT 1h 1704153600 24 2721 ae43494e944297fcd7d16b6b2b3fb36c9c3a2ff4e5740c033cc2e19fc5874e6c 864d24d3cba3e371165f6518b8b08cd35a785b50a5cff0a1e7e795fcce84f406
```
