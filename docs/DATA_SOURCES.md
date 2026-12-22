# 資料目錄
TW、US、CRYPTO 均 inactive，來源清單空白，無行情、帳戶、訂單、外部 API 或授權主張。介面線框為裝飾。儲存檢查僅以單列整數在暫存目錄測試 Parquet 往返，結束清除。

packages/data/provider.py 是未接入實際來源的 Provider 協定與 Bar 型別。後續合約採 UTC [start,end)、商品、交易所、幣別、週期、開盤時間、可得時間、Decimal OHLCV。現只強制時區存在。raw/ 保留原始檔，normalized/ 預留正規化 Parquet，catalog/ 預留來源、授權、版本、雜湊、涵蓋時間與品質記錄。未實作下載、匯入或驗證管線。
