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
	data: Pick<View, "step" | "snapshot" | "more" | "studies"> & {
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
				if (i && row.time - rows[i - 1].time > data.step)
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
	}, [data, lines, meta, zone, hover, control, performance]);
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
