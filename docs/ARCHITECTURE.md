# ADR 0001 · 單機研究基線
2026-12-22 採用企劃預設的 Python 3.12、FastAPI、Pydantic、React、TypeScript、Vite、DuckDB 與 Parquet。station.py 在遷移前先獨占 127.0.0.1:8765。FastAPI 同源提供編譯後的 apps/web/dist 與 API。以 .ready / .stop 做本機程序間控制，不提供 HTTP 關機路由。單一程序、單一資料根，禁止多 worker 共寫。

GET /api/health 驗證 jobs 可讀並回傳版本。GET /api/version、/api/capabilities、/api/jobs 分別回傳版本、能力與最近 20 筆工作。POST /api/jobs/storage-check 需要 X-QuantLab 值 research，回傳 202 與 id。單一工作限制由 SQLite 部分唯一索引保證，重入 409。佇列不可用回 503。以 FastAPI BackgroundTasks 處理短診斷，介面提交後讀取結果，工作進行時每 750ms 再查。沒有持續行情，暫無串流需求。

local/jobs.sqlite 使用 PRAGMA user_version，v0→1 建立 jobs(id,created UTC,status,error)。queued → running → done/failed。重啟把未完成工作記為 interrupted，不重複執行。未知新版拒絕開啟。後續遷移須先停止服務、離線備份整個資料根，再以有序交易升版。回復時保留失敗副本，切回對應程式與備份資料根，不做破壞性降版。

## ADR 0002 · M01 來源分隔與日分區
保留原有單機架構。SQLite v1 → v2 遷移見 packages/data/schema.sql，新增 instrument、watch、transfers、manifest 及 current_data。M00 jobs 不變。升級前先停機並備份 local/，v1 程式不可開啟 v2 資料庫。還原須用原程式與同版備份。

- market.py 提供 /api/market 下的 REST。GET overview、symbols、sources、manifest、bars。POST sync、watch、download、cancel/{job}、import。寫入沿用 X-QuantLab 研究標頭與同源限制。交易功能維持關閉。
- transfers.py 單下載工作與分區寫入鎖。網路等待時可查進度和取消。取消會在請求、分塊讀取及日分區間生效，已存成功分區保留。程序重啟把未完工作標為 interrupted。續傳以 UTC 日為界，未完成 ZIP 重新下載。增量僅略過完整且檔案存在的日期；重新下載可查核官方修訂。缺失或校驗失敗立即回報，未偽造空列。
- local/raw/<sha256> 按原始位元組保存。local/normalized/<digest>.parquet 以日分區，開盤 timestamp、available_at 均為 UTC 秒，OHLCV 為 DECIMAL(38,18)。雜湊輸入是週期秒數與 LF，接著依時間升序，每列 UTC 秒及五個固定 18 位小數，以逗號和 LF 編碼。商品、週期、來源、UTC 日、版本 ID 在 manifest 連結檔案，保留授權、原始 URL 或 mapping、下載時間、筆數、大小、QA、版本。內容相同可共用實體檔。SQLite 保存目錄，DuckDB 直接查詢 Parquet，無常駐多程序寫入。
- 內部區間 [start,end)，使用者日期起迄均含當天。available_at 採完整 bar 結束邊界，屬理論最早時間，實際封存晚於收盤。來源檔寫入時間另記。未收盤、負量、非法價格、錯誤時間列不入庫。同檔相同時間採第一個有效值，統計重複與衝突。新匯入可修訂同來源同日資料，舊版本可用 bars 的 version 參數查回。官方整日資料採新版本，缺漏如實揭露。來源間不混合。
- 覆蓋缺漏以首末有效時間計算。官方分區額外核對整日預期數，匯入 QA 另列全檔統計。只用完整連續且對齊的來源列聚合，缺一列就跳過該組。跨週期檢查在新版本記錄當時對照版本及差異數。未實作交易或指標。
- Instrument 的穩定識別採 venue:asset_class:symbol，目前僅 Binance 現貨命名空間。未核實手動代號保留 UNVERIFIED。後續市場需依 venue 與資產類型擴充鍵和獨立日曆。財報公告與生效日、逐筆成交序號、衍生品到期與合約規格需另建事件表，不能假裝是現貨 OHLCV。詳 PLAN §04。

