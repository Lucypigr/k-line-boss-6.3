import { useState } from "react";
import { ChevronDown, ChevronUp, Trash2, Plus } from "lucide-react";
import {
	Editor,
	term,
	ruleText,
	Numeric,
	type Rule,
	type Term,
} from "./RuleEditor";
import { frames, type Meta } from "./chartApi";
import { seconds, type Template } from "./scanData";
import { names } from "./Action";

const patterns = [
	"看漲吞噬",
	"看跌吞噬",
	"錘頭線",
	"倒錘頭",
	"十字星",
	"晨星",
	"夜星",
	"內包線",
	"外包線",
	"三白兵",
	"三黑鴉",
];
const param = (v: number, min: number, max: number, integer = true) => ({
	default: v,
	min,
	max,
	integer,
});
const extra: Meta[] = [
	{
		key: "K棒",
		name: "蠟燭型態",
		outputs: patterns,
		params: {
			body: param(0.5, 0.01, 1, false),
			small: param(0.1, 0, 0.5, false),
			wick: param(2, 1, 10, false),
			trend: param(0, 0, 100),
		},
		category: "型態",
		overlay: true,
		unit: "",
		formula: "",
		version: "1",
		inputs: [],
		warmup: 3,
	},
	{
		key: "KDJ",
		name: "隨機指標",
		outputs: ["K", "D", "J"],
		params: { n: param(9, 2, 500), smooth: param(3, 1, 100) },
		category: "動能",
		overlay: false,
		unit: "",
		formula: "",
		version: "1",
		inputs: [],
		warmup: 9,
	},
];
export const scanMeta = (meta: Meta[]) => [...extra, ...meta];
export function examples(meta: Meta[]) {
	const operand = (
		key: string,
		frame: string,
		output = "value",
		params = {},
		scale = 1,
	) => {
		const t = term(
			key,
			scanMeta(meta).find((x) => x.key === key),
		);
		return { ...t, output, frame, params: { ...t.params, ...params }, scale };
	};
	const cond = (
		left: Term,
		op: string,
		right: number | Term,
		bars = 1,
	): Rule => ({
		left,
		op,
		right,
		consecutive: 1,
		high: null,
		timing: { mode: bars > 1 ? "recent" : "state", bars },
	});
	const ma = (op: string) =>
		cond(
			operand("SMA", "4h", "value", { n: 20 }),
			op,
			operand("SMA", "4h", "value", { n: 60 }),
		);
	const engulf = cond(operand("K棒", "15m", patterns[0]), "gt", 0);
	const macd = cond(
		operand("MACD", "1h", "macd"),
		"up",
		operand("MACD", "1h", "signal"),
	);
	const volume = cond(
		operand("volume", "1h"),
		"gt",
		operand("VolumeMA", "1h", "value", { n: 20 }, 1.5),
	);
	return { ma, engulf, macd, volume };
}
export function sampleRules(meta: Meta[]): [string, Rule][] {
	const { ma, engulf, macd, volume } = examples(meta);
	return [
		["四小時均線金叉與十五分吞噬", { op: "and", children: [ma("up"), engulf] }],
		[
			"多頭吞噬或金叉放量",
			{
				op: "or",
				children: [
					{ op: "and", children: [ma("gt"), engulf] },
					{ op: "and", children: [macd, volume] },
				],
			},
		],
	];
}
export function minimum(rule: Rule, base: string): string {
	const fields =
		"children" in rule
			? rule.children.map((r) => minimum(r, base))
			: [
					rule.left.frame ?? base,
					typeof rule.right === "number" ? base : (rule.right.frame ?? base),
				];
	return [base, ...fields].sort((a, b) => seconds[a] - seconds[b])[0];
}
export function recommended(r: Rule, base: string): number {
	if ("children" in r)
		return Math.max(...r.children.map((x) => recommended(x, base)));
	const list = [r.left, ...(typeof r.right === "number" ? [] : [r.right])];
	return Math.max(
		300,
		...list.map((t) =>
			Math.ceil(
				((Math.max(30, t.params.n || 0, t.params.slow || 0) +
					t.lag +
					t.window +
					(r.timing?.bars ?? 1) +
					12) *
					seconds[t.frame ?? base]) /
					seconds[base],
			),
		),
	);
}
type Props = {
	value: Rule;
	put: (r: Rule) => void;
	all: Meta[];
	frame: string;
	templates: Template[];
	stock: boolean;
	depth?: number;
};
const periods = {
	state: "目前成立",
	latest: "最新一根觸發",
	recent: "最近 N 根內",
	streak: "連續 N 根",
};
function short(t: Term) {
	return t.key === "K棒"
		? t.output
		: t.key === "PA"
			? (names[t.output] ?? t.output)
			: t.key === "volume"
				? "成交量"
				: t.key === "close"
					? "收盤價"
					: t.key +
						(t.params.n ? ` ${t.params.n}` : "") +
						(t.output !== "value" ? ` ${t.output}` : "");
}
export function Builder(props: Props) {
	const { value: r, put, frame, all, templates, stock, depth = 1 } = props;
	const [adding, add] = useState(false);
	const group = "children" in r;
	const items = group ? r.children : [r];
	const append = (v: Rule) => {
		put({ op: group ? r.op : "and", children: [...items, v] });
		add(false);
	};
	const move = (i: number, d: number) => {
		const arr = [...items];
		[arr[i], arr[i + d]] = [arr[i + d], arr[i]];
		put({ op: r.op, children: arr });
	};
	const { ma, macd, volume, engulf } = examples(all);
	const assignFrame = (v: Rule, period: string | null): Rule =>
		"children" in v
			? { ...v, children: v.children.map((x) => assignFrame(x, period)) }
			: {
					...v,
					left: { ...v.left, frame: period },
					right:
						typeof v.right === "number"
							? v.right
							: { ...v.right, frame: period },
				};
	const custom = (v: Rule) => append(assignFrame(v, stock ? "1d" : null));
	const logic = (op: string) => put({ op, children: items });
	const timing = group ? undefined : r.timing;
	return (
		<div className="scBuilder">
			{group ? (
				<>
					<div className="scJoin">
						{["and", "or"].map((k) => (
							<button
								key={k}
								type="button"
								aria-pressed={r.op === k}
								onClick={() => logic(k)}
							>
								{k === "and" ? "AND 全部" : "OR 任一"}
							</button>
						))}
						{items.length === 1 && (
							<button
								type="button"
								aria-pressed={r.op === "not"}
								onClick={() => logic("not")}
							>
								NOT
							</button>
						)}
					</div>
					{items.map((item, i) => (
						<div className="scBlock" key={JSON.stringify([i, item.op])}>
							<div className="scArrange">
								<b>
									{i + 1} ·{" "}
									{"children" in item
										? item.op.toUpperCase()
										: `${item.left.frame ?? frame} ${short(item.left)}`}
								</b>
								{[
									[-1, "上移"],
									[1, "下移"],
								].map(([d, l]) => (
									<button
										type="button"
										key={l}
										aria-label={String(l)}
										disabled={!items[i + Number(d)]}
										onClick={() => move(i, Number(d))}
									>
										{d === -1 ? (
											<ChevronUp size={16} />
										) : (
											<ChevronDown size={16} />
										)}
									</button>
								))}
								<button
									type="button"
									aria-label="移除條件"
									onClick={() =>
										put(
											items.length === 1
												? item
												: { ...r, children: items.filter((_, j) => i !== j) },
										)
									}
								>
									<Trash2 size={15} />
								</button>
							</div>
							<Builder
								{...props}
								depth={depth + 1}
								value={item}
								put={(x) =>
									put({
										...r,
										children: items.map((y, j) => (i === j ? x : y)),
									})
								}
							/>
						</div>
					))}
					{items.length === 1 && (
						<button type="button" onClick={() => put(items[0])}>
							解除群組
						</button>
					)}
				</>
			) : (
				<>
					<div className="scPair">
						<label>
							條件週期
							<select
								value={r.left.frame ?? ""}
								onChange={(e) =>
									put({
										...assignFrame(r, e.target.value || null),
										timing: timing ?? {
											mode: r.consecutive > 1 ? "streak" : "state",
											bars: r.consecutive,
										},
										consecutive: 1,
									} as Rule)
								}
							>
								<option value="">跟隨 {frame}</option>
								{(stock ? ["1d"] : frames).map((k) => (
									<option key={k}>{k}</option>
								))}
							</select>
						</label>
						<label>
							訊號有效期
							<select
								value={timing?.mode ?? "legacy"}
								onChange={(e) =>
									put({
										...r,
										consecutive: 1,
										timing: {
											mode: e.target.value as keyof typeof periods,
											bars: 3,
										},
									})
								}
							>
								{!timing && <option value="legacy">原策略規則</option>}
								{Object.entries(periods).map(([k, v]) => (
									<option key={k} value={k}>
										{v}
									</option>
								))}
							</select>
						</label>
					</div>
					{timing && (timing.mode === "recent" || timing.mode === "streak") && (
						<Numeric
							title="有效根數 N"
							min={1}
							max={500}
							value={timing.bars}
							onChange={(bars) => put({ ...r, timing: { ...timing, bars } })}
						/>
					)}
					{timing?.mode === "latest" && (
						<small>只在條件週期與掃描週期同時收盤時觸發。</small>
					)}
					<details open={depth === 1}>
						<summary>
							{ruleText(r).replace(/K棒\.([^ ]+) \([^)]+\)/g, "$1")}
						</summary>
						<Editor
							value={r}
							depth={6}
							put={put}
							ctx={{
								all: scanMeta(all),
								advanced: true,
								frame: stock ? "1d" : "1m",
								scanner: true,
							}}
						/>
						{r.left.key === "K棒" && (
							<small>
								趨勢填 0 只辨識外型。大於 0 時反轉型態另檢查前段漲跌。
							</small>
						)}
					</details>
				</>
			)}
			{depth < 5 &&
				(group || depth === 1) &&
				items.length < 12 &&
				r.op !== "not" && (
					<>
						<div className="scJoin">
							<button type="button" onClick={() => add(!adding)}>
								<Plus size={14} /> 新增條件
							</button>
							<button
								type="button"
								onClick={() =>
									append({ op: "and", children: [assignFrame(macd, null)] })
								}
							>
								＋ 群組
							</button>
						</div>
						{adding && (
							<div className="scPicker">
								{[
									["均線交叉", ma("up")],
									["K 線型態", engulf],
									["MACD", macd],
									["成交量", volume],
									[
										"價格行為",
										{
											...engulf,
											left: {
												...term(
													"PA",
													all.find((x) => x.key === "PA"),
												),
												output: "BreakUp",
											},
										},
									],
								].map(([k, v]) => (
									<button
										type="button"
										key={String(k)}
										onClick={() => custom(v as Rule)}
									>
										{String(k)}
									</button>
								))}
								<select
									aria-label="加入指標"
									value=""
									onChange={(e) => {
										const key = e.target.value;
										custom({
											...engulf,
											left: term(
												key,
												scanMeta(all).find((x) => x.key === key),
											),
										} as Rule);
									}}
								>
									<option value="" disabled>
										所有指標…
									</option>
									{scanMeta(all).map((m) => (
										<option key={m.key} value={m.key}>
											{m.key} · {m.name}
										</option>
									))}
								</select>
								<select
									aria-label="加入策略條件"
									value=""
									onChange={(e) => {
										const p = templates[Number(e.target.value)].program;
										append(
											p.filters
												? { op: "and", children: [p.entry, p.filters] }
												: p.entry,
										);
									}}
								>
									<option value="" disabled>
										加入策略進場與過濾…
									</option>
									{templates.map((x, i) => (
										<option key={x.key} value={i}>
											{x.program.name}
										</option>
									))}
								</select>
							</div>
						)}
					</>
				)}
		</div>
	);
}
