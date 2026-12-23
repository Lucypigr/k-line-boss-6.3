const regime: Record<string, string> = {
	strongUp: "強升",
	weakUp: "弱升",
	strongDown: "強跌",
	weakDown: "弱跌",
	range: "區間",
	contract: "收縮",
	expand: "擴張",
	high: "高波動",
	low: "低波動",
	transition: "轉換",
	illiquid: "流動性異常",
	unknown: "未就緒",
	stable: "已過暫停期",
	age: "持續根數",
	direction: "方向 −2 到 2",
	atrPct: "ATR 百分比",
	percentile: "波動百分位",
	confirm: "連續確認",
	dwell: "最短持續",
	pause: "轉換暫停",
	risk: "動態倉位與保護 0 關 1 開",
};
import { names, paramNames } from "./Action";
import { frames, type Meta } from "./chartApi";

export type Term = {
	key: string;
	output: string;
	params: Record<string, number>;
	lag: number;
	window: number;
	roll: string;
	frame: string | null;
	scale: number;
};
type Leaf = {
	timing?: { mode: "state" | "latest" | "recent" | "streak"; bars: number };
	op: string;
	left: Term;
	right: Term | number;
	high: number | null;
	consecutive: number;
};
type Group = { op: string; children: Rule[] };
export type Rule = Leaf | Group;
export type Program = {
	name: string;
	category: string;
	entry: Rule;
	exit: Rule;
	filters: Rule | null;
	cooldown: number;
	maxHold: number;
	perDay: number;
	quoteBudget: boolean;
	schemaVersion: "1";
};
const raw = ["close", "open", "high", "low", "volume"];
const words: Record<string, string> = {
	close: "收盤價",
	open: "開盤價",
	high: "最高價",
	low: "最低價",
	volume: "成交量",
	gt: "大於",
	lt: "小於",
	ge: "大於等於",
	le: "小於等於",
	eq: "等於",
	between: "介於",
	up: "向上穿越",
	down: "向下穿越",
};
export function term(key: string, meta?: Meta): Term {
	return {
		key,
		output: meta?.outputs[0] ?? "value",
		params: Object.fromEntries(
			Object.entries(meta?.params ?? {}).map(([k, v]) => [k, v.default]),
		),
		lag: 0,
		window: 1,
		roll: "mean",
		frame: null,
		scale: 1,
	};
}
export function leaf(): Leaf {
	return {
		op: "gt",
		left: term("close"),
		right: term("open"),
		high: null,
		consecutive: 1,
	};
}
export function ruleText(r: Rule): string {
	function text(t: Term | number) {
		if (typeof t === "number") return String(t);
		return (
			(words[t.key] ?? t.key) +
			(t.output === "value" ? "" : `.${t.output}`) +
			(Object.keys(t.params).length
				? ` (${Object.values(t.params).join(", ")})`
				: "") +
			(t.frame ? ` · ${t.frame}` : "") +
			(t.window > 1 ? ` ${t.roll}(${t.window})` : "") +
			(t.lag ? ` 前${t.lag}根` : "") +
			(t.scale === 1 ? "" : ` × ${t.scale}`)
		);
	}
	if ("children" in r)
		return (
			(r.op === "not" ? "NOT " : "") +
			"(" +
			r.children.map(ruleText).join(` ${r.op.toUpperCase()} `) +
			")"
		);
	return (
		text(r.left) +
		" " +
		words[r.op] +
		" " +
		text(r.right) +
		(r.high === null ? "" : ` 至 ${r.high}`) +
		(r.consecutive > 1 ? ` 連續 ${r.consecutive} 根` : "")
	);
}
export function Numeric({
	title,
	value,
	onChange,
	min,
	max,
}: {
	title: string;
	value: number;
	onChange: (n: number) => void;
	min?: number;
	max?: number;
}) {
	return (
		<label>
			{title}
			<input
				type="number"
				step="any"
				min={min}
				max={max}
				value={Number.isNaN(value) ? "" : value}
				onChange={(e) => onChange(e.target.valueAsNumber)}
			/>
		</label>
	);
}
type Context = {
	all: Meta[];
	frame: string;
	advanced: boolean;
	scanner?: boolean;
};
function Operand({
	value: t,
	put,
	ctx,
	side,
}: {
	value: Term;
	put: (t: Term) => void;
	ctx: Context;
	side: string;
}) {
	const labels: Record<string, string> = {
		trend: "前置趨勢根數",
		body: "長實體比例",
		small: "小實體上限",
		wick: "影線倍數",
		smooth: "平滑期",
	};
	const m = ctx.all.find((x) => x.key === t.key);
	const More = ctx.scanner ? "details" : "div";
	return (
		<div className="ruleTerm">
			<div className="wf">
				{ctx.advanced ? (
					<label>
						{side}資料
						<select
							value={t.key}
							onChange={(e) =>
								put({
									...term(
										e.target.value,
										ctx.all.find((x) => x.key === e.target.value),
									),
									frame: ctx.scanner ? t.frame : null,
								})
							}
						>
							{raw.map((k) => (
								<option key={k} value={k}>
									{words[k]}
								</option>
							))}
							{ctx.all.map((x) => (
								<option value={x.key} key={x.key}>
									{x.key} · {x.name}
								</option>
							))}
						</select>
					</label>
				) : (
					<b>
						{words[t.key] ?? t.key}
						{t.output !== "value" && ` · ${t.output}`}
					</b>
				)}
				{ctx.advanced && m && m.outputs.length > 1 && (
					<label>
						輸出
						<select
							value={t.output}
							onChange={(e) => put({ ...t, output: e.target.value })}
						>
							{m.outputs.map((o) => (
								<option key={o} value={o}>
									{t.key === "PA" && names[o] ? `${names[o]} · ` : ""}
									{t.key === "Regime" ? (regime[o] ?? o) : o}
								</option>
							))}
						</select>
					</label>
				)}
				{Object.entries(t.params).map(([key, v]) => (
					<Numeric
						key={key}
						title={`${side} ${t.key === "Regime" ? regime[key] : (ctx.scanner && ["K棒", "KDJ"].includes(t.key) && labels[key]) || paramNames[key] || key}`}
						value={v}
						min={m?.params[key]?.min}
						max={m?.params[key]?.max}
						onChange={(n) => put({ ...t, params: { ...t.params, [key]: n } })}
					/>
				))}
			</div>
			{ctx.advanced && (
				<More>
					{ctx.scanner && <summary>週期、回看與倍率</summary>}
					<div className="wf">
						<label>
							確認週期
							<select
								value={t.frame ?? ""}
								onChange={(e) => put({ ...t, frame: e.target.value || null })}
							>
								<option value="">跟隨 K 線</option>
								{frames.slice(frames.indexOf(ctx.frame)).map((f) => (
									<option key={f}>{f}</option>
								))}
							</select>
						</label>
						<Numeric
							title="回看根數"
							value={t.lag}
							onChange={(lag) => put({ ...t, lag })}
						/>
						<label>
							滾動方式
							<select
								value={t.roll}
								onChange={(e) => put({ ...t, roll: e.target.value })}
							>
								<option value="mean">平均</option>
								<option value="max">最大</option>
								<option value="min">最小</option>
							</select>
						</label>
						<Numeric
							title="視窗根數"
							value={t.window}
							onChange={(window) => put({ ...t, window })}
						/>
						<Numeric
							title="倍率"
							value={t.scale}
							onChange={(scale) => put({ ...t, scale })}
						/>
					</div>
				</More>
			)}
		</div>
	);
}
export function Editor({
	value: r,
	put,
	ctx,
	depth = 1,
}: {
	value: Rule;
	put: (r: Rule) => void;
	ctx: Context;
	depth?: number;
}) {
	const adv = ctx.advanced;
	const wrap = adv && depth < 6 && (
		<button type="button" onClick={() => put({ op: "and", children: [r] })}>
			建立群組
		</button>
	);
	if ("children" in r)
		return (
			<div className="group">
				{adv && (
					<div className="wrow">
						<select
							aria-label="群組邏輯"
							value={r.op}
							onChange={(e) => put({ ...r, op: e.target.value })}
						>
							<option value="and">AND 全部</option>
							<option value="or">OR 任一</option>
							<option value="not" disabled={r.children.length !== 1}>
								NOT 反向
							</option>
						</select>
						{wrap}
						{r.children.length === 1 && (
							<button type="button" onClick={() => put(r.children[0])}>
								解除群組
							</button>
						)}
					</div>
				)}
				{r.children.map((child, i) => (
					<div key={JSON.stringify(r.children.slice(0, i).map((x) => x.op))}>
						<details open={r.children.length === 1}>
							<summary>{ruleText(child)}</summary>
							<Editor
								value={child}
								ctx={ctx}
								depth={depth + 1}
								put={(next) =>
									put({
										...r,
										children: r.children.map((x, k) => (k === i ? next : x)),
									})
								}
							/>
							{adv && r.children.length > 1 && (
								<button
									type="button"
									onClick={() =>
										put({
											...r,
											children: r.children.filter((_, k) => i !== k),
										})
									}
								>
									移除此條件
								</button>
							)}
						</details>
					</div>
				))}
				{adv && r.op !== "not" && r.children.length < 12 && depth < 6 && (
					<button
						type="button"
						onClick={() => put({ ...r, children: [...r.children, leaf()] })}
					>
						新增條件
					</button>
				)}
			</div>
		);
	return (
		<div className="predicate">
			<Operand
				side="左側"
				ctx={ctx}
				value={r.left}
				put={(left) => put({ ...r, left })}
			/>
			{adv && (
				<div className="wf">
					<label>
						比較方式
						<select
							value={r.op}
							onChange={(e) => {
								const op = e.target.value;
								put({
									...r,
									op,
									right: op === "between" ? 0 : r.right,
									high: op === "between" ? 100 : null,
								});
							}}
						>
							{["gt", "lt", "ge", "le", "eq", "up", "down", "between"].map(
								(k) => (
									<option value={k} key={k}>
										{words[k]}
									</option>
								),
							)}
						</select>
					</label>
					{r.op !== "between" && (
						<label>
							比較對象
							<select
								value={typeof r.right === "number" ? "fixed" : "field"}
								onChange={(e) =>
									put({
										...r,
										right: e.target.value === "fixed" ? 0 : term("close"),
									})
								}
							>
								<option value="fixed">數值</option>
								<option value="field">資料與指標</option>
							</select>
						</label>
					)}
					{!r.timing && (
						<Numeric
							title="連續根數"
							value={r.consecutive}
							onChange={(consecutive) => put({ ...r, consecutive })}
						/>
					)}
				</div>
			)}
			{typeof r.right === "number" ? (
				<div className="wf">
					<Numeric
						title={r.op === "between" ? "下界" : "門檻"}
						value={r.right}
						onChange={(right) => put({ ...r, right })}
					/>
					{r.high !== null && (
						<Numeric
							title="上界"
							value={r.high}
							onChange={(high) => put({ ...r, high })}
						/>
					)}
				</div>
			) : (
				<Operand
					ctx={ctx}
					side="右側"
					value={r.right}
					put={(right) => put({ ...r, right })}
				/>
			)}
			{wrap}
		</div>
	);
}
