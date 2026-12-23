import { humanLine } from "./ScanBuilder";
import { seconds } from "./scanData";
import { names } from "./Action";
import { useState, useEffect, useRef } from "react";
import {
	createChart,
	CandlestickSeries,
	LineSeries,
	HistogramSeries,
	createSeriesMarkers,
	CrosshairMode,
	type UTCTimestamp,
} from "lightweight-charts";
import type { Reading, Panel } from "./scanData";
const colors = [
	"#ffcd69",
	"#55bbff",
	"#d7a0ff",
	"#91ebcb",
	"#ff947e",
	"#b1daff",
];
const ink = (i: number) => colors[i % colors.length];
const fmt = (v: number | null) =>
	v == null
		? "—"
		: Number(v.toPrecision(6)).toLocaleString("en-US", {
				maximumSignificantDigits: 6,
			});
const stamp = (v: number | null) =>
	v ? new Date(v * 1000).toISOString().slice(0, 16).replace("T", " ") : "—";
const refs: Record<string, number[]> = {
	CMO: [-50, 0, 50],
	ER: [0.5],
	Vortex: [1],
	MACD: [0],
	KDJ: [20, 80],
	Stochastic: [20, 80],
	StochRSI: [20, 80],
	RSI: [30, 70],
	ADX: [25],
	ATR: [0],
	CCI: [-100, 100],
	MFI: [20, 80],
	ZScore: [-2, 0, 2],
	ROC: [0],
	Momentum: [0],
	Returns: [0],
	WilliamsR: [-80, -20],
};
const operators: Record<string, string> = {
	gt: ">",
	ge: "≥",
	lt: "<",
	le: "≤",
	eq: "=",
	up: "上穿",
	down: "下穿",
	between: "介於",
};
function legend(line: Panel["lines"][number]) {
	if (line.key === "Levels" || line.key === "TrendLine") return line.col;
	if (line.key === "MACD")
		return line.col === "macd"
			? "DIF"
			: line.col === "signal"
				? "訊號線"
				: "柱差";
	if (line.key === "PA")
		return (
			(
				{
					upper: "通道上緣",
					lower: "通道下緣",
					support: "支撐",
					resistance: "壓力",
				} as Record<string, string>
			)[line.col] ?? line.col
		);
	return line.name.split("@")[0];
}
function Graph({
	panel: p,
	events,
	focus,
}: {
	panel: Panel;
	events: Reading["events"];
	focus: string;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const [idx, point] = useState<number>();
	const signal = p.marks.at(-1);
	const last = Math.max(
		0,
		focus === "all"
			? p.bars.findIndex((b) => b[0] === p.decision)
			: focus === "signal" && signal != null
				? signal
				: p.bars.length - 1,
	);
	const matchedEvent = events.find(
		(e) =>
			e.kind === p.kind &&
			seconds[p.frame] === e.interval &&
			e.confirmed_at === p.at,
	);
	const osc = p.lines.some(
		(l) => !l.overlay && l.key !== "K棒" && l.key !== "PA",
	);
	useEffect(() => {
		if (!ref.current || !p.bars.length) return;
		const chart = createChart(ref.current, {
			autoSize: true,
			layout: {
				background: { color: "#091624" },
				textColor: "#aac2d2",
				fontSize: 10,
				panes: { separatorColor: "#375367" },
			},
			grid: {
				vertLines: { color: "#142636" },
				horzLines: { color: "#162d3e" },
			},
			timeScale: { timeVisible: true, secondsVisible: false },
			crosshair: { mode: CrosshairMode.Normal },
			localization: { priceFormatter: fmt },
			rightPriceScale: { minimumWidth: 58 },
			handleScroll: { vertTouchDrag: false },
		});
		const series = chart.addSeries(CandlestickSeries, {
			upColor: "#43ceb0",
			downColor: "#fe7586",
			borderVisible: false,
			wickUpColor: "#43ceb0",
			wickDownColor: "#fe7586",
			priceLineVisible: false,
		});
		const bars = p.bars.map(([t, open, high, low, close]) => ({
			time: t as UTCTimestamp,
			open,
			high,
			low,
			close,
		}));
		const shape = new Set(
			p.marks.flatMap((j) => Array.from({ length: p.size }, (_, k) => j - k)),
		);
		const related = events.filter(
			(x) => x.kind === p.kind && seconds[p.frame] === x.interval,
		);
		const ev = related.find((x) => x.confirmed_at === p.at) ?? related.at(-1);
		if (ev) {
			const m = ev.metrics;
			const first = bars.findIndex((b) => b.time >= ev.formed_at);
			const final = bars.filter((b) => b.time < ev.confirmed_at).length - 1;
			if (first >= 0 && final > first) {
				const boundary = (v: number, slope: number, color: string) => {
					if (!Number.isFinite(v)) return;
					const edge = chart.addSeries(LineSeries, {
						color,
						lineWidth: 2,
						lineStyle: 2,
						lastValueVisible: false,
						priceLineVisible: false,
					});
					edge.setData([
						{ time: bars[first].time, value: v - (final - first) * slope },
						{ time: bars[final].time, value: v },
					]);
				};
				if (m.level != null) {
					boundary(m.level, 0, "#ffbf4f");
					if (m.width) {
						boundary(m.level - m.width, 0, "#d08d6c");
						boundary(m.level + m.width, 0, "#d08d6c");
					}
				}
				boundary(m.upper, m.slopeHigh ?? 0, "#ffb478");
				boundary(m.lower, m.slopeLow ?? 0, "#80cafe");
			}
		}
		const evidence = new Set(
			related.flatMap((x) => x.evidence_points.map((z) => z.time)),
		);
		const flags = new Set(p.marks);
		series.setData(
			bars.map((b, i) =>
				shape.has(i) && p.size > 1
					? { ...b, color: "#ffcd69", wickColor: "#ffcd69" }
					: b,
			),
		);
		const cross = p.op === "up" || p.op === "down";
		const rising =
			p.op !== "down" &&
			p.op !== "lt" &&
			!/看跌|夜星|黑鴉|空頭|烏雲|墓碑|黑色|Down/.test(p.kind ?? p.candle ?? "");
		createSeriesMarkers(
			series,
			bars.flatMap(({ time }, i) => {
				const decision = p.decision === time;
				const event =
					flags.has(i) &&
					(cross || p.size > 1 || !flags.has(i - 1) || i === signal);
				if (!decision && !event && !shape.has(i) && !evidence.has(time))
					return [];
				if (!decision && !event && p.size === 1 && !evidence.has(time))
					return [];
				return [
					{
						time,
						position: rising ? ("belowBar" as const) : ("aboveBar" as const),
						color: decision ? "#fff" : event ? "#67f3ce" : "#ffcd69",
						shape: event
							? rising
								? ("arrowUp" as const)
								: ("arrowDown" as const)
							: ("circle" as const),
						size: event ? 0.7 : 0.42,
						text: decision
							? "整體"
							: event && i === signal
								? cross
									? operators[p.op]
									: "成立"
								: "",
					},
				];
			}),
		);
		const levels = new Set<number>();
		const paneMap = new Map<string, number>();
		for (const [i, l] of p.lines.entries()) {
			if (l.key === "K棒" || (l.key === "PA" && !l.overlay)) continue;
			const hist = l.key === "volume" || l.col === "histogram";
			const axis = l.key === "VolumeMA" ? "volume" : l.key;
			if (!l.overlay && !paneMap.has(axis)) paneMap.set(axis, paneMap.size + 1);
			const pane = l.overlay ? 0 : (paneMap.get(axis) ?? 1);
			const opt = {
				priceLineVisible: false,
				lastValueVisible: false,
				color: ink(i),
			};
			const line = hist
				? chart.addSeries(HistogramSeries, opt, pane)
				: chart.addSeries(LineSeries, { ...opt, lineWidth: 2 }, pane);
			line.setData(
				l.values.map((v, j) => {
					const b = bars[j];
					if (v == null) return { time: b.time };
					const unusual =
						l.key === "volume" &&
						v >
							(p.lines.find((x) => x.key === "VolumeMA")?.values[j] ??
								Infinity);
					return {
						time: b.time,
						value: v,
						color: hist
							? unusual && flags.has(j)
								? "#ffcd69"
								: (l.key === "volume" ? b.close >= b.open : v >= 0)
									? "#34c6aa"
									: "#ef7181"
							: ink(i),
					};
				}),
			);
			const draw = [...(refs[l.key] ?? [])];
			if (i === 0 && p.threshold != null)
				draw.push(p.threshold, ...(p.high == null ? [] : [p.high]));
			for (const price of draw)
				if (!levels.has(price)) {
					levels.add(price);
					line.createPriceLine({
						price,
						color: "#87a4bb",
						lineWidth: 1,
						lineStyle: 2,
						axisLabelVisible: true,
					});
				}
			if (cross && i === 0 && l.key !== "BB" && !hist)
				createSeriesMarkers(
					line,
					p.marks.map((j) => ({
						time: bars[j].time,
						position: "inBar",
						color: "#fff",
						shape: "circle",
						size: 0.6,
					})),
				);
		}
		for (const pane of chart.panes().slice(1)) pane.setStretchFactor(0.8);
		chart
			.timeScale()
			.setVisibleLogicalRange({ from: Math.max(-1, last - 39), to: last + 4 });
		// Mobile browsers may synthesize hover after the opening tap scrolls the chart into view.
		const node = ref.current;
		let touched = false;
		const activate = () => {
			touched = true;
		};
		node.addEventListener("pointerdown", activate);
		chart.subscribeCrosshairMove((e) => {
			if (touched || !matchMedia("(pointer: coarse)").matches) {
				point(e.time ? bars.findIndex((b) => b.time === e.time) : undefined);
			}
		});
		return () => {
			node.removeEventListener("pointerdown", activate);
			chart.remove();
		};
	}, [p, events, signal, last]);
	const cursor = idx != null && idx >= 0 ? idx : last;
	return (
		<>
			{p.bars.length ? (
				<>
					<div ref={ref} style={{ height: osc ? 350 : 245 }} />
					<small>
						UTC {stamp(p.bars[cursor][0])} · 開 {fmt(p.bars[cursor][1])} · 收{" "}
						{fmt(p.bars[cursor][4])}
					</small>
					<div className="scLegend">
						{p.lines.map((l, i) =>
							l.key === "PA" && l.values[cursor] == null ? null : (
								<span key={l.name} style={{ color: ink(i) }}>
									{l.key === "K棒" ? p.candle : legend(l)}{" "}
									{fmt(l.values[cursor])}
								</span>
							),
						)}
					</div>
					{matchedEvent?.metrics.level != null && (
						<small>
							確認價位 {fmt(matchedEvent.metrics.level)}
							{matchedEvent.metrics.width != null
								? " ± " + fmt(matchedEvent.metrics.width)
								: ""}{" "}
							· 虛線為事後標示範圍
						</small>
					)}
				</>
			) : (
				<p>沒有完整的 {p.frame} 收盤線，請增加歷史根數。</p>
			)}
		</>
	);
}
export function Evidence({ read }: { read: Reading }) {
	const [active, show] = useState(0),
		[focus, set] = useState("signal");
	const p = read.panels[active],
		c = read.checks[active];
	if (!p) return null;
	return (
		<div className="scProof">
			<div className="scTabs">
				{read.checks.map((check, i) => (
					<button
						key={JSON.stringify([check.rule, i])}
						type="button"
						aria-pressed={i === active}
						onClick={() => {
							show(i);
							set("signal");
						}}
					>
						{i + 1} · {check.frame}{" "}
						{check.met == null ? "不足" : check.met ? "✓" : "×"}
					</button>
				))}
			</div>
			<b>
				{p.candle ??
					(p.kind
						? (names[p.kind] ?? p.kind)
						: humanLine(c.rule)
								.replace(/MACD.macd\(([^)]*)\)[^ ]*/, "DIF ($1)")
								.replace(/MACD.signal\([^)]*\)[^ ]*/, "訊號線"))}
			</b>
			<div className="scArrange">
				<small>
					{c.met == null ? "資料不足" : c.met ? "成立" : "未成立"} · 確認{" "}
					{stamp(p.latest)} UTC
				</small>
			</div>
			<div className="scTabs">
				{p.at && (
					<button
						type="button"
						aria-pressed={focus === "signal"}
						onClick={() => set("signal")}
					>
						條件成立
					</button>
				)}
				{p.decision && (
					<button
						type="button"
						aria-pressed={focus === "all"}
						onClick={() => set("all")}
					>
						整體訊號
					</button>
				)}
				<button
					type="button"
					aria-pressed={focus === "now" || (!p.at && focus === "signal")}
					onClick={() => set("now")}
				>
					最新
				</button>
			</div>
			<Graph
				key={active + focus}
				panel={p}
				events={read.events}
				focus={focus}
			/>
			{focus === "all" && (
				<small>
					整體最近符合 {stamp(read.trigger)} UTC · 當時可用的最後收盤線
				</small>
			)}
			<div className="scFacts">
				<b>
					{p.at ? `最近原始條件成立 ${stamp(p.at)}` : "區間無觸發 · 最後觀察"}{" "}
					UTC
				</b>
				<div>前一根　{p.prior?.map(fmt).join(" ／ ") ?? "—"}</div>
				<div>
					該根　　
					{!p.at
						? (p.pair?.map(fmt).join(" ／ ") ?? "—")
						: p.pair
							? fmt(p.pair[0]) +
								" " +
								operators[p.op] +
								" " +
								fmt(p.pair[1]) +
								(p.high == null ? "" : ` 至 ${fmt(p.high)}`)
							: "—"}
				</div>
			</div>
			{p.candle && p.at && (
				<small>
					型態開收價 ·{" "}
					{p.bars
						.slice(
							Math.max(0, (p.marks.at(-1) ?? 0) - p.size + 1),
							(p.marks.at(-1) ?? 0) + 1,
						)
						.map((b) => [fmt(b[1]), fmt(b[4])].join(" → "))
						.join(" ／ ")}
				</small>
			)}
			<small>
				白色「整體」標記最近組合訊號。箭頭非成交點。
				{p.size > 1 ? "金色 K 棒構成型態。" : ""}
				長按查看數值，雙指縮放。
			</small>
			<details>
				<summary>原始計算證據</summary>
				<pre>
					{JSON.stringify(
						{
							check: c,
							confirmed: p.latest,
							signal: p.at,
							previous: p.prior,
							values: p.pair,
							events: read.events,
						},
						null,
						2,
					)}
				</pre>
			</details>
		</div>
	);
}
