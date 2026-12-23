import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
	Play,
	History,
	SlidersHorizontal,
	ChartNoAxesCombined,
} from "lucide-react";
import type { IChartApi } from "lightweight-charts";
import { market, type Overview, type Dataset } from "./market";
import { frames, timestamp } from "./chartApi";
import Plot from "./Plot";
import "./backtest.css";

const base = "/api/backtests";
export const initial = {
	symbol: "",
	frame: "1h",
	source: "",
	start: "",
	end: "",
	engine: "event",
	strategy: "SMA",
	signal_frame: "",
	fast: 10,
	slow: 30,
	period: 14,
	lower: 30,
	upper: 70,
	cash: 10000,
	size: 95,
	maker: 5,
	taker: 10,
	slip: 2,
	spread: 2,
	participation: 5,
	tick: 0.01,
	lot: 0.00001,
	minimum: 5,
	order: "market",
	offset: 10,
	ttl: 5,
	stop: 0,
	take: 0,
	policy: "stop",
	benchmark: "Hold",
	seed: 42,
};
type Config = typeof initial & {
    reference?:string|null;
	program?: import("./RuleEditor").Program | null;
	revision?: number | null;
};
export type Job = {
	id: number;
	spec: Config;
	status: string;
	progress: number;
	error: string;
	created: string;
};
export type Row = {
	time: number;
	open: number;
	high: number;
	low: number;
	close: number;
	volume: number;
	equity: number;
	benchmark: number;
	hold: number;
	drawdown: number;
	cash: number;
	position: number;
};
type Fill = {
	order: number;
	buy: boolean;
	kind: string;
	time: number;
	price: number;
	qty: number;
	maker: boolean;
	fee: number;
	cash: number;
	position: number;
};
export type Report = {
	corporate?: {
		ex: string;
		kind: string;
		shares: number;
		average: number;
		income: number;
	}[];
	diagnosis?: {
		reason: string;
		valid: number;
		signals: number;
		blocked: number;
	};
	description?: Record<string, string>;
	strategyHash?: string;
	ruleHash?: string;
	strategyVersion?: string;
	priceActionVersion?: string;
	coverageWarning: boolean;
	spec: Config;
	stats: Record<string, number | null>;
	fills: Fill[];
	orders: {
		trigger?: string;
		confirmed_at?: number;
		reference: number;
		checks?: {
			rule: string;
			left: number | null;
			right: number | null;
			previous: (number | null)[] | null;
			section: string;
			met: boolean | null;
		}[];
		id: number;
		time: number;
		kind: string;
		buy: boolean;
		qty: number;
		remaining: number;
		status: string;
		reason: string;
		limit: number | null;
	}[];
	trades: { entry: number; exit: number; net: number; seconds: number }[];
	hash: string;
	ambiguities: number[];
	benchmark: { fills: Fill[] };
	manifest: { base: string };
	engineVersion: string;
};
const labels: Record<string, string> = {
	total: "總報酬率",
	annual: "年化報酬",
	net: "淨利",
	profit: "總獲利",
	loss: "總虧損",
	winRate: "勝率",
	avgWin: "平均獲利",
	avgLoss: "平均虧損",
	payoff: "盈虧比",
	factor: "Profit Factor",
	expectancy: "期望值",
	sharpe: "Sharpe",
	sortino: "Sortino",
	calmar: "Calmar",
	drawdown: "最大回撤",
	duration: "最長回撤 · 秒",
	volatility: "年化波動",
	trades: "完整交易",
	holding: "平均持倉 · 秒",
	exposure: "平均資金曝險",
	timeInMarket: "持倉時間比",
	turnover: "換手倍數",
	fees: "手續費",
	slippage: "滑價",
	spread: "價差成本",
};
const pct = new Set([
	"total",
	"annual",
	"winRate",
	"drawdown",
	"volatility",
	"exposure",
	"timeInMarket",
]);
const num = (n: number | null, d = 4) =>
	n == null ? "N/A" : n.toLocaleString("en-US", { maximumFractionDigits: d });
