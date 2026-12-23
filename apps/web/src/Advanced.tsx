import { useCallback, useState, useEffect, useRef } from "react";
import { market, type Overview, type Dataset } from "./market";
import "./advanced.css";
type Point = Record<string, number>;
type Matrix = { names: string[]; values: (number | null)[][] };
type Filing = {
	version: string;
	form: string;
	period: string;
	published_date: string;
	available_at: string;
	book: number | null;
	quality: number | null;
};
type Feed = {
	sources: Record<string, { source: string; count: number; version: string }>;
	micro: Record<
		string,
		{ hits: number; n: number; samples: number[][]; last: number }
	>;
	events: Filing[];
	definitions: string[][];
};
type Analysis = {
	states: Point[];
	labels: Record<string, string>;
	switches: number;
	counts: Point;
	versions: Record<string, string>;
	correlation: Matrix;
	performance: {
		key: string;
		total: number;
		trades: number;
		fees: number;
		breakdown: { code: number; total: number | null; bars: number }[];
	}[];
	pair: null | {
		reason?: string;
		n: number;
		breaks: number;
		rows: Point[];
		test: { reason?: string; t: number; p: number };
	};
	factors: {
		reason?: string;
		time: number;
		summary: {
			key: string;
			ic: number | null;
			n: number;
			rows: {
				symbol: string;
				value: number | null;
				z: number | null;
				rank: number | null;
			}[];
		}[];
		hits: Point;
		signals: { symbol: string; time: number; rule: string; value: number }[];
		correlations: Matrix;
		releases: { time: number; signal: number | null }[];
	};
};
const fmt = (x: number | null, d = 3) =>
	x == null ? "N/A" : x.toLocaleString("en-US", { maximumFractionDigits: d });
const pct = (x: number | null) => (x == null ? "N/A" : `${fmt(100 * x, 2)}%`);
const when = (x: number) =>
	new Date(1000 * x).toISOString().slice(0, 16).replace("T", " ");
const names: Record<string, string> = {
	momentum: "動能",
	strength: "相對強度",
	value: "價值 B/P",
	quality: "品質 ROE",
	lowVol: "低波動",
	volume: "相對量",
	liquidity: "流動性",
	flow: "ETH 主動量差比",
	volumeChange: "ETH 分鐘成交量變化",
	activeBuy: "主動量失衡",
	funding: "BTC 資金費率",
	crowded: "高費率",
	perpetual: "BTC 永續收盤",
	interest: "BTC 未平倉量",
	basis: "BTC 期現溢價",
	leverageWatch: "增倉溢價",
	filings: "IBM 申報",
	depth: "BTC 永續委託簿失衡 ±1%",
	spread: "LTC 永續最佳買賣價差",
};
const dirs = ["強跌", "弱跌", "區間", "弱升", "強升"];
const colors = ["#ff657d", "#f9a882", "#8296b4", "#63abfb", "#4ee2bd"];
const zone = (d: Dataset) =>
	d.source.startsWith("eq-")
		? /^eq-T(WSE|PEX)-/.test(d.source)
			? "TW"
			: "US"
		: "SPOT";
