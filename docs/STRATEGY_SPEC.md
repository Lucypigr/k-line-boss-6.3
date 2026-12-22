# QuantLab M04 · 策略規格 1

## 操作與資料界線
在市場中心備妥有使用權的現貨 OHLCV，再開策略工坊。簡易模式選範本並展開進場、出場卡片，各條件參數獨立。進階模式可換欄位、時間框架與比較方式，建立群組後再新增條件。過濾只限制進場。先檢查倉位與風險，再按一鍵回測。從「觸發紀錄與指標數值」檢查確認時間、前值、當根數值及拒單原因。保護單與到期退出顯示觸發類型與參考價。

下列 JSON 可匯入。實際回測須有對應資料。未填交易假設沿用 [M03](BACKTEST.md) 的 Spec 預設，匯出時展開所有欄位。
```json
{
  "strategy":"Rules","symbol":"BTCUSDT","source":"binance","frame":"1h",
  "start":"2024-01-01","end":"2024-01-31","size":50,"stop":3,"take":6,
  "program":{
    "schemaVersion":"1","name":"四小時確認","category":"研究",
    "entry":{"op":"and","children":[
      {"left":{"key":"close"},"op":"up","right":{"key":"SMA","params":{"n":10}}},
      {"left":{"key":"RSI","frame":"4h"},"op":"between","right":40,"high":70}
    ]},
    "exit":{"left":{"key":"close"},"op":"lt","right":{"key":"SMA","params":{"n":10}}},
    "maxHold":48,"cooldown":3,"perDay":2
  }
}
```

## 語法與時間
- packages/strategy/schema.py 定義封閉的 Pydantic AST。and、or 各 1–12 子節點，not 僅 1 個。entry、exit 必填，filters 可省略。比較 gt、ge、lt、le、eq 或含端點的 between。up 為前值 ≤ 且現值 >，down 反向。右側是數字或另一運算元，區間需兩個有序常數。consecutive 為連續 1–500 根主週期。
- key 只允許 open、high、low、close、volume 和 [M02 指標](INDICATORS.md)。輸出 output 與 params 必須符合 /api/chart/registry。整數週期 2–2000，其他參數逐項驗證。Beta、Correlation 需同來源另一商品 reference。無逐筆資料不支援 Volume Profile。
- frame 為 1m、5m、15m、1h、4h、1d，不可小於主週期。先按 UTC 聚合完整已收盤資料，依原生週期算指標和 window 1–500 根 mean、min 或 max，再延後 lag 0–2000 根，對齊當下最近應已收盤的邊界並乘 scale（±10000）。缺少對應資料保持未知，NOT 未知仍未知。暖機可使用期間前的已知資料。主序列缺口由撮合器拒絕。
- 出場優先，未知不發指令。目標改變時於下一根嘗試成交。延續 M03，觸發保護退出或拒單後，連續同一目標不會反覆下單。quoteBudget 以預算換算市價買量。maxHold 從首次成交起算，達上限提出市價出場，仍受流動性限制。平倉後禁止接下來 cooldown 根進場。perDay 按 UTC 日首次開倉成交次數計，部分成交不重計。三者為 0 時關閉，上限依序 100000、10000、1440。
- 上限 64 KiB，6 層，40 節點及 40 運算元。拒絕額外欄位、重複 JSON 鍵與非有限數字。資料列數乘節點與運算元總數不超過 800 萬，乘估算成本不超過 7000 萬（每運算元 1，WMA、HMA、VolPercentile 另加 n）。訂單數乘條件數上限 25 萬。估算不保證固定耗時。資料只能由目錄載入，無程式碼、腳本或路徑執行介面。

## 保存、比較與重現
GET /api/strategies 讀取範本、收藏及可見版本。POST /api/strategies/validate 驗證 Spec，POST /api/strategies 傳入 spec 和可選 parent（前一修訂 ID）。新版本追加，並行衝突回 409。要從舊版分叉請複製。匯出清除本機修訂連結。DELETE /api/strategies/{book} 封存主檔，歷史結果保留。POST /api/strategies/favorite?key= 使用範本代號或主檔編號。