const date = (t: number) => timestamp(t, "UTC");
const noop = () => {};
export async function api<T>(path = "", body?: object): Promise<T> {
	const r = await fetch(
		base + path,
		body
			? {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						"X-QuantLab": "research",
					},
					body: JSON.stringify(body),
				}
			: {},
	);
	const d = await r.json();
	if (!r.ok)
		throw Error(
			typeof d.detail === "string"
				? d.detail
				: "請核對數值、快慢線、指標週期及日期",
		);
	return d;
}
const Chart = memo(function Chart({
	report: r,
	bars,
}: {
	report: Report;
	bars: Row[];
}) {
	const control = useRef<IChartApi | null>(null);
	const [at, hover] = useState(-1);
	const b = bars[at] ?? bars[bars.length - 1];
	const [model] = useState(() => ({
		data: {
			bars,
			snapshot: r.hash,
			priceBasis: r.spec.source.startsWith("eq-") ? "equity" : "raw",
			more: false,
			step: bars[1].time - bars[0].time,
			studies: [],
		},
		lines: [],
		meta: [],
		performance: { fills: r.fills, bars, cash: r.spec.benchmark === "Cash" },
	}));
	return (
		<>
			<div className="btLine">
				<small>{date(b.time)} UTC</small> 收 {num(b.close, 8)} ·
				<span>資產 {num(b.equity, 2)}</span>
				<b>持有 {num(b.hold, 2)}</b>
				<em>回撤 {num(b.drawdown * 100, 2)}%</em>
				{r.spec.benchmark === "Cash" && <>現金 {num(b.benchmark)}</>}
			</div>
			<Plot
				{...model}
				control={control}
				zone="UTC"
				older={noop}
				hover={hover}
			/>
			<div className="btLine">
				<small>B 買入 · S 賣出　｜　量　／　資產與基準　／　回撤 %</small>
				<button
					type="button"
					onClick={() => control.current?.timeScale().fitContent()}
				>
					全期間
				</button>
			</div>
		</>
	);
});
export function Results({
	id,
	report: r,
	bars,
}: {
	id: number;
	report: Report;
	bars: Row[];
}) {
	const [tab, set] = useState("成交");
	const s = r.spec;
	const [limit, more] = useState(80);
	const cell = (key: string) => {
		const v = r.stats[key];
		return (
			<div key={key}>
				{labels[key]}
				<strong>
					{v == null ? "N/A" : pct.has(key) ? `${num(v * 100, 2)}%` : num(v, 2)}
				</strong>
			</div>
		);
	};
	return (
		<div className="btResult">
			<div className="btLine">
				<h2>
					<ChartNoAxesCombined />
					{s.symbol} · {s.frame}
				</h2>
				<small>
					#{id}　{s.program?.name ?? s.strategy} ·
					{s.engine === "event" ? "事件式 · 正式模擬" : "向量化 · 初篩"} ·
					{bars.length.toLocaleString()} 根
				</small>
			</div>
			<div className="btStats">
				{["total", "net", "drawdown", "sharpe", "trades"].map(cell)}
			</div>
			<div className="btCard">
				<Chart report={r} bars={bars} />
				<small>
					{date(bars[0].time)} — {date(bars.at(-1)?.time ?? 0)} UTC　·
					{r.ambiguities.length} 根歧義，
					{s.policy === "stop" ? "停損優先" : "最低價"}　·　期末持倉{" "}
					{num(bars.at(-1)?.position ?? 0, 10)}
				</small>
				{r.corporate && (
					<details>
						<summary>現股原價帳本 · 公司行為 {r.corporate.length} 筆</summary>
						<p>無完整總報酬認證。可用現金、應收款與部位請見 ledger.csv。</p>
						{r.corporate.map((e) => (
							<p key={e.ex + e.kind}>
								{e.ex} · {e.kind}　{e.shares} 股 · 均價 {num(e.average)} · 股息{" "}
								{num(e.income)}
							</p>
						))}
					</details>
				)}
				{r.coverageWarning && (
					<p>首尾日期未完整覆蓋，績效僅按上列實際時段統計。</p>
				)}
				{!r.benchmark.fills.length && (
					<p>買入持有未成交，請檢查資金與交易限制。</p>
				)}
				{!r.fills.length && <p>本次沒有成交，請檢查暖機、訊號與訂單。</p>}
			</div>
			<div className="btCard">
				{r.diagnosis && (
					<>
						<h2>訊號診斷</h2>
						<p>
							{r.diagnosis.reason} · 有效 {r.diagnosis.valid} 根 · 進場訊號{" "}
							{r.diagnosis.signals} 根 · 拒單 {r.diagnosis.blocked} 筆
						</p>
						<details>
							<summary>觸發紀錄與指標數值（{r.orders.length} 筆訂單）</summary>
							{Object.entries(r.description ?? {}).map(([k, v]) => (
								<p key={k}>
									{k} · {v}
								</p>
							))}
							<div className="btScroll">
								{r.orders.slice(0, limit).map((o) => (
									<details key={o.id}>
										<summary>
											#{o.id} {date(o.time)} {o.trigger} · {o.status} {o.reason}
										</summary>
										<p>
											參考價 {num(o.reference, 8)}　
											{o.confirmed_at
												? `訊號確認 ${date(o.confirmed_at)}`
												: "保護或時間條件"}
										</p>
										{o.checks?.map((x, i) => (
											<p key={x.rule + String(i)}>
												{x.section} · {x.rule}　
												{x.met == null ? "N/A" : x.met ? "成立" : "未成立"}　
												{num(x.left, 8)} / {num(x.right, 8)}　前值{" "}
												{x.previous?.map((v) => num(v, 8)).join(" / ")}
											</p>
										))}
									</details>
								))}
							</div>
							{limit < r.orders.length && (
								<button type="button" onClick={() => more(limit + 80)}>
									更多訊號
								</button>
							)}
							<pre>
								{JSON.stringify(
									{
										strategyVersion: r.strategyVersion,
										strategyHash: r.strategyHash,
										ruleHash: r.ruleHash,
									},
									null,
									2,
								)}
							</pre>
						</details>
					</>
				)}
				<h2>績效與費用</h2>
				<small>
					基準報酬　買入持有{" "}
					{num((bars[bars.length - 1].hold / s.cash - 1) * 100, 2)}%　
					{s.benchmark === "Cash" ? "現金 0%" : ""}　·　成交 {r.fills.length}{" "}
					筆　·　拒單 {r.orders.filter((x) => x.status === "rejected").length}{" "}
					筆
				</small>
				<div className="btStats all">{Object.keys(labels).map(cell)}</div>
				<small>
					365 日 · 無風險利率 0% · 資產含未實現損益 · 金額使用報價幣 · N/A
					表示樣本不足或比率未定義
				</small>
			</div>
			<div className="btCard">
				<div className="btLine">
					{["成交", "訂單", "完整交易", "資金帳本"].map((t) => (
						<button
							key={t}
							type="button"
							aria-pressed={tab === t}
							onClick={() => {
								set(t);
								more(80);
							}}
						>
							{t}
						</button>
					))}
				</div>
				<div className="btScroll">
					<table>
						<thead>
							<tr>
								{(
									{
										成交: "UTC 方向 類型 價格 數量 費率別 費用 現金 持倉",
										訂單: "UTC 方向 類型 限價 數量 剩餘 狀態 原因",
										完整交易: "進場 出場 秒 淨利",
										資金帳本: "UTC 現金 持倉 資產 買入持有 回撤%",
									}[tab] ?? ""
								)
									.split(" ")
									.map((x) => (
										<th key={x}>{x}</th>
									))}
							</tr>
						</thead>
						<tbody>
							{tab === "成交"
								? r.fills.slice(0, limit).map((f) => (
										<tr key={`${f.order}-${f.time}`}>
											<td>{date(f.time)}</td>
											<td>{f.buy ? "買" : "賣"}</td>
											<td>{f.kind}</td>
											<td>{num(f.price, 12)}</td>
											<td>{num(f.qty, 12)}</td>
											<td>{f.maker ? "Maker" : "Taker"}</td>
											<td>{num(f.fee, 8)}</td>
											<td>{num(f.cash)}</td>
											<td>{num(f.position, 12)}</td>
										</tr>
									))
								: tab === "訂單"
									? r.orders.slice(0, limit).map((o) => (
											<tr key={o.id}>
												<td>{date(o.time)}</td>
												<td>{o.buy ? "買" : "賣"}</td>
												<td>{o.kind}</td>
												<td>{num(o.limit, 12)}</td>
												<td>{num(o.qty, 12)}</td>
												<td>{num(o.remaining, 12)}</td>
												<td>{o.status}</td>
												<td>{o.reason}</td>
											</tr>
										))
									: tab === "完整交易"
										? r.trades.slice(0, limit).map((t) => (
												<tr key={t.entry}>
													<td>{date(t.entry)}</td>
													<td>{date(t.exit)}</td>
													<td>{t.seconds}</td>
													<td>{num(t.net)}</td>
												</tr>
											))
										: bars.slice(0, limit).map((b) => (
												<tr key={b.time}>
													<td>{date(b.time)}</td>
													<td>{num(b.cash)}</td>
													<td>{num(b.position, 12)}</td>
													<td>{num(b.equity)}</td>
													<td>{num(b.hold)}</td>
													<td>{num(b.drawdown * 100)}</td>
												</tr>
											))}
						</tbody>
					</table>
				</div>
				{limit <
					({
						成交: r.fills,
						訂單: r.orders,
						完整交易: r.trades,
						資金帳本: bars,
					}[tab]?.length ?? 0) && (
					<button type="button" onClick={() => more(limit + 80)}>
						更多明細
					</button>
				)}
				<div className="btLine">
					{[
						"fills.csv",
						"orders.csv",
						"trades.csv",
						"ledger.csv",
						"report.json",
						...(r.priceActionVersion ? ["patterns.jsonl.gz"] : []),
					].map((f) => (
						<a href={`${base}/${id}/${f}`} key={f} download={f}>
							{f}
						</a>
					))}
				</div>
				<details>
					<summary>重現參數與資料版本</summary>
					<pre>
						{JSON.stringify(
							{ engineVersion: r.engineVersion, hash: r.hash, ...s },
							null,
							2,
						)}
					</pre>
				</details>
			</div>
			<small>
				TradingView Lightweight Charts™ · Copyright (с) 2025{" "}
				<a href="https://www.tradingview.com/">TradingView, Inc.</a>
			</small>
		</div>
	);
}
const status: Record<string, string> = {
	done: "完成",
	running: "運算中",
	cancelling: "取消中",
	cancelled: "已取消",
	failed: "失敗",
	interrupted: "已中斷",
};
export function choose(d: Dataset) {
	return {
		...(d.source.startsWith("eq-")
			? {
					cash: /^eq-(TWSE|TPEX)/.test(d.source) ? 5000000 : 100000,
					maker: 0,
					taker: 0,
				}
			: {}),
		symbol: d.symbol,
		source: d.source,
		frame: d.frame,
		start: d.start.slice(0, 10),
		end: new Date(Date.parse(d.end) - 1000).toISOString().slice(0, 10),
		signal_frame: "",
	};
}
export default function Backtest({
	manage,
	initialId,
}: {
	manage: () => void;
	initialId?: number;
}) {
	const [s, set] = useState(initial),
		[list, catalog] = useState<Dataset[]>([]),
		[jobs, history] = useState<Job[]>([]),
		[selected, select] = useState(initialId ?? 0),
		[result, show] = useState<{ id: number; report: Report; bars: Row[] }>(),
		[error, fail] = useState(""),
		[revision, refresh] = useState(0);
	const current = jobs.find((j) => j.id === selected) ?? jobs[0];
	const busy = jobs.find((j) => ["running", "cancelling"].includes(j.status));
	const done = current?.status === "done" ? current.id : 0;
	const onError = useCallback((e: Error) => fail(e.message), []);
	useEffect(() => {
		market<Overview>("overview?equities=true")
			.then((o) => {
				catalog(o.datasets);
				const d = o.datasets.find((x) => x.frame === "1h") ?? o.datasets[0];
				if (d) set((v) => ({ ...v, ...choose(d) }));
			})
			.catch(onError);
	}, [onError]);
	useEffect(() => {
		let live = true,
			timer: number;
		const poll = () =>
			api<Job[]>()
				.then((rows) => {
					if (!live) return;
					history(rows);
					if (rows.some((r) => ["running", "cancelling"].includes(r.status)))
						timer = window.setTimeout(poll, 400);
				})
				.catch(onError);
		if (revision >= 0) poll();
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [revision, onError]);
	useEffect(() => {
		let live = true;
		if (done)
			Promise.all([
				api<Report>(`/${done}/report.json`),
				api<Row[]>(`/${done}/bars.json`),
			])
				.then(([report, bars]) => {
					if (live) show({ id: done, report, bars });
				})
				.catch(onError);
		return () => {
			live = false;
		};
	}, [done, onError]);
	async function act(path = "") {
		fail("");
		try {
			const r = await api<{ id: number }>(
				path,
				path ? {} : { ...s, signal_frame: s.signal_frame || null },
			);
			select(r.id);
			refresh((v) => v + 1);
		} catch (e) {
			onError(e as Error);
			refresh((v) => v + 1);
		}
	}
	const field = (
		key: keyof typeof initial,
		name: string,
		options?: Record<string, string>,
	) => (
		<label htmlFor={key}>
			{name}
			{options ? (
				<select
					id={key}
					value={s[key]}
					onChange={(e) =>
						set({
							...s,
							[key]: e.target.value,
							...(key === "frame" ? { signal_frame: "" } : {}),
						})
					}
				>
					{Object.entries(options).map(([k, v]) => (
						<option value={k} key={k}>
							{v}
						</option>
					))}
				</select>
			) : (
				<input
					required
					step="any"
					type={key === "start" || key === "end" ? "date" : "number"}
					id={key}
					value={s[key]}
					onChange={(e) =>
						set({
							...s,
							[key]:
								e.target.type === "number" && e.target.value !== ""
									? Number(e.target.value)
									: e.target.value,
						})
					}
				/>
			)}
		</label>
	);
	return (
		<section className="bt">
			<div className="btLine">
				<h1>回測中心</h1>
				<small>現貨　／　只做多　／　無槓桿</small>
				<button type="button" onClick={manage}>
					市場資料
				</button>
			</div>
			{error && <p role="alert">{error}</p>}
			{busy && (
				<div className="btLine">
					<progress max={100} value={busy.progress} />
					{status[busy.status]} {busy.progress}%
					<button
						type="button"
						disabled={busy.status === "cancelling"}
						onClick={() => act(`/${busy.id}/cancel`)}
					>
						取消回測
					</button>
				</div>
			)}
			<div className="btGrid">
				<div className="btSide">
					<form
						className="btCard"
						onSubmit={(e) => {
							e.preventDefault();
							act();
						}}
					>
						<h2>
							<SlidersHorizontal />
							模擬設定
						</h2>
						{list.length ? (
							<>
								<label>
									商品與來源
									<select
										value={`${s.symbol}/${s.source}`}
										onChange={(e) => {
											const items = list.filter(
												(x) => `${x.symbol}/${x.source}` === e.target.value,
											);
											const d =
												items.find((x) => x.frame === s.frame) ?? items[0];
											if (d) set({ ...s, ...choose(d) });
										}}
									>
										{Array.from(
											new Set(list.map((d) => `${d.symbol}/${d.source}`)),
										).map((k) => (
											<option key={k} value={k}>
												{k.replace("/", " · ")}
											</option>
										))}
									</select>
								</label>
								<div className="btFields">
									{field(
										"frame",
										"K 線週期",
										Object.fromEntries(
											(s.source.startsWith("eq-") ? ["1d"] : frames).map(
												(f) => [f, f],
											),
										),
									)}
									{field("signal_frame", "訊號週期", {
										"": "同步",
										...Object.fromEntries(
											frames.slice(frames.indexOf(s.frame)).map((f) => [f, f]),
										),
									})}
									{field("start", "開始 UTC")}
									{field("end", "結束 UTC")}
								</div>
								{s.source.startsWith("eq-") && (
									<small>
										現股 ·
										原價成交，日單。自動套用整股、跳動、稅費、交割限制。Maker /
										Taker 為額外成本。公司行為可能不完整。
									</small>
								)}
								{field("engine", "回測引擎", {
									event: "事件式 · 正式模擬",
									vector: "向量化 · 快速初篩",
								})}
								{field("strategy", "驗證策略", {
									Hold: "Buy and Hold",
									SMA: "SMA 雙均線",
									EMA: "EMA 雙均線",
									RSI: "RSI 均值回歸",
									Donchian: "Donchian 突破",
								})}
								<div className="btFields">
									{["SMA", "EMA"].includes(s.strategy) && (
										<>
											{field("fast", "快線")}
											{field("slow", "慢線")}
										</>
									)}
									{["RSI", "Donchian"].includes(s.strategy) &&
										field("period", "指標週期")}
									{s.strategy === "RSI" && (
										<>
											{field("lower", "買入門檻")}
											{field("upper", "賣出門檻")}
										</>
									)}
									{field("cash", "初始資金")}
									{field("size", "投入 %")}
									{field("stop", "停損 %")}
									{field("take", "停利 %")}
								</div>
								{field("benchmark", "比較基準", {
									Hold: "買入持有",
									Cash: "現金 + 買入持有",
								})}
								<details>
									<summary>成交模型與成本</summary>
									{field("order", "訊號訂單", {
										market: "市價單",
										limit: "限價單",
									})}
									{field("policy", "同根歧義", {
										stop: "停損優先",
										worst: "壓力測試 · 最低價",
									})}
									<div className="btFields">
										{field("maker", "Maker bp")}
										{field("taker", "Taker bp")}
										{field("slip", "滑價 bp")}
										{field("spread", "價差 bp")}
										{field("participation", "參與率 %")}
										{!s.source.startsWith("eq-") && field("ttl", "有效根數")}
										{s.order === "limit" && field("offset", "掛單距離 bp")}
										{!s.source.startsWith("eq-") &&
											field("minimum", "最低金額")}
										{!s.source.startsWith("eq-") && field("tick", "價格單位")}
										{!s.source.startsWith("eq-") && field("lot", "數量單位")}
										{field("seed", "種子")}
									</div>
									<small>
										1 bp = 0.01% · 交易限制為可調假設，量能按前一根計算。
									</small>
								</details>
								<button type="submit" disabled={!!busy} className="btStart">
									<Play />
									執行回測
								</button>
								<small>
									收盤確認，下一根才可成交。停損停利 0
									表示關閉。歷史模擬不保證未來收益。
								</small>
							</>
						) : (
							<button type="button" onClick={manage}>
								下載歷史行情
							</button>
						)}
					</form>
					<div className="btCard">
						<h2>
							<History />
							歷史回測
						</h2>
						<div className="btHistory">
							{jobs.map((j) => (
								<button
									type="button"
									key={j.id}
									aria-pressed={j.id === current?.id}
									onClick={() => {
										fail("");
										select(j.id);
										if (!j.spec.program)
											set({
												...j.spec,
												signal_frame: j.spec.signal_frame ?? "",
											});
									}}
								>
									#{j.id} {j.spec.symbol} {j.spec.frame} ·{" "}
									{j.spec.program?.name ?? j.spec.strategy} ·{status[j.status]}
								</button>
							))}
						</div>
						{current && (
							<button
								type="button"
								disabled={!!busy}
								onClick={() => act(`/${current.id}/repeat`)}
							>
								依原版本重跑 #{current.id}
							</button>
						)}
					</div>
				</div>
				{done && result?.id === done ? (
					<Results key={done} {...result} />
				) : (
					<div className="btCard btEmpty">
						<ChartNoAxesCombined />
						<h2>
							{current?.error ||
								(current ? status[current.status] : "尚無回測結果")}
						</h2>
						<small>
							{done
								? "讀取帳本…"
								: "設定期間與交易條件後，可在此比較策略、買入持有與回撤。"}
						</small>
					</div>
				)}
			</div>
		</section>
	);
}