async function api<T>(path: string, body?: unknown): Promise<T> {
	const r = await fetch(`/api/${path}`, {
		method: body ? "POST" : "GET",
		headers: { "Content-Type": "application/json", "X-QuantLab": "research" },
		body: JSON.stringify(body),
	});
	const v = await r.json();
	if (!r.ok)
		throw Error(
			typeof v.detail === "string" ? v.detail : "請檢查參數與資料期間",
		);
	return v;
}
function Timeline({
	rows,
	labels,
}: {
	rows: Point[];
	labels: Record<string, string>;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const [i, set] = useState(rows.length - 1);
	const bar = rows[i];
	useEffect(() => {
		const el = canvas.current;
		const g = el?.getContext("2d");
		if (!el || !g) return;
		function draw(c: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
			const w = c.clientWidth,
				h = 244,
				dx = w / rows.length;
			c.width = w * 2;
			c.height = 2 * (h + 44);
			ctx.scale(2, 2);
			const min = Math.min(...rows.map((r) => r.bar_low)),
				max = Math.max(...rows.map((r) => r.bar_high));
			const y = (v: number) => 12 + ((max - v) / (max - min || 1)) * (h - 24);
			rows.forEach((r, j) => {
				const x = dx * j;
				ctx.fillStyle = `${r.direction == null ? "#747983" : colors[r.direction + 2]}33`;
				ctx.fillRect(x, 0, dx + 0.2, h);
				ctx.fillStyle = r.bar_close >= r.bar_open ? "#65efd0" : "#ff748e";
				ctx.fillRect(
					x + dx * 0.5,
					y(r.bar_high),
					Math.min(dx, 1),
					y(r.bar_low) - y(r.bar_high),
				);
				ctx.fillRect(
					x + dx * 0.16,
					y(Math.max(r.bar_close, r.bar_open)),
					dx * 0.7,
					Math.max(1, Math.abs(y(r.bar_open) - y(r.bar_close))),
				);
				[
					r.high ? "#feba69" : r.low ? "#65acff" : "#243142",
					r.expand ? "#bc96ff" : r.contract ? "#35c9d2" : "#243142",
					r.illiquid ? "#ff687d" : "#243142",
				].forEach((v, k) => {
					ctx.fillStyle = v;
					ctx.fillRect(x, h + 5 + k * 13, dx + 0.3, 9);
				});
			});
			ctx.fillStyle = "#ffffffaa";
			ctx.fillRect((i + 0.5) * dx, 0, 1, h + 44);
		}
		const obs = new ResizeObserver(() => draw(el, g));
		obs.observe(el);
		return () => obs.disconnect();
	}, [rows, i]);
	return (
		<div className="box">
			<div className="axLine">
				<h2>狀態時序</h2>
				<small>
					{when(bar.time)} UTC · 持續 {bar.age ?? "—"} 根
				</small>
			</div>
			<div className="axLine">
				{dirs.map((d, j) => (
					<b key={d} style={{ color: colors[j] }}>
						● {d}
					</b>
				))}
				<small>灰底待確認</small>
			</div>
			<canvas
				aria-label="市場狀態 K 線"
				ref={canvas}
				onPointerMove={(e) =>
					set(
						Math.max(
							0,
							Math.min(
								rows.length - 1,
								Math.floor(
									(e.nativeEvent.offsetX / e.currentTarget.clientWidth) *
										rows.length,
								),
							),
						),
					)
				}
			/>
			<div className="axLine">
				<small>{when(rows[0].time).slice(0, 10)}</small>
				<small>{when(rows.at(-1)?.time ?? 0).slice(0, 10)}</small>
			</div>
			<input
				aria-label="檢視時點"
				type="range"
				min="0"
				max={rows.length - 1}
				value={i}
				onChange={(e) => set(+e.target.value)}
			/>
			<div className="axLine">
				<b>
					{Object.keys(labels)
						.filter((k) => bar[k])
						.map((k) => labels[k])
						.join(" · ") || "待確認"}
				</b>
				研究收 {fmt(bar.bar_close)}　原收 {fmt(bar.bar_raw)}　ATR{" "}
				{fmt(bar.atrPct)}%　百分位 {fmt(bar.percentile, 1)}
			</div>
			<small>
				由上而下　橙高波動／藍低波動　紫擴張／青收縮　紅量異常。背景依確認時點著色，股票使用因果調整價。
			</small>
		</div>
	);
}
function Line({ values }: { values: number[] }) {
	const min = Math.min(...values),
		max = Math.max(...values);
	return (
		<svg
			role="img"
			aria-label={`範圍 ${fmt(min, 6)} 至 ${fmt(max, 6)}`}
			viewBox="0 0 600 96"
			preserveAspectRatio="none"
		>
			<title>
				{fmt(min, 6)} ~ {fmt(max, 6)}
			</title>
			<polyline
				fill="none"
				stroke="currentColor"
				points={values
					.map((x, i) =>
						[
							(i * 600) / (values.length - 1 || 1),
							90 - (84 * (x - min)) / (max - min || 1),
						].join(","),
					)
					.join(" ")}
			/>
		</svg>
	);
}
function Grid({ m }: { m: Matrix }) {
	return (
		<div className="axScroll">
			<table>
				<thead>
					<tr>
						<th>ρ</th>
						{m.names.map((k) => (
							<th key={k}>{names[k] ?? k}</th>
						))}
					</tr>
				</thead>
				<tbody>
					{m.names.map((k, i) => (
						<tr key={k}>
							<th>{names[k] ?? k}</th>
							{m.names.map((n, j) => {
								const x = m.values[i][j];
								return (
									<td
										key={n}
										style={{
											background:
												x == null
													? ""
													: `rgba(${x > 0 ? "50,212,176" : "254,99,130"},${Math.abs(x) * 0.34})`,
										}}
									>
										{fmt(x, 2)}
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
function Panels({ r }: { r: Analysis }) {
	const q = r.pair,
		f = r.factors;
	return (
		<>
			<Timeline rows={r.states} labels={r.labels} />
			<div className="axTiles">
				{Object.entries(r.labels).map(([k, v]) => (
					<div key={k}>
						{v}
						<strong>{r.counts[k]}</strong>
					</div>
				))}
			</div>
			<div className="box">
				<h2>方向分解 · 扣費後</h2>
				<div className="axScroll">
					<table>
						<thead>
							<tr>
								{["策略", "整段", "交易", "費稅", ...dirs].map((x) => (
									<th key={x}>{x}</th>
								))}
							</tr>
						</thead>
						<tbody>
							{r.performance.map((p) => (
								<tr key={p.key}>
									<th>{p.key}</th>
									<td>{pct(p.total)}</td>
									<td>{p.trades}</td>
									<td>{fmt(p.fees)}</td>
									{p.breakdown.map((a) => (
										<td key={a.code}>
											{pct(a.total)}
											<br />
											<small>{a.bars} 根</small>
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
				<small>
					以前一收盤方向歸屬下一期帳本報酬，分組複利不可相加。未確認期只計入整段。現股公司行為可能不全。
				</small>
			</div>
			<div className="box">
				<h2>配對價差 · 僅研究</h2>
				{!q || q.reason ? (
					<p>{q?.reason ?? "加選同市場商品以啟用"}</p>
				) : (
					<>
						<div className="axLine">
							首兩檔 · log 價比　{q.n} 共同時點　相關失效 {q.breaks} 次
						</div>
						<Line values={q.rows.map((x) => x.spread)} />
						<div className="axLine">
							Engle–Granger　
							{q.test.reason ?? `t ${fmt(q.test.t)}　p ${fmt(q.test.p, 5)}`} ·
							全期診斷
						</div>
						<div className="axScroll">
							<table>
								<thead>
									<tr>
										{[
											"確認 UTC",
											"價差",
											"Z",
											"β",
											"殘差",
											"殘差 Z",
											"ρ",
											"失效",
											"配對",
											"對沖",
										].map((x) => (
											<th key={x}>{x}</th>
										))}
									</tr>
								</thead>
								<tbody>
									{q.rows
										.slice()
										.reverse()
										.map((x) => (
											<tr key={x.time}>
												<th>{when(x.time)}</th>
												{[
													"spread",
													"z",
													"beta",
													"residual",
													"rz",
													"corr",
													"lost",
													"pair",
													"hedge",
												].map((k) => (
													<td key={k}>{fmt(x[k], 4)}</td>
												))}
											</tr>
										))}
								</tbody>
							</table>
						</div>
					</>
				)}
				<h3>同期報酬相關</h3>
				<Grid m={r.correlation} />
			</div>
			<div className="box">
				<h2>因子排名與有效性</h2>
				{f.reason ?? (
					<>
						<small>
							有限集合 · {when(f.time)} UTC · IC
							為下期報酬秩相關均值，至少三檔。無資料或無變異顯示 N/A。
						</small>
						<div className="axScroll">
							<table>
								<thead>
									<tr>
										<th>因子</th>
										<th>IC / 期數</th>
										{f.summary[0].rows.map((a) => (
											<th key={a.symbol}>{a.symbol} · 排名 / 值 / Z</th>
										))}
									</tr>
								</thead>
								<tbody>
									{f.summary.map((x) => (
										<tr key={x.key}>
											<th>{names[x.key]}</th>
											<td>
												{fmt(x.ic)} / {x.n}
											</td>
											{x.rows.map((a) => (
												<td key={a.symbol}>
													{fmt(a.rank)} / {fmt(a.value, 5)} / {fmt(a.z)}
												</td>
											))}
										</tr>
									))}
								</tbody>
							</table>
						</div>
						<details>
							<summary>因子及申報訊號 · {f.signals.length}</summary>
							<div className="axScroll">
								<table>
									<thead>
										<tr>
											<th>確認 UTC</th>
											<th>商品</th>
											<th>規則</th>
											<th>觸發值</th>
										</tr>
									</thead>
									<tbody>
										{f.signals
											.slice()
											.reverse()
											.map((a) => (
												<tr key={`${a.symbol}-${a.time}-${a.rule}`}>
													<th>{when(a.time)}</th>
													<td>{a.symbol}</td>
													<td>{a.rule}</td>
													<td>{fmt(a.value, 6)}</td>
												</tr>
											))}
									</tbody>
								</table>
							</div>
						</details>
						<h3>標準化因子相關</h3>
						<Grid m={f.correlations} />
						{f.releases?.map((a) => (
							<p key={a.time}>
								申報後確認 {when(a.time)} UTC · 動能 {pct(a.signal)}
							</p>
						))}
					</>
				)}
			</div>
			<details>
				<summary>行情版本</summary>
				{Object.entries(r.versions).map(([k, x]) => (
					<p key={k}>
						{k} {x}
					</p>
				))}
			</details>
		</>
	);
}
function Sources({ feed, r }: { feed: Feed; r?: Analysis }) {
	const [expanded, expand] = useState<Record<string, boolean>>({});
	const hits: Record<string, number | undefined> = { ...r?.factors.hits };
	const pairs = r?.pair?.rows;
	for (const k of ["pair", "hedge"])
		if (pairs?.some((x) => x[k] != null))
			hits[k] = pairs.filter((x) => x[k]).length;
	for (const k of ["crowded", "leverageWatch", "activeBuy"])
		hits[k] = feed.micro[k]?.hits;
	if (
		!r?.factors.summary
			?.find((a) => a.key === "strength")
			?.rows.some((x) => x.value != null)
	) {
		delete hits.relative;
		delete hits.leaders;
	}
	if (!r?.factors.releases?.some((x) => x.signal != null)) delete hits.events;
	if (
		!r?.factors.summary
			?.find((a) => a.key === "value")
			?.rows.some((x) => x.value != null)
	)
		delete hits.fundamentals;
	return (
		<>
			<div className="box">
				<h2>研究範本 · 12</h2>
				<small>
					前三項可於策略工坊、研究及統計驗證中心使用。其餘為訊號次數，未模擬雙腿、放空或合約。
				</small>
				{feed.definitions.map(([k, n, rule, limit], i) => (
					<div className="axItem" key={k}>
						<div>
							<b>{n}</b> · {limit}
							<small>{rule}</small>
						</div>
						<strong>
							{i < 3
								? "可回測"
								: hits[k] == null
									? "資料不足"
									: `僅訊號 ${hits[k]}`}
						</strong>
					</div>
				))}
			</div>
			<div className="box">
				<h2>進階資料 · 獨立樣本</h2>
				<small>
					Binance 2024 年 1 月 1 日 UTC，費率涵蓋整月。ETH
					為現貨，深度、報價與合約指標為 USDⓈ-M。價差取每分鐘最後報價。
				</small>
				{Object.entries(names)
					.slice(7)
					.map(([k, v]) => {
						const x = feed.micro[k],
							s = feed.sources[k];
						return (
							<details
								key={k}
								onToggle={(e) => {
									const open = e.currentTarget.open;
									expand((old) => ({ ...old, [k]: open }));
								}}
							>
								<summary>
									{v}　
									{!s && !x
										? "未啟用"
										: (s ? `${fmt(s.count)} 筆 ` : "") +
											(x ? `${fmt(x.n)} 時點` : "")}
								</summary>
								{s && (
									<small>
										<a href={s.source}>{s.source}</a> · {s.version}
									</small>
								)}
								{x && expanded[k] && (
									<>
										<Line values={x.samples.map((p) => p[1])} />
										<small>最近 {fmt(x.last, 7)} · 依觀測順序</small>
										<div className="axScroll">
											<table>
												<tbody>
													{x.samples.map(([t, y]) => (
														<tr key={t}>
															<th>
																{new Date(1000 * t).toISOString().slice(0, 19)}{" "}
																UTC
															</th>
															<td>{fmt(y, 8)}</td>
														</tr>
													))}
												</tbody>
											</table>
										</div>
									</>
								)}
							</details>
						);
					})}
			</div>
			<div className="box">
				<h2>IBM · SEC 事件時間軸</h2>
				<small>
					依正式申報日，次日美東零時起可用。未驗證的公告及經濟資料停用。
				</small>
				{!feed.events.length && <p>尚無已核實申報</p>}
				{feed.events.map((e) => (
					<div key={e.version} className="axItem">
						<div>
							<b>
								{e.published_date}　{e.form}
							</b>{" "}
							· 截至 {e.period}
							<small>
								{e.version} · 可用 {e.available_at}
							</small>
						</div>
						<div>
							每股淨值 {fmt(e.book)}
							<small>年化 ROE {pct(e.quality)}</small>
						</div>
					</div>
				))}
			</div>
		</>
	);
}
const defaults = {
	window: 20,
	confirm: 2,
	dwell: 3,
	pause: 2,
	risk: 1,
	cash: 100000,
};
const fields = {
	window: "因子與配對窗口",
	confirm: "連續確認",
	dwell: "最短持續",
	pause: "轉換暫停",
	risk: "動態風控",
	cash: "初始資金",
};
const id = (d: Dataset) => [d.symbol, d.source, d.frame].join(" · ");
export default function Advanced({
	onInstrument,
	preset,
	jump,
}: {
	onInstrument?: (x: Dataset, a: string, b: string) => void;
	preset?: { dataset: Dataset; start: string; end: string };
	jump: (n: number, v?: boolean) => void;
}) {
	const [all, list] = useState<Dataset[]>([]),
		[assets, pick] = useState<Dataset[]>([]),
		[start, from] = useState(""),
		[end, to] = useState("");
	const [params, set] = useState(defaults),
		[feed, update] = useState<Feed>(),
		[r, report] = useState<Analysis>(),
		[msg, say] = useState(""),
		[busy, wait] = useState(false);
	const [options, load] = useState<string[]>([]),
		[keys, choose] = useState(["StateTrend", "StateRange", "StateBreak"]);
	const first = assets[0];
	useEffect(() => {
		if (first) onInstrument?.(first, start, end);
	}, [first, onInstrument, start, end]);
	const select = useCallback((d: Dataset, peers: Dataset[] = []) => {
		pick([d, ...peers]);
		from(d.start.slice(0, 10));
		to(
			new Date(
				Math.min(
					Date.parse(d.end) - 1,
					Date.parse(d.start) +
						Math.min(
							366,
							{ "1m": 3, "5m": 17, "15m": 52, "1h": 200 }[d.frame] ?? 366,
						) *
							86400000 -
						1,
				),
			)
				.toISOString()
				.slice(0, 10),
		);
		set({ ...defaults, cash: zone(d) === "TW" ? 5000000 : 100000 });
		report(undefined);
	}, []);
	useEffect(() => {
		market<Overview>("overview?equities=true")
			.then(({ datasets: a }) => {
				list(a);
				const btc = a.find(
					(d) =>
						d.symbol === "BTCUSDT" &&
						d.source === "binance" &&
						d.frame === "1d",
				);
				if (preset) {
					const d = a.find((x) => id(x) === id(preset.dataset));
					if (d) {
						select(d);
						from(preset.start);
						const maxDays =
							(
								{
									"1m": 3,
									"5m": 17,
									"15m": 52,
									"1h": 208,
									"4h": 833,
								} as Record<string, number>
							)[d.frame] ?? 5000;
						const last = new Date(
							Date.parse(preset.start) + 86400000 * maxDays - 1,
						)
							.toISOString()
							.slice(0, 10);
						to(preset.end > last ? last : preset.end);
						if (preset.end > last)
							say("狀態分析上限 5,000 根，本次先載入至 " + last);
						return;
					}
				}
				if (btc)
					select(
						btc,
						a.filter(
							(d) =>
								d.symbol === "ETHUSDT" &&
								d.frame === "1d" &&
								d.source === "binance",
						),
					);
				else if (a.length) select(a[0]);
			})
			.catch((e) => say(e.message));
		api<Feed>("advanced/feeds")
			.then(update)
			.catch((e) => say(e.message));
		api<{ templates: { key: string }[] }>("strategies")
			.then((t) => load(t.templates.map((x) => x.key)))
			.catch((e) => say(e.message));
	}, [select, preset]);
	async function run(group?: string) {
		wait(true);
		say("");
		report(undefined);
		try {
			if (group) {
				const synced = await api<{ failed: string[] }>(
					`advanced/sync/${group}`,
					{},
				);
				update(await api<Feed>("advanced/feeds"));
				say(
					synced.failed.length
						? `無法同步，保留已驗證版本 · ${synced.failed.join(", ")}`
						: "已核對並同步",
				);
			} else {
				const { window, cash, ...settings } = params;
				report(
					await api<Analysis>("advanced/study", {
						assets: assets.map(({ symbol, source, frame }) => ({
							symbol,
							source,
							frame,
						})),
						start,
						end,
						window,
						cash,
						settings,
						strategies: keys,
					}),
				);
			}
		} catch (e) {
			say(String(e));
		} finally {
			wait(false);
		}
	}
	return (
		<section className="ax">
			<div className="axLine">
				<b>進階研究　/　M09</b>
				<button type="button" onClick={() => jump(2)}>
					編輯規則
				</button>
				<button type="button" onClick={() => jump(4)}>
					參數研究
				</button>
				<button type="button" onClick={() => jump(4, true)}>
					統計驗證
				</button>
			</div>
			<fieldset
				className="box"
				disabled={busy}
				onChange={() => report(undefined)}
			>
				{first ? (
					<>
						<div className="axInputs">
							<label>
								主要商品
								<select
									value={id(first)}
									onChange={(e) => {
										const d = all.find((x) => id(x) === e.target.value);
										if (d) select(d);
									}}
								>
									{all.map((d) => (
										<option key={id(d)}>{id(d)}</option>
									))}
								</select>
							</label>
							<label>
								起日
								<input
									type="date"
									value={start}
									onChange={(e) => from(e.target.value)}
								/>
							</label>
							<label>
								迄日
								<input
									type="date"
									value={end}
									onChange={(e) => to(e.target.value)}
								/>
							</label>
						</div>
						<div className="axLine">
							同市場比較
							{all
								.filter(
									(d) =>
										zone(d) === zone(first) &&
										d.frame === first.frame &&
										d.symbol !== first.symbol,
								)
								.map((d) => (
									<label key={id(d)}>
										<input
											type="checkbox"
											checked={assets.includes(d)}
											disabled={
												!assets.includes(d) &&
												(assets.length >= 8 ||
													assets.some((x) => x.symbol === d.symbol))
											}
											onChange={(e) =>
												pick(
													e.target.checked
														? [...assets, d]
														: assets.filter((x) => x !== d),
												)
											}
										/>
										{d.symbol} · {d.source}
									</label>
								))}
						</div>
						<details>
							<summary>
								模型與策略 · {keys.length} 組　確認 {params.confirm} 根　最短{" "}
								{params.dwell} 根　暫停 {params.pause} 根
							</summary>
							<div className="axInputs">
								{(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
									<label key={k}>
										{fields[k]}
										<input
											type="number"
											value={params[k]}
											onChange={(e) => set({ ...params, [k]: +e.target.value })}
										/>
									</label>
								))}
							</div>
							<small>
								風控 1 開 0 關，依前一期相對波動縮小部位並放寬保護距離。停損
								5%、停利 12%，可選 1–6 組。狀態參數只影響包含 Regime 的規則。
							</small>
							<div className="axLine">
								{options.map((k) => (
									<label key={k}>
										<input
											type="checkbox"
											checked={keys.includes(k)}
											disabled={keys.length >= 6 && !keys.includes(k)}
											onChange={(e) =>
												choose(
													e.target.checked
														? [...keys, k]
														: keys.filter((x) => x !== k),
												)
											}
										/>
										{k}
									</label>
								))}
							</div>
						</details>
						<div className="axLine">
							<button
								type="button"
								className="axRun"
								disabled={!keys.length}
								onClick={() => run()}
							>
								分析市場狀態
							</button>
							<small>最多 5,000 根 · 查閱將記錄樣本接觸，請避開保留集</small>
						</div>
					</>
				) : (
					<button type="button" onClick={() => jump(1)}>
						前往市場中心取得行情
					</button>
				)}
			</fieldset>
			{busy && <p role="status">核對資料與計算中…</p>}
			{msg && <p role="alert">{msg}</p>}
			{r && (
				<>
					<div className="axLine">
						<h2>{assets.map((d) => d.symbol).join(" / ")}</h2> {first.frame} ·{" "}
						{r.states.length} 根 · {r.switches} 次轉換
					</div>
					<Panels r={r} />
				</>
			)}
			<div className="axLine">
				<button type="button" disabled={busy} onClick={() => run("binance")}>
					同步 Binance 公開樣本
				</button>
				<button type="button" disabled={busy} onClick={() => run("sec")}>
					同步 SEC 申報
				</button>
			</div>
			{feed && <Sources feed={feed} r={r} />}
		</section>
	);
}