ruleHash 為去名稱與分類的 Program。strategyHash 為去修訂連結的完整 Spec。兩者用展開預設值、鍵排序、緊湊 UTF-8 JSON 算 SHA-256。報告另存行情 manifest、資料 hash、策略修訂或雜湊、公式及引擎版本。選舊版本會以當前可用行情重新計算。精確重播請從回測紀錄依原版本重跑，保留原始 local/ 與相同程式版本。

比較最多 4 筆，按加入順序執行。以執行當下的共同商品、期間、對照商品、資金、成本與成交模型為準，保留各筆加入時的規則、倉位、停損、停利。後續 POST /api/backtests?match=首筆ID 在伺服器核對共同設定並重用相同快照。點選名稱看完整交易。曲線縮圖抽樣，績效用全序列。費用合計含手續費、滑價及價差。事件式為正式研究依據，歷史結果無獲利保證。

## 內建策略及預設值
表中指標的輸入欄位與暖機依 M02。Buy and Hold 在有效正價格持有到期，期末依市價估值。

|範本|資料或指標|進場|過濾|出場|限制|
|---|---|---|---|---|---|
|SMA 雙均線|SMA|SMA(n=10) > SMA(n=30)|—|SMA(n=10) ≤ SMA(n=30)|盤整易反覆交易，快慢線長度會改變延遲。|
|EMA 雙均線|EMA|EMA(n=10) > EMA(n=30)|—|EMA(n=10) ≤ EMA(n=30)|盤整易反覆交易，快慢線長度會改變延遲。|
|MACD 趨勢|MACD|MACD.macd(fast=12,slow=26,signal=9) > MACD.signal(fast=12,slow=26,signal=9)|—|MACD.macd(fast=12,slow=26,signal=9) ≤ MACD.signal(fast=12,slow=26,signal=9)|轉折有延遲，短週期易受成本侵蝕。|
|Supertrend|Supertrend, close|close > Supertrend(n=10,mult=3.0)|—|close ≤ Supertrend(n=10,mult=3.0)|ATR 倍數對震盪及跳空敏感。|
|ADX 與 DMI|ADX, DMI|DMI.plus(n=14) > DMI.minus(n=14)|ADX(n=14) ≥ 20.0|DMI.plus(n=14) ≤ DMI.minus(n=14)|高 ADX 不代表上漲，突破後可能耗竭。|
|RSI 均值回歸|RSI|RSI(n=14) ≤ 30.0|—|RSI(n=14) ≥ 70.0|單邊跌勢可能長時間超賣。|
|Bollinger Bands|BB, close|close ≤ BB.lower(n=20,mult=2.0)|—|close ≥ BB.mid(n=20,mult=2.0)|趨勢行情可能沿下軌持續下跌。|
|Z-Score|ZScore|ZScore(n=20) ≤ -2.0|—|ZScore(n=20) ≥ 0.0|非常態尾部風險，常數價格無法計算。|
|Stochastic 反轉|Stochastic|Stochastic.K(n=14,k=3,d=3) 向上穿越 Stochastic.D(n=14,k=3,d=3)|Stochastic.K(n=14,k=3,d=3) < 40.0|Stochastic.K(n=14,k=3,d=3) 向下穿越 Stochastic.D(n=14,k=3,d=3)|震盪反轉訊號可能過密。|
|Donchian Channel|Donchian, close|close > Donchian.upper(n=14) 前1根|—|close < Donchian.lower(n=14) 前1根|使用前期通道，假突破仍可能造成損失。|
|ATR 波動突破|ATR, Momentum|Momentum(n=2) > ATR(n=14) 前1根 × 1.5|—|Momentum(n=2) ≤ 0.0|兩根動量相對前期波幅，跳空後可能追高。|
|ROC 動能|ROC|ROC(n=12) > 0.0|—|ROC(n=12) ≤ 0.0|零軸附近可能頻繁換手。|
|VWAP|VWAP, close|close > VWAP|—|close ≤ VWAP|UTC 每日重置，日線不代表日內成交路徑。|
|OBV 趨勢|OBV|OBV > OBV mean(20)|—|OBV ≤ OBV mean(20)|量能異常尖峰可能扭曲方向。|
|成交量突破確認|Donchian, SMA, VolumeMA, close, volume|close > Donchian.upper(n=20) 前1根|volume > VolumeMA(n=20) 前1根|close ≤ SMA(n=20)|需有可靠成交量，放量不保證續漲。|
|Buy and Hold|close|close > 0.0|—|close ≤ 0.0|有效價格持續持有，期末按市價估值，不主動平倉。|

