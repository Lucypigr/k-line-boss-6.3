# QuantLab M04 · v0.4.0
2026-12-22 台灣。基準 m03/backtest f1da96d，候選 m04/workshop。用 git log -1 核對 GitHub Actions 同 SHA。停機備份 local/，依 README 安裝。先從市場中心準備合法資料，再進策略工坊選範本、設定進出場與成本、按一鍵回測或加入比較。舊報表從回測中心重跑。

packages/strategy 管 AST、範本及因果規則，apps/api/strategies.py 管版本，apps/api/backtest.py 固定行情快照。Workshop.tsx 和 RuleEditor.tsx 共用既有 Results 與 Plot。保留 SQLite v2、revisions、runs、local/runs 與歷史分區。依 docs/TESTING.md 乾淨回歸 147 項通過。真實資料另跑 python -m scripts.verify_backtest 與 python -m scripts.verify_workshop，64 組一致，見 docs/VERIFICATION_M04.md、STRATEGY_SPEC.md。

後續核對 Actions、實機 Safari 與 iPhone。比較清單暫存，回測獨立保存。單商品 Long-only、無逐筆成交路徑，RESEARCH，live=false。未部署，未合併。停在 M04，不開發 M05、M06 或交易帳戶。
