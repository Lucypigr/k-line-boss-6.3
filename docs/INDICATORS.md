# M02 指標契約 · 2.0.0

預設參數及完整輸出的最小連續根數如下。部分輸出可能先有效。分母為零、資料不足或缺基準資料時仍可能為 N/A。自訂值的暖機由後端重算。實作與參數範圍見 packages/indicators 及 GET /api/chart/registry。

|類別|名稱|輸入|預設參數|公式|暖機|輸出|單位|
|---|---|---|---|---|---:|---|---|
|趨勢|SMA 簡單移動平均|close|n=20|收盤價的 n 期算術平均|20|value|價格|
|趨勢|EMA 指數移動平均|close|n=20|首 n 期均值起算，平滑係數 2/(n+1)|20|value|價格|
|趨勢|WMA 加權移動平均|close|n=20|由舊至新依 1…n 加權平均|20|value|價格|
|趨勢|HMA 赫爾移動平均|close|n=16|WMA(2×WMA(n/2)−WMA(n), √n)，週期向下取整|19|value|價格|
|趨勢|MACD 指數平滑異同移動平均|close|fast=12, slow=26, signal=9|快 EMA − 慢 EMA、其訊號 EMA 及兩者差值|34|macd, signal, histogram|價格|
|趨勢|ADX 平均方向指數|high, low, close|n=14|Wilder 平滑 100×&#124;+DI−−DI&#124;/(+DI + −DI)|28|value|指數|
|趨勢|DMI 方向移動指標|high, low, close|n=14|Wilder 平滑方向移動量除以平滑真實波幅 ×100|15|plus, minus|%|
|趨勢|Supertrend 超級趨勢|high, low, close|n=10, mult=3.0|中間價 ± 倍數 × Wilder ATR，依前帶突破切換方向|10|value|價格|
|趨勢|Ichimoku 一目均衡表|high, low, close|fast=9, slow=26, span=52, shift=26|高低中點轉換線與基準線，雲 A/B 延後 shift 期顯示，遲行比較只取過去收盤|78|tenkan, kijun, spanA, spanB, pastClose|價格|
|趨勢|Donchian 唐奇安通道|high, low|n=20|最近 n 期最高、最低與中間價|20|upper, mid, lower|價格|
|趨勢|PSAR Parabolic SAR 拋物線轉向|high, low, close|step=0.02, cap=0.2|前 SAR 向極值加速，受前兩根高低限制，穿越後反向|2|value|價格|
|動能|RSI 相對強弱指數|close|n=14|100×Wilder 平均漲幅 / 平均絕對變動，持平為 50|15|value|指數|
|動能|Stochastic 隨機振盪指標|high, low, close|n=14, k=3, d=3|收盤在 n 期高低區間的百分比，K、D 依序以 SMA 平滑|18|K, D|%|
|動能|StochRSI 隨機 RSI|close|n=14, window=14, k=3, d=3|RSI 在最近 window 期的位置百分比，再平滑 K、D|32|K, D|%|
|動能|ROC 變動率|close|n=12|(收盤 / n 期前收盤 − 1) × 100|13|value|%|
|動能|CCI 順勢指標|high, low, close|n=20|典型價減均值，除以 0.015 倍平均絕對偏差|20|value|指數|
|動能|WilliamsR Williams %R 威廉指標|high, low, close|n=14|−100 × (最高−收盤) / 高低區間|14|value|%|
|動能|Momentum 動量|close|n=10|收盤減 n 期前收盤|11|value|價格|
|波動|ATR 平均真實波幅|high, low, close|n=14|真實波幅的 Wilder 平均，首根取高減低|14|value|價格|
|波動|BB Bollinger Bands 布林通道|close|n=20, mult=2.0|SMA ± 倍數 × 母體標準差|20|upper, mid, lower|價格|
|波動|KC Keltner Channel 肯特納通道|high, low, close|n=20, mult=1.5|EMA ± 倍數 × Wilder ATR|20|upper, mid, lower|價格|
|波動|HV Historical Volatility 歷史波動率|close|n=20|對數報酬樣本標準差 × √年期數 × 100，現貨每年 365 日|21|value|%|
|波動|VolPercentile 波動百分位|close|n=20, window=100|目前歷史波動率在最近 window 期的平均名次百分比|120|value|%|
|波動|Squeeze Volatility Squeeze 波動壓縮|high, low, close|n=20, bb=2.0, kc=1.5|布林上下帶同時在肯特納帶內為 1，否則 0|20|value|0/1|
|量價|VWAP 成交量加權均價|high, low, close, volume||UTC 每日重置，累計典型價 × 量 / 累計量，須從午夜起連續|1|value|價格|
|量價|OBV 能量潮|close, volume||依收盤漲跌累加或扣除成交量，初值 0|1|value|基礎資產|
|量價|MFI 資金流量指數|high, low, close, volume|n=14|正向典型價資金流 / 正負總流量 × 100|15|value|指數|
|量價|CMF 蔡金資金流量|high, low, close, volume|n=20|Σ[(2C−H−L)/(H−L) × 量] / Σ量，無振幅貢獻 0|20|value|比率|
|量價|VolumeMA 成交量均線|volume|n=20|成交量的 n 期算術平均|20|value|基礎資產|
|統計|Mean Rolling Mean 滾動平均|close|n=20|收盤價的 n 期算術平均|20|value|價格|
|統計|Std Rolling Standard Deviation 滾動標準差|close|n=20|n 期收盤價母體標準差|20|value|價格|
|統計|ZScore Z-Score 標準分數|close|n=20|收盤價減滾動均值，除以母體標準差|20|value|標準差|
|統計|Correlation Rolling Correlation 滾動相關|close, benchmark|n=30|同期單期報酬的 Pearson 相關係數|31|value|比率|
|統計|Beta Rolling Beta 滾動貝塔|close, benchmark|n=30|同期報酬共變異數 / 基準報酬變異數|31|value|比率|
|統計|Returns 報酬率|close||收盤 / 前一期收盤 − 1|2|value|比率|
