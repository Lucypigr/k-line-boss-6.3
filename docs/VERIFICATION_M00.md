# M00 · v0.0.1 · 2026-12-22 台灣
基準 29c574ce71f8fff1a946893800d70569cb93f8d0，m00/workstation。Linux x64，Python 3.12.14、Node 24.22.3、Chromium 156.0.8078.79。由 Git index 匯出乾淨副本，全新 venv、pip install -r requirements.txt、pip check、npm ci 成功。命令詳 TESTING.md。使用系統 Chromium。

| 驗收 | 本機結果 |
|---|---|
| Ruff、Biome、TypeScript、Vite | 通過，JS gzip 76.34 kB |
| pytest | 8/8，含兩輪實際程序啟停、健康與版本、拒絕跨站、模式、資料庫遷移、重入及故障、Parquet、時區 |
| Vitest | 2/2，拒絕異常能力與隱藏伺服器錯誤內容 |
| Playwright | 4/4，桌機 1440×900、觸控模擬 390×844 各兩項，八入口無橫向溢出、載入、403 重試、提交工作與重載 |
| 畫面 | 已檢視兩種尺寸首頁截圖。市場皆未接入，無假績效 |

全套結束碼 0，無失敗或跳過。首次測試暴露 DuckDB 2 不支援 Relation.fetchone，改為完整比對 fetchall；修正 E2E 寬度函式命名後重跑。非阻斷警告包含 Starlette 測試客戶端 httpx 棄用、Lucide 模組指令與 npm esbuild 安裝腳本提示。
未驗證 Windows 桌面雙擊、iPhone 實機及 SSH 隧道。CI 另見 GitHub 對應提交。無行情、無公開部署、無付費服務、無訂單。

[首輪 CI](https://github.com/Lucypigr/k-line-boss-6.3/actions/runs/50930757248) 對應 e62407b。Ubuntu 通過，Windows 完成安裝、建置及 pytest，Biome 收到未展開的 tests/*.ts，失敗 os error 123。改由 Biome 掃描 tests 目錄，仍檢查 7 個檔案。
