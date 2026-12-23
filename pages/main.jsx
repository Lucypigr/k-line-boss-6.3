import Scanner from "../apps/web/src/Scanner";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
	Bookmark,
	ChartCandlestick,
	FlaskConical,
	WalletCards,
	ArrowRight,
	BookOpen,
	Lock,
} from "lucide-react";
import {
	createChart,
	CandlestickSeries,
	HistogramSeries,
	LineSeries,
} from "lightweight-charts";
import "../apps/web/src/style.css";
import "../apps/web/src/simple.css";
import "./web.css";
import { frames, history } from "./market";
const repo = "https://github.com/Lucypigr/k-line-boss-6.3";
const icons = [ChartCandlestick, FlaskConical, Bookmark, WalletCards],
	routes = ["市場分析", "策略研究", "我的策略", "交易管理"];
const key = "quantlab.pages.091";
const num = (x) =>
	x == null ? "N/A" : x.toLocaleString("zh-TW", { maximumFractionDigits: 2 });
const pct = (x) => (x == null ? "N/A" : num(100 * x) + "%");
function RouteArt() {
	return (
		<svg
			className="ribbons"
			aria-hidden="true"
			viewBox="0 0 670 244"
			preserveAspectRatio="none"
		>
			<defs>
				<linearGradient id="mesh">
					<stop stopColor="#16699d" stopOpacity="0" />
					<stop offset=".36" stopColor="#3592e0" />
					<stop offset=".76" stopColor="#40efc9" />
					<stop offset="1" stopColor="#bbfff6" />
				</linearGradient>
			</defs>
			{Array.from({ length: 47 }, (_, i) => {
				const k = i / 46;
				return (
					<path
						key={k}
						d={`M0 ${154 + 89 * k} C125 ${236 - 123 * k} 170 ${48 + 199 * k} 285 ${122 + 31 * k} S453 ${219 - 208 * k} 544 ${92 + 13 * k} S674 ${46 + 200 * k} 720 ${-60 + 160 * k}`}
						stroke="url(#mesh)"
						opacity={0.22 + 0.53 * Math.sin(k * 3.1)}
						strokeWidth=".95"
						fill="none"
					/>
				);
			})}
		</svg>
	);
}
function Plot({ rows }) {
	const el = useRef(null);
	useEffect(() => {
		const chart = createChart(el.current, {
			autoSize: true,
			layout: { background: { color: "#0b141f" }, textColor: "#abc1d7" },
			grid: {
				vertLines: { color: "#172433" },
				horzLines: { color: "#172433" },
			},
			timeScale: { timeVisible: true },
		});
		const bars = rows.map(([t, o, h, l, c, v]) => ({
			time: t / 1000,
			open: +o,
			high: +h,
			low: +l,
			close: +c,
			value: +v,
		}));
		chart
			.addSeries(CandlestickSeries, {
				upColor: "#5be2c0",
				downColor: "#ff7187",
			})
			.setData(bars);
		const vol = chart.addSeries(HistogramSeries, {
			priceScaleId: "vol",
			priceFormat: { type: "volume" },
		});
		vol.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
		vol.setData(
			bars.map((b) => ({
				time: b.time,
				value: b.value,
				color: b.open > b.close ? "#853d52" : "#276e68",
			})),
		);
		chart.addSeries(LineSeries, { color: "#ffc571", lineWidth: 2 }).setData(
			bars.slice(19).map((b, i) => ({
				time: b.time,
				value: bars.slice(i, i + 20).reduce((s, x) => s + x.close, 0) / 20,
			})),
		);
		chart.timeScale().setVisibleLogicalRange({
			from: Math.max(0, bars.length - 100),
			to: bars.length + 3,
		});
		return () => chart.remove();
	}, [rows]);
	return <div ref={el} style={{ height: 300, minWidth: 0 }} />;
}
function Summary({ record: r }) {
	const s = r.stats;
	return (
		<section className="deskCard">
			<h2>
				{r.name} · {r.symbol} {r.frame}
			</h2>
			<small>
				{r.start} 至 {r.end} · {r.source} · {r.count} 根
			</small>
			<div className="metrics">
				{[
					["淨報酬率", pct(s.total)],
					["最大回撤", pct(s.drawdown)],
					["完整交易", s.trades],
					["交易成本", num(s.fees + s.spread + s.slippage)],
					["勝率", pct(s.winRate)],
					["夏普比率", num(s.sharpe)],
				].map(([label, value]) => (
					<div key={label}>
						{label}
						<strong>{value}</strong>
					</div>
				))}
			</div>
			<p>最後收盤狀態　{r.state.join(" · ") || "無法分類"}</p>
			<small>事件式回測 · 成本以報價幣別計 · 未做樣本外驗證</small>
			<details>
				<summary>條件與資料識別碼</summary>
				<p>
					初始資金 {num(r.cash)} · 倉位 {r.size}% · 停損 {r.stop}% · 停利{" "}
					{r.take}%
				</p>
				<small>{r.hash}</small>
			</details>
		</section>
	);
}
function App({ release }) {
	const [page, nav] = useState(0),
		[spec, edit] = useState({
			symbol: "BTCUSDT",
			frame: "1h",
			start: "2024-01-01",
			end: "2024-01-31",
			cash: 10000,
			size: 95,
			stop: 0,
			take: 0,
		}),
		[file, upload] = useState(null),
		[family, choose] = useState("EMA"),
		[busy, note] = useState(""),
		[error, warn] = useState(""),
		[rows, setRows] = useState(null),
		[record, result] = useState(null),
		[saved, list] = useState(() => {
			try {
				return JSON.parse(localStorage.getItem(key) || "[]");
			} catch {
				return [];
			}
		});
	const task = useRef(null);
	const strategy = release.strategies.find((x) => x.key === family);
	function go(i) {
		nav(i);
		warn("");
		scrollTo(0, 0);
	}
	function change(k, v) {
		edit({ ...spec, [k]: v });
		if (["symbol", "frame", "start", "end"].includes(k)) setRows(null);
		result(null);
		warn("");
	}
	function cancel() {
		task.current?.abort();
		task.current = null;
		note("");
	}
	async function start(backtest) {
		const ctl = new AbortController();
		task.current = ctl;
		warn("");
		result(null);
		note("檢查行情…");
		try {
			const data = rows || (await history(spec, file, ctl.signal, note));
			if (ctl.signal.aborted) return;
			setRows(data);
			if (!backtest) return;
			note("瀏覽器運算中 · 首次載入 Python 約 25 MB，請保持頁面開啟");
			const worker = new Worker("./compute.js");
			const source = file ? "csv" : "binance";
			const timer = setTimeout(() => {
				if (task.current === ctl) {
					cancel();
					warn("載入逾時，請確認網路或縮短區間。");
				}
			}, 150000);
			ctl.signal.onabort = () => {
				clearTimeout(timer);
				worker.terminate();
			};
			try {
				const response = await new Promise((resolve, reject) => {
					ctl.signal.addEventListener("abort", () => reject(Error("已取消")), {
						once: true,
					});
					worker.onerror = () =>
						reject(Error("無法載入運算核心，請檢查網路。"));
					worker.onmessage = ({ data }) =>
						data.error ? reject(Error(data.error)) : resolve(data.result);
					worker.postMessage({
						spec: { ...spec, source, program: strategy.program },
						rows: data,
					});
				});
				result({
					...spec,
					...response,
					source,
					name: strategy.program.name,
					family,
					count: data.length,
				});
				scrollTo(0, 0);
			} finally {
				clearTimeout(timer);
				worker.terminate();
			}
		} catch (e) {
			if (!ctl.signal.aborted)
				warn(
					e.message.includes("fetch") || e.name === "TimeoutError"
						? "無法讀取公開行情，請檢查連線或在市場分析匯入授權 CSV。"
						: e.message,
				);
		} finally {
			if (task.current === ctl) cancel();
		}
	}
	function save() {
		try {
			const next = [record, ...saved.filter((x) => x.hash !== record.hash)];
			localStorage.setItem(key, JSON.stringify(next));
			list(next);
			go(2);
		} catch {
			warn("瀏覽器儲存空間不足，請檢查網站權限。");
		}
	}
	const market = (
		<section className="deskCard">
			<h2>
				<ChartCandlestick />
				研究商品
			</h2>
			<div className="fields">
				<label>
					現貨交易對
					<input
						value={spec.symbol}
						onChange={(e) =>
							change("symbol", e.target.value.trim().toUpperCase())
						}
					/>
				</label>
				{["start", "end"].map((k, i) => (
					<label key={k}>
						{i ? "迄日" : "起日"} UTC
						<input
							type="date"
							value={spec[k]}
							onChange={(e) => change(k, e.target.value)}
						/>
					</label>
				))}
			</div>
			<div className="periods">
				{Object.keys(frames).map((f) => (
					<button
						key={f}
						aria-pressed={f === spec.frame}
						onClick={() => change("frame", f)}
					>
						{f}
					</button>
				))}
			</div>
			<details open={!!file}>
				<summary>{file ? "自備 CSV" : "Binance 公開行情 · 改用 CSV"}</summary>
				<p>
					僅匯入合法持有的現貨資料，時間戳為 UTC
					秒或毫秒，按時間遞增。請在上方填寫相符的商品、週期與日期。
				</p>
				<small>timestamp,open,high,low,close,volume</small>
				<input
					aria-label="匯入 CSV"
					type="file"
					accept=".csv"
					onChange={(e) => {
						upload(e.target.files[0] || null);
						setRows(null);
						result(null);
					}}
				/>
			</details>
			{page === 0 && (
				<>
					<button className="solid" onClick={() => go(1)}>
						選擇策略 <ArrowRight />
					</button>
					<button onClick={() => start(false)}>載入 K 線與成交量</button>
				</>
			)}
		</section>
	);
	return (
		<div className="easy">
			<div className="bar91">
				<div className="barInner">
					<button className="logo91" disabled={!!busy} onClick={() => go(0)}>
						<img alt="" src="./icon.svg" />
						QuantLab
					</button>
					<div className="nav91">
						{routes.map((name, i) => {
							const Icon = icons[i];
							return (
								<button
									key={name}
									disabled={!!busy}
									aria-current={page === i ? "page" : undefined}
									onClick={() => go(i)}
								>
									<Icon />
									{name}
								</button>
							);
						})}
					</div>
					<a className="reader" href="./m09-1/">
						<BookOpen size={17} />
						報告閱讀器
					</a>
				</div>
			</div>
			<div className="wrap91">
				<div className="gLine top91">
					<small>
						<i />
						GitHub Pages　/　僅限研究
					</small>
					<small>網頁版　v{release.version}</small>
				</div>
				{busy && (
					<div role="status" className="deskCard">
						{busy}
						<button onClick={cancel}>取消</button>
					</div>
				)}
				{error && (
					<div className="advice" role="alert">
						{error}
					</div>
				)}
				<fieldset className="guided" disabled={!!busy}>
					{page === 0 && (
						<>
							<div className="hero91">
								<RouteArt />
								<small>QUANTLAB　/　RESEARCH</small>
								<h1>市場分析</h1>
								<p>從一個商品開始，探索策略在不同市況下的表現。</p>
							</div>
							<Scanner release={release}/><div className="columns91">
								{market}
								<div>
									<section className="deskCard steps91">
										<h2>第一次研究</h2>
										{[
											"選擇商品和 UTC 日期",
											"從 27 個範本挑選策略",
											"執行事件式回測，查看風險",
										].map((x, i) => (
											<div key={x}>
												<b>0{i + 1}</b>
												{x}
											</div>
										))}
										<p>
											不需登入。行情按需下載，運算留在此裝置。單次最多 12,000
											根已收盤 K 線。
										</p>
									</section>
									<section className="deskCard">
										<h2>研究工具</h2>
										<a href="./m09-1/">開啟工作站報告 ↗</a>
										<a href="./m03/">舊版圖表與指標工具 ↗</a>
									</section>
								</div>
							</div>
						</>
					)}
					{page === 1 && (
						<>
							<h1>策略研究</h1>
							{record && (
								<>
									<Summary record={record} />
									<button className="solid" onClick={save}>
										儲存策略與結果
									</button>
								</>
							)}
							<div className="columns91">
								<section className="deskCard">
									<h2>選擇策略</h2>
									<label>
										策略範本
										<select
											value={family}
											onChange={(e) => {
												choose(e.target.value);
												result(null);
											}}
										>
											{release.strategies.map((x) => (
												<option key={x.key} value={x.key}>
													{x.program.name} · {x.program.category}
												</option>
											))}
										</select>
									</label>
									<p>{strategy.risk}</p>
									<div className="fields">
										{Object.entries({
											cash: "初始資金",
											size: "倉位 %",
											stop: "停損 %",
											take: "停利 %",
										}).map(([k, label]) => (
											<label key={k}>
												{label}
												<input
													type="number"
													value={spec[k] ?? ""}
													onChange={(e) =>
														change(
															k,
															e.target.value === ""
																? null
																: Number(e.target.value),
														)
													}
												/>
											</label>
										))}
									</div>
									<small>
										現貨市價 · 單向做多 · 吃單費 10 bp · 滑價及價差各 2 bp ·
										停損停利 0 表示關閉。
									</small>
									<button className="solid" onClick={() => start(true)}>
										一鍵回測
									</button>
								</section>
								{market}
							</div>
						</>
					)}
					{rows && page < 2 && (
						<section className="deskCard">
							<h2>
								{spec.symbol} · {spec.frame}　{rows.length} 根
							</h2>
							<Plot rows={rows} />
							<small>
								UTC · 橘線 SMA 20 · 圖表由{" "}
								<a href="https://www.tradingview.com/">
									TradingView Lightweight Charts™
								</a>{" "}
								提供
							</small>
						</section>
					)}
					{page === 2 && (
						<>
							<h1>我的策略</h1>
							<p>
								只保存在本瀏覽器。清除網站資料會移除紀錄。私有工作站資料不會同步。
							</p>
							{!saved.length && (
								<button onClick={() => go(1)}>尚無策略，開始回測</button>
							)}
							{saved.map((x) => (
								<Summary record={x} key={x.hash} />
							))}
						</>
					)}
					{page === 3 && (
						<section className="deskCard">
							<h1>交易管理</h1>
							<h2>
								<Lock />
								模擬與實盤交易尚未開放
							</h2>
							<p>僅供歷史研究，不連接帳戶或發送訂單。</p>
						</section>
					)}
					<p>
						網頁版提供虛擬貨幣現貨回測，歷史績效不保證未來收益。台美股、參數搜尋與正式統計驗證請使用
						<a href={repo + "/tree/" + release.commit + "#readme"}>
							完整工作站 ↗
						</a>
					</p>
					<small>
						RESEARCH · live=false　{release.commit.slice(0, 7)}　
						<a href="./THIRD_PARTY_NOTICES.md">授權</a>
					</small>
				</fieldset>
			</div>
		</div>
	);
}
const root = createRoot(document.querySelector("#root"));
fetch("./release.json", { cache: "no-cache" })
	.then((r) => r.json())
	.then((release) => root.render(<App release={release} />))
	.catch(() => root.render(<p>無法載入版本資訊，請重新整理。</p>));
