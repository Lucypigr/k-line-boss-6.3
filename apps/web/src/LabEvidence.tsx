import { useState } from "react";
import {
	type Result,
	indicatorLabels,
	type Leaf,
	type Native,
	atBar,
	verdict,
	leaves,
	date,
	seconds,
} from "./cross";
import { title, meta, label, modes, ops } from "./Fusion";
import catalog from "./labCatalog.json";
const stamp = (s: number) =>
	new Date((s + 28800) * 1000).toISOString().slice(0, 16).replace("T", " ");
const fmt = (x: number | null | undefined) =>
	x == null ? "—" : Number(x.toPrecision(7));
const status = (x: boolean | null) =>
	x === null ? "資料不足" : x ? "成立" : "未成立";
function trigger(d: Native | undefined, r: Leaf, h: number) {
	const j = atBar(d, r, h);
	if (d && r.mode === "recent" && verdict(r, { [r.frame]: d }, h)) {
		for (let i = j; i >= Math.max(0, j - r.bars + 1); i--)
			if (d.cols[r.id + ":hit"][i] === 1) return i;
	}
	return j;
}
function Chart({ data, r, end }: { data: Native; r: Leaf; end: number }) {
	const start = Math.max(0, end - 47),
		rows = data.rows.slice(start, end + 1);
	const key = r.id + ":",
		col = (s: string) => data.cols[key + s]?.slice(start, end + 1);
	const colors = [
		"#ffcc70",
		"#7db5ff",
		"#e09bf9",
		"#78e7cf",
		"#f29ca6",
		"#bdd1e3",
	];
	type Line = { caption: string; values: (number | null)[]; color: string };
	const main: Line[] = [],
		panel: Line[] = [];
	const markers = new Map<number, string>();
	for (const [side, t] of [
		["L:", r.left],
		["R:", r.right],
	] as const) {
		if (!t) continue;
		for (const k of Object.keys(data.cols).filter((k) =>
			k.startsWith(key + side),
		)) {
			const name = k.slice((key + side).length),
				values = col(side + name);
			if (name === "SwingHigh" || name === "SwingLow") {
				values.forEach((v, i) => {
					if (v === 1) markers.set(i - t.params.swing, name);
				});
				continue;
			}
			if (values.every((x) => x === null)) continue;
			const price =
				meta(t.key).overlay ||
				[
					"upper",
					"lower",
					"support",
					"resistance",
					"趨勢線",
					"支撐",
					"壓力",
				].includes(name);
			const lines = price ? main : panel;
			lines.push({
				caption: name === "value" ? label(t) : title(name),
				values,
				color: colors[lines.length % colors.length],
			});
		}
	}
	if (
		!panel.length &&
		!main.length &&
		!["K棒", "PA", "Geometry"].includes(r.left.key) &&
		!["open", "high", "low", "close"].includes(r.left.out)
	)
		panel.push({
			caption: title(r.left.out),
			values: col("a"),
			color: colors[0],
		});
	if (
		!r.right &&
		!["rising", "falling"].includes(r.op) &&
		r.left.key !== "Divergence" &&
		(panel.length || meta(r.left.key).overlay)
	) {
		const set = panel.length ? panel : main;
		set.push({ caption: "門檻", values: col("b"), color: "#e9959e" });
	}
	const x = (i: number) => 6 + (i * 348) / Math.max(1, rows.length - 1);
	function scale(lines: Line[], nums: number[], bottom: number, size: number) {
		const values = nums.concat(
			lines.flatMap((l) => l.values.filter((a): a is number => a != null)),
		);
		const min = Math.min(...values),
			diff = Math.max(...values) - min || 1;
		return (n: number) => bottom - (size * (n - min)) / diff;
	}
	const y = scale(
			main,
			rows.flatMap((a) => [a[2], a[3]]),
			169,
			150,
		),
		z = scale(panel, [0], 257, 66);
	function plot(lines: Line[], f: typeof y) {
		return lines.map(({ caption, color, values }, j) =>
			caption === "柱狀圖" ? (
				values.map(
					(v, i) =>
						v != null && (
							<path
								key={rows[i][0]}
								d={`M${x(i)} ${f(0)} V${f(v)}`}
								stroke={v >= 0 ? "#41c7ab" : "#f48686"}
								strokeWidth="4"
							/>
						),
				)
			) : (
				<path
					key={caption + color}
					stroke={color}
					strokeWidth={j === 0 ? 1.7 : 1.25}
					fill="none"
					d={values
						.map((v, i) =>
							v == null
								? ""
								: (values[i - 1] == null ? "M" : "L") + x(i) + " " + f(v),
						)
						.join(" ")}
				/>
			),
		);
	}
	const size = (catalog.shapes as Record<string, number>)[r.left.out] ?? 1;
	const hit = col("hit");
	const last = rows.at(-1)!;
	return (
		<>
			<small>
				觸發或最近收盤 {stamp(last[0] + seconds[r.frame])} · 台北
				<br />開 {last[1]}　高 {last[2]}　低 {last[3]}　收 {last[4]}
			</small>
			<svg
				viewBox={panel.length ? "0 0 360 270" : "0 0 360 187"}
				aria-label="條件對照 K 線"
			>
				{[20, 70, 120, 170].map((v) => (
					<path key={v} stroke="#21334a" d={"M0 " + v + "H360"} />
				))}
				{main
					.filter((l) =>
						["支撐", "壓力", "支撐價", "壓力價"].includes(l.caption),
					)
					.map((l) =>
						l.values.map(
							(v, i) =>
								v !== null && (
									<rect
										key={l.caption + rows[i][0]}
										x={x(i) - 4}
										y={y(v) - 4}
										width="8"
										height="8"
										fill={l.color}
										opacity=".18"
									/>
								),
						),
					)}
				{rows.map(([time, o, h, l, c], i) => {
					const color = c >= o ? "#49cfb4" : "#f28083";
					return (
						<g key={time}>
							{hit?.[i] === 1 && (
								<>
									<rect
										x={x(i - size + 1) - 3}
										width={x(i) - x(i - size + 1) + 7}
										height="176"
										fill="#e8c871"
										opacity=".11"
									/>
									<circle
										cx={x(i)}
										cy={y(c)}
										r="4"
										fill="none"
										stroke="#ffcf68"
									/>
								</>
							)}
							<path d={`M${x(i)} ${y(h)} V${y(l)}`} stroke={color} />
							<rect
								x={x(i) - 2.2}
								y={y(Math.max(o, c))}
								width="4.4"
								height={Math.max(1, y(Math.min(o, c)) - y(Math.max(o, c)))}
								fill={color}
							/>
							{markers.has(i) && (
								<circle
									cx={x(i)}
									cy={markers.get(i) === "SwingHigh" ? y(h) - 6 : y(l) + 6}
									r="2.8"
									fill="#afa4ff"
								/>
							)}
						</g>
					);
				})}
				{plot(main, y)}
				{plot(panel, z)}
			</svg>
			<small>
				{stamp(rows[0][0])} 起 · 金圈為單根符合，紫點為已確認轉折
				<br />
				{main.concat(panel).map((l) => (
					<span style={{ color: l.color }} key={l.caption + l.color}>
						{l.caption} {fmt(l.values.at(-1))}　
					</span>
				))}
			</small>
		</>
	);
}
export function Evidence({
	r,
	picked,
	pick,
}: {
	r: Result;
	picked?: number;
	pick: (n: number) => void;
}) {
	const [which, select] = useState(0);
	const list = r.checksLog,
		idx =
			picked ??
			Math.max(
				0,
				list.findIndex((a) => a.met),
			),
		a = list[idx];
	if (!a) return <p>無可檢查的排名商品，請檢查商品數和資料範圍。</p>;
	const base: Leaf = {
		id: 0,
		left: { key: "Basic", out: "close", params: {} },
		op: "gt",
		level: 0,
		bars: 1,
		mode: "state",
		frame: "1h",
	};
	const rules = r.p.tree ? leaves(r.p.tree) : [],
		data = r.proof[a.s],
		rule = rules[which] ?? base,
		frame = data?.[rule.frame],
		end = trigger(frame, rule, a.h);
	return (
		<div className="fxEvidence">
			<strong>
				條件證據 · {a.s} · {status(a.met)}
			</strong>
			<small>
				{date(a.h)} 台北 · 第 {idx + 1} / {list.length} 次檢查
				<br />
				未成立 {r.missed} · 資料不足 {r.insufficient} · 成交 {r.trades} 倉
			</small>
			<input
				type="range"
				aria-label="訊號位置"
				min="0"
				max={list.length - 1}
				value={idx}
				onChange={(e) => pick(+e.target.value)}
			/>
			<div className="fxChips">
				<button type="button" disabled={!idx} onClick={() => pick(idx - 1)}>
					上一筆
				</button>
				<button
					type="button"
					disabled={idx + 1 === list.length}
					onClick={() => pick(idx + 1)}
				>
					下一筆
				</button>
				<button
					type="button"
					onClick={() => {
						const n = list.findIndex((v, i) => i > idx && v.met);
						pick(
							n < 0
								? Math.max(
										0,
										list.findIndex((x) => x.met),
									)
								: n,
						);
					}}
				>
					下一個成立
				</button>
			</div>
			{a.values?.map((v, i) => {
				const filter = r.p.filters[i - (r.p.entry === "all" ? 0 : 1)];
				const above = filter?.above ?? r.p.entry === "above",
					level = filter?.level ?? r.p.threshold;
				return (
					<small key={filter?.id ?? "primary"}>
						{filter ? indicatorLabels[filter.key] : "主 RSI"} · {fmt(v)}{" "}
						{above ? "≥" : "≤"} {level} ·{" "}
						{status(v == null ? null : above ? v >= level : v <= level)}
					</small>
				);
			})}
			{rules.map((x, i) => {
				const d = data?.[x.frame],
					j = trigger(d, x, a.h),
					get = (v: string) => d?.cols[x.id + ":" + v]?.[j];
				return (
					<button
						type="button"
						key={x.id}
						data-on={which === i}
						onClick={() => select(i)}
					>
						{x.frame} · {label(x.left)} {ops[x.op]}{" "}
						{x.right ? label(x.right) : ""} · {status(verdict(x, data, a.h))}
						<small>
							{fmt(get("a"))} {ops[x.op]} {fmt(get("b"))} ·{" "}
							{modes[x.mode].replace("N", String(x.bars))} ·{" "}
							{j < 0 ? "無對應行情" : stamp(d.rows[j][0] + seconds[x.frame])}
						</small>
					</button>
				);
			})}
			{frame && end >= 0 ? (
				<Chart data={frame} r={rule} end={end} />
			) : (
				<small>
					缺少 {rule.frame} 交易 K 線，請補入原生資料。無法以標記價格代替。
				</small>
			)}
		</div>
	);
}
