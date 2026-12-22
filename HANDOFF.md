# QuantLab M01 · v0.1.0
2026-12-22 台灣。從 m00/workstation 9291cfe5b919479aa88a6b1049adb805026c8789 接續，工作分支 m01/market-data。請用 git log -1 及對應 GitHub Actions 確認實際提交。不要以 main 覆蓋。
依 README 安裝，http://127.0.0.1:8765/ → 現貨歷史資料 → 同步與自選 → 下載 → 目錄與品質。升級前停機備份 local/，資料庫版本 2；舊版回復必須搭配備份。行情不入 Git。來源及 QA 見 docs/DATA_SOURCES.md、ARCHITECTURE.md。API、工作、資料與畫面分別見 apps/api/market.py、transfers.py、packages/data、apps/web/src/MarketCenter.tsx。
本機乾淨回歸 34 項通過，另跑 python -m scripts.verify_spot，真實驗收與限制見 docs/VERIFICATION_M01.md。iPhone 實機未驗證。原始授權須使用者核實，清單不保證歷史涵蓋，無台美股。仍限 RESEARCH，live=false，無帳戶或下單。未合併、未部署。停在 M01，後續須另有指示。
