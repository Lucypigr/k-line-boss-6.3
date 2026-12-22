export const frames = ["1m", "5m", "15m", "1h", "4h", "1d"];
export type Meta = {
	key: string;
	name: string;
	unit: string;
	inputs: string[];
	formula: string;
	category: string;
	overlay: boolean;
	warmup: number;
	version: string;
	outputs: string[];
	params: Record<
		string,
		{ default: number; min: number; max: number; integer: boolean }
	>;
};
export type Registry = {
	action: Meta;
	regime?: Meta;
	patterns: Record<string, string>;
	indicators: Meta[];
	unavailable: Record<string, string>;
};
export type Line = {
	id: number;
	key: string;
	color: string;
	params: Record<string, number>;
	frame?: string;
	hidden: boolean;
};
export type Config = {
	symbol: string;
	source: string;
	frame: string;
	start: string;
	end: string;
	zone: "UTC" | "Asia/Taipei";
	lines: Line[];
	benchmark: string;
};
export type Bar = {
	time: number;
	available_at: number;
	confirmed_at: number;
	open: number;
	high: number;
	low: number;
	close: number;
	volume: number;
};
export type Result = {
	key: string;
	outputs: string[];
	values: (number | null)[][];
	confirmed_at: (number | null)[];
	warmup: number;
};
export type View = {
	action?: import("./Action").ActionRow[];
	snapshot: string;
	base: string;
	step: number;
	first: number;
	last: number;
	count: number;
	missing: number;
	unfinished: number;
	rejected_unfinished: number;
	stale: boolean;
	more: boolean;
	bars: Bar[];
	studies: Result[];
};
export const palette = [
	"#ffbd52",
	"#6faaff",
	"#bf96ff",
	"#f07eb4",
	"#64e4ba",
	"#ff815c",
];
export const storage = "quantlab.chart.v2";
export const initial: Config = {
	symbol: "BTCUSDT",
	source: "binance",
	frame: "1h",
	start: "",
	end: "",
	zone: "Asia/Taipei",
	benchmark: "ETHUSDT",
	lines: ["EMA", "SMA", "RSI"].map((key, id) => ({
		id,
		key,
		color: palette[id],
		params: { n: [20, 50, 14][id] },
		hidden: false,
	})),
};
export function restore(): Config {
	try {
		const c = JSON.parse(localStorage.getItem(storage) || "null");
		if (
			c &&
			frames.includes(c.frame) &&
			Array.isArray(c.lines) &&
			c.lines.every(
				(l: Line) =>
					l &&
					typeof l.key === "string" &&
					l.params &&
					/^#[0-9a-f]{6}$/i.test(l.color),
			)
		)
			return { ...initial, ...c };
	} catch {}
	return initial;
}
export const fmt = (v: number | null | undefined) =>
	v == null
		? "N/A"
		: v.toLocaleString("en-US", {
				maximumFractionDigits: Math.abs(v) < 1 ? 8 : 4,
			});
export function timestamp(t: number, zone: string) {
	return new Date((t + (zone === "UTC" ? 0 : 28800)) * 1000)
		.toISOString()
		.slice(0, 16)
		.replace("T", " ");
}
export function merge(earlier: View, current: View): View {
	if (earlier.snapshot !== current.snapshot)
		throw Error("版本變動，請重新整理");
	return {
		...current,
		more: earlier.more,
		action: [...(earlier.action ?? []), ...(current.action ?? [])],
		bars: [...earlier.bars, ...current.bars],
		studies: current.studies.map((s, i) => ({
			...s,
			values: [...earlier.studies[i].values, ...s.values],
			confirmed_at: [...earlier.studies[i].confirmed_at, ...s.confirmed_at],
		})),
	};
}
export async function query(
	payload: string,
	signal: AbortSignal,
	previous?: View,
): Promise<View> {
	const response = await fetch("/api/chart/series", {
		method: "POST",
		headers: { "Content-Type": "application/json", "X-QuantLab": "research" },
		body: previous
			? JSON.stringify({
					...JSON.parse(payload),
					before: previous.bars[0].time,
					snapshot: previous.snapshot,
				})
			: payload,
		signal,
	});
	const result = await response.json();
	if (!response.ok)
		throw Error(
			typeof result.detail === "string"
				? result.detail
				: "請確認參數、來源及日期",
		);
	return result;
}