## M05 · 價格行為
schemaVersion 仍為 1。Term.key 可選 PA，output 對應 [價格行為契約](PRICE_ACTION_SPEC.md)，例如 `{"key":"PA","output":"BOSUp","params":{"swing":3},"frame":"4h"}`。參數組與週期相同時共用計算。主序列長度乘不同 PA 設定數不得超過 500,000。其餘 M04 上限照舊。以下八個做多範本預設使用 PA 的 swing 3、bp 3、atr 0.2、life 100、wait 8、fit 0.65、wick 0.6、factor 1.3。各條件可在工坊單獨改動。進出場使用收盤確認資料，持倉上限按成交起算。

|代號|範本|進場|出場|最長根數|限制|
|---|---|---|---|---:|---|
|Structure|市場結構趨勢追蹤|PA.trend > 0.0|PA.trend ≤ 0.0|100|Swing 確認有延遲，盤整時可能頻繁反轉。|
|RangeBreak|支撐壓力區間突破|(PA.BreakUp > 0.0 AND PA.Range 前1根 = 1.0)|close < EMA(n=20)|30|需先有雙側區域，突破可能失敗。|
|Trap|假突破反轉|PA.FalseDown > 0.0|RSI(n=14) > 60.0|30|收復支撐後仍可能再次下跌。|
|Retest|突破回踩確認|PA.RetestUp > 0.0|PA.BreakDown > 0.0|30|等待回踩可能錯失單邊上漲。|
|Channel|趨勢通道交易|(PA.UpChannel > 0.0 AND PA.position < 0.35)|(PA.position ≥ 0.8 OR PA.UpChannel = 0.0)|30|擬合線隨新轉折失效，通道不保證延續。|
|Wedge|楔形突破|PA.WedgeUp > 0.0|close < SMA(n=20)|30|六個轉折點限制樣本量，越界仍可能反轉。|
|Exhaust|趨勢衰竭反轉|((PA.WeakDown > 0.0 OR PA.BullDivergence > 0.0) AND RSI(n=14) < 45.0)|RSI(n=14) > 60.0|30|下跌減速不等於底部。|
|SqueezePA|波動壓縮與擴張|(PA.Expansion > 0.0 AND PA.Compression max(10) 前1根 = 1.0 AND close > open)|PA.volatility < 1.0|30|擴張可能向下，方向確認有延遲。|

## M09 · Regime

沿用原有 Program、Term 與正規序列化。進階組合中選 Regime，輸出如 strongUp、range、expand、stable、illiquid，以 eq 1 判斷，或比較 direction、age、atrPct、percentile。參數與延遲見 [狀態契約](REGIME_SPEC.md)。可用 OR 套不同狀態的 AND 群組，stable 可暫停切換後進場。可搭配指標交叉及高週期。risk 為任一項開即全策略開，停用需所有 Regime 條件設 0。

三者都要求 stable = 1、illiquid = 0 才可進場。StateTrend 要求強升且 EMA10 > EMA30，≤ 時出。StateRange 要求區間且 RSI14 ≤ 35，≥55 出。StateBreak 要求擴張且收盤高於前一根的 14 期 Donchian 上緣，收盤 ≤ SMA10 出。退出仍受既有風控。訊號確認延遲、盤整失效和向下擴張均可能造成損失。研究中心可按 Regime.left.confirm 等路徑建立軸，或分別設定各條件。9 個研究訊號只存在於進階頁，未註冊到交易引擎。
