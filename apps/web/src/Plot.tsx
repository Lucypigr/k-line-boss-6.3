import { match, type Overlay } from "./Action";
import { useEffect, useRef } from "react";
import {
	CandlestickSeries,
	ColorType,
	createChart,
	createSeriesMarkers,
	CrosshairMode,
	HistogramSeries,
	LineSeries,
	LineStyle,
	type LogicalRange,
	type Time,
	type UTCTimestamp,
	type IChartApi,
} from "lightweight-charts";
import {
	type Line,
	type Meta,
	type View,
	timestamp,
	palette,
} from "./chartApi";

const green = "#29cea0",
	red = "#ff6577";
export function tint(line: Line, index: number) {
	return index === 0
		? line.color
		: palette[(index + (palette.indexOf(line.color) + 1)) % palette.length];
}
type Props = {
	overlay?: Overlay;
	data: { priceBasis?: string } & Pick<
		View,
		"step" | "snapshot" | "more" | "studies"
	> & {
			bars: Omit<View["bars"][number], "available_at" | "confirmed_at">[];
		};
	performance?: {
		fills: { buy: boolean; time: number; price: number }[];
		bars: {
			equity: number;
			hold: number;
			benchmark: number;
			drawdown: number;
		}[];
		cash: boolean;
	};
	lines: Line[];
	meta: Meta[];
	zone: string;
	hover: (i: number) => void;
	older: () => void;
	control: { current: IChartApi | null };
};
export default function Plot({
	overlay,
	data,
	performance,
	lines,
	meta,
	zone,
	hover,
	older,
	control,
}: Props) {
	const host = useRef<HTMLDivElement>(null);
	const load = useRef(older);
	const saved = useRef<{
		snapshot: string;
		last: number;
		from: Time;
		to: Time;
	} | null>(null);
	useEffect(() => {
		load.current = older;
	}, [older]);
	const panes = lines.filter(
		(l) => !l.hidden && !meta.find((m) => m.key === l.key)?.overlay,
	).length;
	useEffect(() => {
		const el = host.current;
		if (!el || !data.bars.length) return;
		const bars = data.bars;
		const chart = createChart(el, {
			autoSize: true,
			layout: {
				background: { type: ColorType.Solid, color: "#101821" },
				textColor: "#96a8bd",
				fontFamily: "Consolas, monospace",
				fontSize: 11,
				attributionLogo: true,
				panes: {
					separatorColor: "#2a3543",
					separatorHoverColor: "#426075",
					enableResize: true,
				},
			},
			grid: {
				horzLines: { color: "#1c2935" },
				vertLines: { color: "#1c2935" },
			},
			rightPriceScale: {
				borderColor: "#27303d",
				scaleMargins: { top: 0.1, bottom: 0.09 },
			},
			timeScale: {
				borderColor: "#27303d",
				timeVisible: true,
				secondsVisible: false,
				rightOffset: 5,
				tickMarkFormatter: (t: Time, kind: number) => {
					const label = timestamp(Number(t), zone);
					return data.step >= 86400 || kind <= 2
						? label.slice(5, 10)
						: label.slice(11);
				},
			},
			localization: { timeFormatter: (t: Time) => timestamp(Number(t), zone) },
			crosshair: {
				mode: CrosshairMode.Normal,
				vertLine: { color: "#91a3b9", style: LineStyle.Dashed },
				horzLine: { color: "#91a3b9", style: LineStyle.Dashed },
			},
			handleScroll: { horzTouchDrag: true, vertTouchDrag: false },
			handleScale: { pinch: true, mouseWheel: true },
		});
		control.current = chart;
		const byTime = new Map<number, number>();
		const candle = chart.addSeries(CandlestickSeries, {
			upColor: green,
			downColor: red,
			wickUpColor: green,
			wickDownColor: red,
			borderVisible: false,
			priceLineStyle: LineStyle.Dotted,
			priceFormat: {
				type: "price",
				precision: bars[0].close < 1 ? 8 : bars[0].close < 100 ? 4 : 2,
				minMove: bars[0].close < 1 ? 1e-8 : bars[0].close < 100 ? 0.0001 : 0.01,
			},
		});
		const volume = chart.addSeries(
			HistogramSeries,
			{
				priceFormat: { type: "volume" },
				priceLineVisible: false,
				lastValueVisible: false,
				title: "VOL",
			},
			1,
		);
		const times = bars.map((b, i) => {
			byTime.set(b.time, i);
			return b.time as UTCTimestamp;
		});
		function withGaps<T extends { time: UTCTimestamp }>(rows: T[]) {
			const points: (T | { time: UTCTimestamp })[] = [];
			rows.forEach((row, i) => {
				if (
					data.priceBasis !== "forward" &&
					data.priceBasis !== "equity" &&
					i &&
					row.time - rows[i - 1].time > data.step
				)
					points.push({ time: (rows[i - 1].time + data.step) as UTCTimestamp });
				points.push(row);
			});
			return points;
		}
		candle.setData(withGaps(bars.map((b, i) => ({ ...b, time: times[i] }))));
		volume.setData(
			bars.map((b, i) => ({
				time: times[i],
				value: b.volume,
				color: b.close >= b.open ? "#269e85" : "#c64f65",
			})),
		);
		if (overlay) {
			const { rows, layers, groups, search } = overlay;
			const marks = [];
			let lastIndex = -10;
			const priority = [
				"突破",
				"結構",
				"楔形",
				"衰竭",
				"轉折",
				"通道",
				"區域",
				"波量",
				"K 棒",
			];
			for (let j = 0; j < rows.length; j++) {
				const candidates = rows[j].events.filter((e) =>
					search ? match(e.kind, search) : layers.includes(groups[e.kind]),
				);
				const rank = (kind: string) =>
					priority.indexOf(groups[kind]) * 2 +
					Number(/^(Swing|Invalid|Continue)/.test(kind));
				const e = candidates.sort((a, b) => rank(a.kind) - rank(b.kind))[0];
				if (!e || (!search && lastIndex >= 0 && j - lastIndex < 6)) continue;
				lastIndex = j;
				const down = /Down|High|HH|LH|Bear|Upper|Resistance/.test(e.kind);
				marks.push({
					time: times[j],
					position: down ? ("aboveBar" as const) : ("belowBar" as const),
					color: down ? "#ff907c" : "#5cdab9",
					shape: "circle" as const,
					size: 0.6,
					text: e.kind
						.replace("Swing", "S")
						.replace("Invalid", "×")
						.replace("Expanding", "擴張")
						.replace("Converging", "收斂")
						.replace("Retest", "回踩")
						.replace("Wedge", "楔")
						.replace("Channel", "通道")
						.replace("CHoCH", "MSS")
						.replace("Down", "↓")
						.replace("Up", "↑"),
				});
			}
			createSeriesMarkers(candle, marks);
			// A distinct retrospective layer, shown only on explicit search.
			if (search) {
				const chosen = rows
					.flatMap((r) => r.events)
					.reverse()
					.find(
						(e) =>
							match(e.kind, search) &&
							e.metrics.slopeHigh != null &&
							layers.includes(groups[e.kind]),
					);
				if (chosen) {
					const end = chosen.confirmed_at - data.step;
					const start = Math.max(chosen.formed_at, times[0]);
					if (start < end) {
						for (const [key, slope] of [
							["upper", "slopeHigh"],
							["lower", "slopeLow"],
						]) {
							const line = chart.addSeries(LineSeries, {
								color: "#c891ff",
								lineStyle: LineStyle.Dashed,
								lineWidth: 2,
								priceLineVisible: false,
								lastValueVisible: false,
								crosshairMarkerVisible: false,
							});
							const value = chosen.metrics[key];
							line.setData([
								{
									time: start as UTCTimestamp,
									value:
										value - (chosen.metrics[slope] * (end - start)) / data.step,
								},
								{ time: end as UTCTimestamp, value },
							]);
						}
					}
				}
			}
			function draw(key: string, color: string, zone: boolean, side = 0) {
				const segments: { time: UTCTimestamp; value: number }[][] = [];
				let split = true;
				rows.forEach(({ values: v, gap }, j) => {
					const visible = zone
						? layers.includes("區域")
						: layers.includes(v.channel != null ? "通道" : "楔形");
					const value = v[key];
					if (!visible || value == null) {
						split = true;
						return;
					}
					if (
						split ||
						gap ||
						(zone && v[key] !== rows[j - 1]?.values[key]) ||
						(!zone &&
							rows[j].events.some(
								(e) =>
									e.persistent && ["通道", "楔形"].includes(groups[e.kind]),
							))
					)
						segments.push([]);
					segments[segments.length - 1].push({
						time: times[j],
						value: value + side * (v[`${key}Band`] ?? 0),
					});
					split = false;
				});
				for (const points of segments.slice(-24)) {
					const line = chart.addSeries(LineSeries, {
						color,
						lineWidth: 1,
						lineStyle: zone ? LineStyle.Dashed : LineStyle.Solid,
						priceLineVisible: false,
						lastValueVisible: false,
						crosshairMarkerVisible: false,
						pointMarkersVisible: points.length === 1,
					});
					line.setData(points);
				}
			}
			for (const side of [-1, 1]) {
				draw("support", "#43cfa9", true, side);
				draw("resistance", "#ff8465", true, side);
			}
			draw("upper", "#e8bb62", false);
			draw("lower", "#e8bb62", false);
		}
		if (performance) {
			createSeriesMarkers(
				candle,
				performance.fills.map((f) => ({
					time: f.time as UTCTimestamp,
					position: f.buy ? "belowBar" : "aboveBar",
					color: f.buy ? "#44f7bc" : "#ff788c",
					shape: f.buy ? "arrowUp" : "arrowDown",
					text: f.buy ? "B" : "S",
				})),
			);
			for (const key of ["equity", "hold", "benchmark", "drawdown"] as const) {
				if (key === "benchmark" && !performance.cash) continue;
				const draw = key === "drawdown";
				const line = chart.addSeries(
					LineSeries,
					{
						color: {
							equity: "#59e7c2",
							hold: "#fbb958",
							benchmark: "#aaaaff",
							drawdown: "#ff7088",
						}[key],
						priceLineVisible: false,
						lastValueVisible: false,
						lineWidth: key === "hold" ? 1 : 2,
					},
					draw ? 3 : 2,
				);
				line.setData(
					performance.bars.map((b, i) => ({
						time: times[i],
						value: b[key] * (draw ? 100 : 1),
					})),
				);
			}
		}
		let pane = 2;
		lines.forEach((line, i) => {
			if (line.hidden) return;
			const m = meta.find((x) => x.key === line.key);
			const study = data.studies[i];
			if (!m || !study || study.key !== line.key) return;
			const n = m.overlay ? 0 : pane++;
			study.outputs.forEach((label, col) => {
				const color = tint(line, col);
				const hist = label === "histogram" || line.key === "Squeeze";
				const options = {
					priceLineVisible: false,
					lastValueVisible: false,
					color,
					title: col === 0 && !m.overlay ? line.key : "",
					priceFormat: {
						type: "price" as const,
						precision: m.overlay ? 2 : line.key === "RSI" ? 2 : 5,
						minMove: m.overlay ? 0.01 : 0.00001,
					},
				};
				const series = hist
					? chart.addSeries(HistogramSeries, options, n)
					: chart.addSeries(
							LineSeries,
							{
								...options,
								lineWidth: 2,
								pointMarkersVisible: line.key === "PSAR",
								lineVisible: line.key !== "PSAR",
								pointMarkersRadius: 2,
							},
							n,
						);
				series.setData(
					withGaps(
						study.values.map((r, j) =>
							r[col] === null
								? { time: times[j] }
								: {
										time: times[j],
										value: r[col],
										...(hist ? { color: r[col] < 0 ? red : color } : {}),
									},
						),
					),
				);
			});
		});
		chart.panes().forEach((p, i) => {
			p.setStretchFactor(i === 0 ? 5 : i === 1 ? 1.18 : 1.8);
		});
		const scale = chart.timeScale();
		const previous = saved.current;
		const last = bars[bars.length - 1].time;
		if (
			previous &&
			previous.snapshot === data.snapshot &&
			previous.last === last &&
			Number(previous.from) < Number(previous.to)
		)
			scale.setVisibleRange(previous);
		else
			scale.setVisibleLogicalRange({
				from: Math.max(0, bars.length - (el.clientWidth < 500 ? 50 : 118)),
				to: bars.length + 4,
			});
		if (performance) scale.fitContent();
		chart.subscribeCrosshairMove((p) =>
			hover(byTime.get(Number(p.time)) ?? -1),
		);
		let timer: number | undefined;
		const changed = (r: LogicalRange | null) => {
			if (!r) return;
			el.dataset.visible = String(Math.round(r.to - r.from));
			el.dataset.left = String(Math.round(r.from));
			if (r.from < 15 && data.more) {
				window.clearTimeout(timer);
				timer = window.setTimeout(() => load.current(), 180);
			}
		};
		scale.subscribeVisibleLogicalRangeChange(changed);
		changed(scale.getVisibleLogicalRange());
		return () => {
			window.clearTimeout(timer);
			const range = scale.getVisibleRange();
			if (range) saved.current = { ...range, last, snapshot: data.snapshot };
			control.current = null;
			chart.remove();
		};
	}, [data, lines, meta, zone, hover, control, performance, overlay]);
	return (
		<div
			ref={host}
			className="plot"
			data-testid="plot"
			style={{
				height: `calc(clamp(320px, 44vh, 530px) + ${performance ? 160 : panes * 110}px)`,
			}}
		/>
	);
}
