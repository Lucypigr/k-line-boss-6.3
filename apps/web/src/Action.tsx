import { useState } from "react";
import { fmt, timestamp, type Meta } from "./chartApi";

export type Pattern = {
	pattern_id: string;
	kind: string;
	formed_at: number;
	confirmed_at: number;
	available_at: number;
	evidence_points: { time: number; price: number }[];
	parameters: Record<string, number>;
	metrics: Record<string, number>;
	persistent: boolean;
	invalidation_rule: string;
};
export type ActionRow = {
	time: number;
	events: Pattern[];
	values: Record<string, number>;
	invalidated: string[];
	gap: boolean;
};
export type Overlay = {
	rows: ActionRow[];
	layers: string[];
	groups: Record<string, string>;
	search: string;
};
export const paramNames: Record<string, string> = {
	swing: "左右確認根數",
	bp: "價格容差 bp",
	atr: "ATR 倍數",
	life: "有效根數",
	wait: "回踩期限",
	fit: "擬合誤差上限",
	wick: "影線比例",
	factor: "波量倍率",
};
export const names: Record<string, string> = {
	SwingHigh: "轉折高",
	SwingLow: "轉折低",
	Uptrend: "上升趨勢",
	Downtrend: "下降趨勢",
	BOSUp: "結構突破↑",
	BOSDown: "結構突破↓",
	CHoCHUp: "結構轉變↑",
	CHoCHDown: "結構轉變↓",
	ContinueUp: "向上延續",
	ContinueDown: "向下延續",
	InvalidUp: "上升失效",
	InvalidDown: "下降失效",
	Support: "支撐",
	Resistance: "壓力",
	Range: "交易區間",
	BreakUp: "向上突破",
	BreakDown: "向下跌破",
	FalseUp: "向上假突破",
	FalseDown: "向下假突破",
	RetestUp: "突破回踩",
	RetestDown: "跌破反抽",
	FlipSupport: "壓力轉支撐",
	FlipResistance: "支撐轉壓力",
	UpChannel: "上升通道",
	DownChannel: "下降通道",
	FlatChannel: "水平通道",
	ChannelUp: "通道上破",
	ChannelDown: "通道下破",
	RisingWedge: "上升楔形",
	FallingWedge: "下降楔形",
	Converging: "收斂",
	Expanding: "擴張",
	WedgeUp: "楔形上破",
	WedgeDown: "楔形下破",
	WeakUp: "上漲減速",
	WeakDown: "下跌減速",
	BullDivergence: "底背離",
	BearDivergence: "頂背離",
	Compression: "波動收縮",
	Expansion: "波動擴張",
	VolumeSurge: "放量",
	VolumeDry: "縮量",
	LongUpper: "長上影",
	LongLower: "長下影",
	BullEngulf: "多頭吞噬",
	BearEngulf: "空頭吞噬",
	Doji: "十字",
	BullPin: "多頭 Pin",
	BearPin: "空頭 Pin",
	trend: "方向 ±1",
	support: "支撐價",
	resistance: "壓力價",
	supportDistance: "支撐距離",
	resistanceDistance: "壓力距離",
	position: "位置 0–1",
	rangeWidth: "區間寬",
	duration: "區間根數",
	impulse: "推進",
	retracement: "回撤比例",
	upper: "上界",
	lower: "下界",
	convergence: "收斂率",
	error: "擬合誤差",
	touches: "觸碰次數",
	volatility: "波動比",
	volumeRatio: "成交量比",
};
export const match = (kind: string, q: string) =>
	[kind, names[kind] ?? ""]
		.join(" ")
		.toLowerCase()
		.includes(q.trim().toLowerCase());
export function Settings({
	meta,
	apply,
	params,
}: {
	meta: Meta;
	apply: (x: Record<string, number>) => void;
	params: Record<string, number>;
}) {
	return (
		<details className="paSettings">
			<summary>圖層與辨識參數</summary>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					apply(
						Object.fromEntries(
							Array.from(new FormData(e.currentTarget), ([k, v]) => [
								k,
								Number(v),
							]),
						),
					);
				}}
			>
				{Object.entries(meta.params).map(([k, m]) => (
					<label key={k}>
						{paramNames[k]}
						<input
							type="number"
							name={k}
							required
							step={m.integer ? 1 : "any"}
							min={m.min}
							max={m.max}
							defaultValue={params[k] ?? m.default}
						/>
					</label>
				))}
				<button type="submit">套用參數</button>
			</form>
		</details>
	);
}
export function Evidence({
	overlay,
	zone,
	seek,
}: {
	overlay: Overlay;
	zone: string;
	seek: (n: number) => void;
}) {
	const { rows, search, groups, layers } = overlay;
	const [cap, limit] = useState(25);
	const dead = new Set(rows.flatMap((r) => r.invalidated));
	const gap = rows.reduce((last, r, i) => (r.gap ? i : last), -1);
	const list = rows
		.flatMap((r, i) =>
			r.events
				.filter(
					(e) =>
						match(e.kind, search) &&
						(search || layers.includes(groups[e.kind])),
				)
				.map((e) => ({ e, i })),
		)
		.reverse();
	return (
		<details className="ev">
			<summary>
				型態證據 · {list.length} 筆　{zone}
			</summary>
			<small>
				依確認時間排序。圖上標記在確認棒，形成點僅供回顧。搜尋時紫色虛線為事後擬合，不能提前交易。搜尋會跨圖層列出結果。
			</small>
			{list.slice(0, cap).map(({ e, i }) => {
				const expired =
					i < gap ||
					dead.has(e.pattern_id) ||
					(!e.persistent && i < rows.length - 1);
				return (
					<details key={e.pattern_id}>
						<summary>
							{timestamp(e.confirmed_at, zone)} · {names[e.kind] ?? e.kind} ·{" "}
							{expired ? "已失效" : "有效"}
						</summary>
						<p>
							形成起點 {timestamp(e.formed_at, zone)}　確認／可用{" "}
							{timestamp(e.available_at, zone)} · {e.kind}
						</p>
						<p>{e.invalidation_rule}</p>
						<p>
							{Object.entries(e.metrics)
								.map(([k, v]) => `${names[k] ?? k} ${fmt(v)}`)
								.join(" · ")}
						</p>
						<small>
							{e.evidence_points
								.map((x) => `${timestamp(x.time, zone)}  ${fmt(x.price)}`)
								.join(" / ")}
							<br />
							{e.pattern_id} · {JSON.stringify(e.parameters)}
						</small>
						<div>
							<button type="button" onClick={() => seek(i + 1)}>
								回到確認棒
							</button>
						</div>
					</details>
				);
			})}
			{list.length > cap && (
				<button type="button" onClick={() => limit(cap + 25)}>
					更多型態
				</button>
			)}
		</details>
	);
}