## ADR M02 · 2026-12-22
採 Lightweight Charts 5.4.0，內建多窗格與觸控，保留 TradingView 標誌及署名，條款見 THIRD_PARTY_NOTICES.md。前端按需載入，Charts.tsx 管配置，Plot.tsx 管畫布和事件。為支援動態尺寸與顏色，CSP 的 style-src 容許 inline 樣式，未開放外部腳本。
API apps/api/chart.py 從 M01 目錄讀取已完成的版本，用 DuckDB 將 Parquet 投影為 float64，不改原始精度或 schema。packages/indicators 以 pandas / NumPy 計算。POST /api/chart/series 預設回最新 600 根，上限 2000，before 排除邊界。先用完整歷史暖機再切頁，首次請求仍受全序列長度與記憶體影響。
每個應用實例的 FrameCache 上限 128 MiB（不含暫存計算），按資料版本、商品、基準版本、週期、參數和公式版本隔離。高週期必須由同源完整 UTC 時段構成。依每根 available_at 向下取最近結束邊界，精確匹配 confirmed_at，不跨缺口填值。收盤邊界是理論可得時間，未模擬交易所發布延遲及歷史修訂。

## ADR M03 · 2026-12-22 · 保留 Python 撮合
核對 [QuantConnect LEAN](https://github.com/QuantConnect/Lean) 官方授權 Apache-2.0、C# 核心、Python 支援及本機 Docker 流程。開源引擎可在授權下使用，行情、雲端、CLI 及經紀服務另有條款，未訂閱。參考其訂單、成交、費用與滑價拆分方式。若直接介接，需額外維護 .NET 或容器、資料轉換、時區與公司行動映射及雙份建置，仍須獨立驗證 bar 內觸價、部分成交與費用。未實測 LEAN 吞吐，沒有速度優劣結論。本階段現有 Python 測量見 VERIFICATION_M03.md，先沿用 DuckDB、M02 feature 與單一費用規則，未引入 LEAN 依賴。
- packages/backtest/model.py 定義輸入與因果目標。engine.py 事件式逐根消費前一個已知意圖並記帳，向量式以 NumPy 差分找目標切換點、searchsorted 還原資金與持倉。掛單及保護期間仍逐根檢驗。兩者共用 Book，避免重複成本邏輯，獨立正確性另靠手算案例驗證。可注入 book_factory，報告提供 instrument、時間及數量，未啟用多商品資金共享。
- apps/api/backtest.py 在既有 SQLite schema 2 增設 runs 表與唯一執行索引，單工作站一次一筆，忙碌回 409。FastAPI 背景工作於計算與輸出檢查點檢查取消，重啟標記 interrupted。非跨機佇列。未完成的輸出不開放，可能留在本機。apps/web/src/Backtest.tsx 共用 Plot.tsx，整段歷史載入瀏覽器，超長序列仍受記憶體與標記密度限制。

## ADR M04 · 2026-12-22 · 單一規則解譯器
React 以可收合卡片編輯結構資料，權威驗證使用 Python Pydantic 判別聯集。packages/strategy 從 M02 特徵計算三值訊號，M03 Book 統一處理風控與成交。此做法可逐單重建數值並重用原規則，但雙引擎比對無法獨立證明共用公式正確，保留手算測試與 M03 凍結紀錄。
SQLite schema 2 增加 library、revisions、favorites。交易鎖避免同一父版本競寫。以封存維持可追溯性。工坊比較依序送入既有單任務佇列，重用首筆 manifest。每筆可獨立重跑，比較清單本身為暫存。無新依賴或外部執行器。

## ADR M05 · 2026-12-22 · 逐根確認與證據
採用 Python 單一串流辨識器，圖表按頁傳回紀錄，策略以相同狀態機建立確認時序矩陣。圖表重播只截取當時前綴，回顧線用不同顏色。以增量失效紀錄保留先前可見狀態。代價是首次查詢及向前翻頁需重掃歷史，兩個回測引擎均支付相同辨識成本。策略只配置實際使用欄位，回測證據串流壓縮存入既有工作目錄，無新資料表或依賴。未實作預先調參或外部交易連線。

## ADR M06 · 2026-12-22 · 本機實驗與隔離
沿用 FastAPI、SQLite schema 2 和 M03 雙引擎。單協調器以 spawn 子程序分派不可變快照，SQLite 只由協調器與 API 寫入。每批提案先落盤。成本為跨程序各自建立 LRU 和啟動時間，換取主服務回應能力及中斷恢復。以 BSD 授權 psutil 做跨平台 RSS 監控與可用時的 CPU 親和性。離散 TPE 直接適配條件式規則和重播，免額外服務、外部儲存或最佳化框架。代價為離散空間上限與無連續參數模型。參見 RESEARCH_SPEC.md。

## ADR M07 · 2026-12-23 · 預登記、保留資料及證據
沿用 M06 試驗和 M03 撮合，SQLite schema 2 追加 evidence、audit、exposures。先以 BEGIN IMMEDIATE 核對版本、重疊及順序，提交不可重用的日期紀錄後才派發單機背景工作。中斷後寧可標示證據不足也不自動補讀。代價是開啟後即使任務失敗也不能讓該段恢復未用狀態。使用原有 NumPy 和 Python 標準庫，不引入遠端服務。完整假設見 VALIDATION_SPEC.md。

## ADR 0009 · M08 交易日與資金分離
保留 M01 分區與 24×7 交易路徑。股票以 packages/equity 實作既有 Provider、TradingCalendar 與 CorporateActions 契約。SQLite 追加 securities、series_eq，不改舊表和使用者版本。來源前綴 eq- 分派，股票每版以不可變 Parquet 存原價，逐列雜湊與規則、事件、商品和來源一起封存。讀取按日期下推。資料與策略版號沿用原有快照，不讓最新主檔改寫歷史交易。另存後保留歷史版本，舊回測可重播，沒有任意版本回滾。股票交易日映射隔離於資料、指標、回測和時間窗口邊界。apps/api/equities.py 提供 GET /api/equity/{TW|US}、POST sync、register、watch、save。同源保護沿用 M00。同步式下載會占用一個工作執行緒，單機共用行情寫鎖，長下載可按月分批。

## ADR 0010 · M09 研究與交易隔離
只讓使用既有單商品行情的狀態策略進入 M04 白名單。訊號專區不建立虛構成交。apps/api/advanced.py 負責版本核對、樣本接觸、時鐘映射與既有引擎呼叫。packages/advanced 隔離統計、封存讀取及狀態機。使用 statsmodels 固定落後的成熟共整合實作以取得 MacKinnon 校準，代價為增加 SciPy、Patsy 與首次載入成本，僅於足夠配對樣本時載入。M07 簽章含新增套件原始碼。SQLite 追加 advanced_feeds，無破壞性遷移。未增加外部資料庫或常駐行情服務。

## ADR 0011 · 簡易流程共用原研究引擎
React 保持單一模式入口。POST /api/guided 僅接受商品、策略識別、日期與資金。研究和預先設定的驗證條件在同一 SQLite 交易建立。GET /api/guided 提供實驗、證據與錯誤對照。原本單一協調器在 M06 完成後凍結候選，排程 M07 study。序列執行避免第二套運算池，但統計工作會占用佇列。中斷後只補尚未建立證據或仍凍結的工作，已使用資料不自動解鎖重試。

Pages 無 Python、私有磁碟與常駐佇列。採用 quantlab-summary-1 欄位白名單傳遞摘要，不開放跨站 API、遠端連線或上傳。靜態頁限制 JSON 64 KiB，純文字輸出，禁止網路資料連線。識別碼用於比對原始紀錄，無法認證外來檔案。

## ADR 0012 · 本機現貨工作階段
研究核心與版本簽章維持 v0.9.1。Trading 1 使用獨立 FastAPI 路由、單工作站互斥鎖、序列化委託及 SQLite 帳本。首選 REST 快照、限價 IOC 和單商品專戶以限制未結曝險。代價是延遲、可能未成交，以及無法模擬精確排隊。逐筆狀態與資產對帳失敗即停，禁止重試 POST。帳本以十進位字串保存，每次重寫單一帳戶快照，限低頻個人使用。後續市場須各自通過授權、交易日、交割、稅費及模擬環境驗收。不得共用加密貨幣委託規則。

## ADR 0013 · 共用唯讀市場掃描
瀏覽器與 FastAPI 共用 packages/scanner.py，沿用既有行情驗證、規則、日曆及事件回測。網頁以 Worker 執行並只封裝公開依賴。工作站同源讀取指定行情路徑及記錄研究曝光，不提供外部任意代理。閉合時間以交易所時間或工作站上限判定。儲存快照 hash，重播不符即阻擋。交易入口與通知完全分離。

## ADR 0014 · 掃描條件時鐘及證據
將掃描的有效期、K 棒與 KDJ 參數獨立驗證，透過原受限 AST 驗證結構、週期和風控，評估前復原掃描運算元。沿用原 resample、feature、價格行為、股票連續日序與 simulate，避免改寫既有策略版本。舊規則在掃描時鐘評估，新規則先在各自時鐘判斷再對齊。僅要求證據時回送原生棒與數列。手機與工作站由同一 Python 模組產生，圖表不重算指標。快照以版本前綴、策略和行情雜湊綁定，瀏覽器 IndexedDB 保存。無交易依賴。

## ADR 0015 · Lab 1 橫截面研究
使用獨立純 TypeScript 帳本，Web Worker 與 Node 24 直接載入相同公式，手機不依賴常駐伺服器。Python 僅取公開檔、保存規格與獨立對帳。保留單商品 Python 回測、現貨交易閘門及研究資料。代價為小時模擬、有限樣本和記憶體上限。詳見 LAB.md。
