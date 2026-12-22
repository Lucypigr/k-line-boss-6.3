# M01 資料來源與權限

2026-12-22 台灣核對。範圍為個人本機現貨研究。未購買 API、行情、主機或服務，無須帳戶或金鑰。

- [Binance Public Data 官方說明](https://github.com/binance/binance-public-data) 提供日檔與月檔、校驗、歷史修訂與 12 欄現貨 klines 規格。讀取開盤時間、OHLC、基礎資產成交量、收盤時間，原 ZIP 完整保留其餘欄位。2025-01-01 UTC 起為微秒，之前為毫秒。收盤時間應為下一週期起點前一個原生時間單位。日檔通常隔天發布，月檔於次月首個星期一提供，實際以來源為準。
- [現貨 REST 規格](https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md) 指定公開市場資料使用 https://data-api.binance.vision 。僅 GET /api/v3/exchangeInfo，權重 20，無驗證。清單同步快取五分鐘。實測公告 REQUEST_WEIGHT 每分鐘 6000，會隨來源調整。清單含停止交易商品，無法還原所有歷史下市商品。精度屬同步時快照，歷史有效日未知時留空。
- 封存根 https://data.binance.vision/data/spot/ 。每筆先取 .CHECKSUM，再讀 ZIP，檢查檔名與 SHA-256。日檔及月檔共用每 400 ms 至多一個請求的保守節流。網路錯誤、5xx、429 最多四次嘗試，延遲 1、2、4 秒並尊重 Retry-After。418 停止，過長冷卻回報限速。403/451 不繞過。404 可調整日期後續傳，月檔 404 改用日檔。
- [官網條款](https://www.binance.com/en/terms) 讀到英文版 2026-10-27 生效，§27 限定非商業個人或內部業務用途，§33.11 提醒第三方資料的準確與可用性風險。未取得轉售、公開再散布或商用授權。使用人仍須核對所在地、當時適用條款及資格；公開端點可讀不保證所有司法管轄區適用。本專案不散布原始行情。
- CSV 與 Parquet 由使用者提供，需明確授權聲明、來源代號與權利依據。系統驗證必填欄位、格式、明確同意和資料內容，無法代替人工查證文件真偽。來源以 local- 分隔，另由 GET /api/market/sources 顯示歷次授權紀錄。只匯入可信任的同一商品、同週期檔案。禁止秘密或帳戶資料。
- M01 的 24×7 規則僅適用虛擬貨幣。

## M08 股票日線

本機個人研究，不將主檔、行情、金鑰或本機資料庫加入 Git。可公開取得不表示可轉售或公開再散布，使用者仍須核對當地資格、來源條款、券商與資料權利。

- 台股以[證交所 ISIN](https://isin.twse.com.tw/isin/C_public.jsp?strMode=2) 上市及 [上櫃](https://isin.twse.com.tw/isin/C_public.jsp?strMode=4) 的股票與 ETF 分類建檔。保留 ISIN、名稱及上市日。已檢視 [TWSE OpenAPI](https://openapi.twse.com.tw/) 和 [TPEx OpenAPI](https://www.tpex.org.tw/openapi/) 當日報價及公開資訊觀測站公司資料，未混入日線歷史。正式歷史源 [STOCK_DAY](https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date=20250101&stockNo=2330&response=json) 為股，[TPEx tradingStock](https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?code=6488&date=2025/01/01&response=json) 為張，乘 1,000 仍僅張級精度。民國年加 1911。依日曆補抓缺少月份，覆蓋歷史以新版本保存。每日不足時不自行補值。
- 美國用 [Nasdaq Trader](https://www.nasdaqtrader.com/trader.aspx?id=symboldirdefs) 的 nasdaqlisted、otherlisted，按 ETF 標記與英文名稱篩選普通股，略過測試商品。這是可搜尋的當前子集，無法還原完整歷史上市母體或逐檔保證分類。SEC [EDGAR](https://www.sec.gov/edgar) 可作公司檔與申報來源，不能代替 OHLCV。
- [Alpha Vantage TIME_SERIES_DAILY](https://www.alphavantage.co/documentation/#daily) 公開 demo 只接 IBM，按原始日線處理，資料涵蓋範圍未獲認證。[使用條款](https://www.alphavantage.co/terms_of_service/) 限制另行使用。SPY 的兩個免費演示端點未提供行情。
- [Alpaca Basic](https://docs.alpaca.markets/us/docs/about-market-data-api) 只允許 data.alpaca.markets 的 stocks bars，固定 IEX、raw、1Day。IEX 單一市場成交量及價格可能不同於 SIP 全市場。日線由供應商聚合，無法分離時段逐筆資料，不模擬盤外。無真實金鑰測試，不自動切換 SIP、不建立帳戶。啟動時可用 python station.py start --iex 在本機終端隱藏輸入，或從後端程序環境 APCA_API_KEY_ID 及 APCA_API_SECRET_KEY 取得。station 啟動時自程序環境移出，不寫檔、不進前端。禁止提交 .env、在參數或日誌中貼憑證。
- 自有 CSV（UTF-8）與 Parquet 必須為單一商品未調整日線，欄名 date,open,high,low,close,volume。日期用當地 YYYY-MM-DD 或民國 YYY/MM/DD，數量為股。授權勾選與來源說明必填，系統無法代查文件真偽。同一交易所與商品的檔案共用 file 序列，請勿混合不同市場涵蓋率，重疊日新值會形成新版本。僅可匯入可信檔案。來源可用性、[規則](MARKET_RULES.md)、[公司行為](CORPORATE_ACTIONS.md) 及 [實測](VERIFICATION_M08.md) 需一併查閱。

## M09 · 免費研究樣本

- [Binance 公開資料規格](https://github.com/binance/binance-public-data) 與 [檔案根目錄](https://data.binance.vision/?prefix=data/)。packages/advanced/feeds.py 的 PATHS 固定 ZIP 相對路徑，先核對官方 .CHECKSUM，再以單一 CSV、解壓大小與格式限制處理。2024 年時間欄位毫秒或 UTC 日期字串，不能直接沿用至微秒封存。ETHUSDT spot trades 為 2024-01-01。USDⓈ-M BTCUSDT 同日 metrics、bookDepth、1m klines 及 2024-01 fundingRate，LTCUSDT 同日 bookTicker。BTC 基差另需 M01 同日 Binance 現貨 1m。僅儲存來源、版本、筆數及研究序列。報價、深度、逐筆三者的商品和精度不同。未取得的來源不補造。
- [SEC submissions](https://data.sec.gov/submissions/CIK0000051143.json) 及 [companyfacts](https://data.sec.gov/api/xbrl/companyfacts/CIK0000051143.json)。核對 CIK 51143，限 IBM 2025 的 10-Q 及 10-K。保留受理時戳、申報日、可用界線及 accession。依 [SEC API](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) 及公平使用指引低頻手動查詢。
- SQLite advanced_feeds 以類別及內容雜湊去重，查閱最新插入版本。更新失敗時顯示失敗項目，舊版本仍在。來源雜湊不證明原始資料未來不會被供應者修訂。禁止提交行情或將公開存取推論為商用再散布權。[Binance 條款](https://www.binance.com/en/terms) 須按所在地與用途另行確認，本次未核准任何轉售或對外行情服務。
