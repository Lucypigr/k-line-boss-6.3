# QuantLab · M00 · v0.0.1

跨市場量化研究工作站。僅供本機研究。目前可查服務、瀏覽八個中心、執行儲存檢查與查看工作紀錄。尚無行情、策略、績效、模擬或下單能力。

## Windows 快速啟動

使用可寫入的個人資料夾，先安裝 Python 3.12 x64（含 py launcher）、Node.js 24 x64（含 npm）與 Windows PowerShell 5.1。確認 py -3.12 -V、node -v 可用。首次安裝需要網路，執行時無須外部服務。

1. 雙擊 install.cmd，建立 .venv、依鎖檔安裝並建置。更新版本後重跑。若系統政策拒絕腳本，保留原政策，按下方命令手動執行。
2. 雙擊 start.cmd，保留主控台，瀏覽器會開啟 http://127.0.0.1:8765/ 。若未開啟請手動開啟此網址。按「執行儲存檢查」，預期出現「檢查通過」。點市場卡片查看接入狀態。手機從左上角開選單。
3. 雙擊 stop.cmd，或在啟動視窗按 Ctrl+C。若 8765 已占用，先核對原服務，勿強制終止其他程式。

手動執行（Windows PowerShell）

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe station.py start
# 另一視窗，同一目錄
.\.venv\Scripts\python.exe station.py stop
```

Linux 可改用 python3.12 建立 venv，執行 source .venv/bin/activate，以上命令改用 python 與 npm。
資料預設在 local/。使用環境變數 QUANTLAB_HOME 時，啟停請使用相同絕對路徑，放在 Git 目錄外。.env.example 僅供參考，不自動載入。

[iPhone 安全連線](docs/SECURITY.md) · [測試](docs/TESTING.md) · [驗收](docs/VERIFICATION_M00.md) · [交接](HANDOFF.md) · [總企劃](PLAN.md)
