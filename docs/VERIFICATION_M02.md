# QuantLab v0.2.0 · M02 驗收
2026-12-22（台灣）。m02/chart-features，基準 m01/market-data fac984ec7796ee85d296c1d4ab34e8ec22e6cae9。未合併、未部署，無交易或付費服務。

## 重現真實資料
在獨立空白資料目錄依 README 啟動 M01 相容的工作站，選 Binance 現貨，每列各下載一次（UTC 含首尾）。若有舊分區可勾選重新下載。以官方 [月封存](https://data.binance.vision/?prefix=data/spot/monthly/klines/) 及 CHECKSUM 驗證，來源限制見 [M01](DATA_SOURCES.md)。停止工作站，在同一環境啟用 venv，執行 `python -m scripts.verify_chart`。額外日期會改變預期筆數。下表是目錄列出的標準化資料容量，不含原始 ZIP、舊版及索引。

|商品|週期|2024 UTC|根數|bytes|缺漏|
|---|---|---|---:|---:|---:|
|BTCUSDT|1m|01-01 至 01-31|44640|1722036|0|
|ETHUSDT|1m|01-01 至 01-31|44640|1572881|0|
|BTCUSDT|1h|01-01 至 01-31|744|85545|0|
|ETHUSDT|1h|01-01 至 01-31|744|83743|0|
|BTCUSDT|1d|01-01 至 12-31|366|501054|0|

M01 bars 與圖表 series 分頁共 48 頁，90,768 根開盤時間及 OHLCV 逐根一致。另用全年日線比對 200 日均線，首個有效值 59653.782，年底 71526.9837。最後 600 個分鐘點比對獨立小時序列的 EMA 100，全部只取已結束的小時。真實介面檢視 BTCUSDT 1h 及 ETHUSDT 15m（由 1m 聚合為 2976 根），Chromium 1440×900 與 390×844，無水平溢出。未測 iPhone 實機或 Safari。

## 效能
Linux Python 3.12，FastAPI TestClient，計入本機讀取、計算、序列化與回應解析，不含網路與繪圖。BTCUSDT 44,640 根分鐘線，輸出末 600 根，前 12 項預設指標首次 739.95 ms。後續五次 141.13、81.22、69.47、77.62、63.55 ms，中位數 77.62 ms。前 12 項已快取下，分三批取 35 項共 774.28 ms，每項均有完整有效輸出。600 點跨週期請求 25.19 ms。這是單次環境觀測，非吞吐或裝置幀率保證。

## 回歸與界線
乾淨副本依 TESTING.md 安裝，pip check、Ruff、Biome、TypeScript 與 Vite 建置通過。pytest 71、Vitest 5、Playwright 10（桌機與觸控模擬各 5），合計 86 通過、0 失敗、0 跳過，含原 34 項。Starlette 提示 TestClient 的 httpx 介面將棄用，Vite 忽略 lucide-react 的 use client 指令。跨平台請核對 [Actions](https://github.com/Lucypigr/k-line-boss-6.3/actions/workflows/ci.yml?query=branch%3Am02%2Fchart-features) 相同 SHA 的 verify 兩個工作。
- tests/test_indicators.py 與 test_chart.py 驗證參考公式、前綴不變、缺值與常數、異常及未收盤資料、暖機、多週期、版本和參數快取。詳見 [預設契約](INDICATORS.md)。Ichimoku 雲延後，pastClose 只比較歷史，不把未來收盤寫回過去。
- tests/chart.spec.ts 驗證翻頁、十字線、拖曳、滾輪、雙指縮放、換週期、搜尋、增刪、隱藏、改色、儲存與 N/A。CI 使用合成資料，未上傳本機行情。
- 配置僅存同瀏覽器同源，最多 16 項。僅支援足夠細且連續的已收盤資料。Volume Profile 缺逐筆價量，禁用且不計入 35 種。公式版本 2.0.0。未做 M03。
