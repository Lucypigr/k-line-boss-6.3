# QuantLab 工程約定
先核對分支、版本、HANDOFF、PLAN、CHANGELOG、相應階段 Prompt 和驗收報告。只執行指派里程碑。package.json 為版本來源。鎖定 Python 3.12 及 Node 24 相容依賴。修改架構時記錄 ADR。
以繁中和台灣日期更新交接及開發日誌。依 docs/TESTING.md 完整回歸。驗收前不覆蓋 main。
不得購買服務、公開資料目錄、上傳帳戶或秘密、以 fixture 充當市場資料或在測試送單。M00、M01 僅 RESEARCH，live 固定 false。

M01 以 docs/DATA_SOURCES.md 與 docs/VERIFICATION_M01.md 接續。CI 僅使用隔離 fixture，真實行情須單獨執行 scripts.verify_spot 驗證。
