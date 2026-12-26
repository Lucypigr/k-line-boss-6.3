import { useState } from "react";
import catalog from "./labCatalog.json";
import { names, paramNames } from "./Action";
import {
	type Plan,
	type Group,
	type Leaf,
	type Term,
	seconds,
	leaves,
} from "./cross";
const titles: Record<string, string> = {
	Basic: "基礎 K 線",
	Line: "趨勢線與價位",
	PA: "價格行為",
	Geometry: "圖表型態",
	Divergence: "背離",
	Levels: "支撐壓力",
	TrendLine: "趨勢線",
	open: "開盤",
	high: "最高",
	low: "最低",
	close: "收盤",
	volume: "成交量",
	quote: "成交額",
	macd: "快慢線差",
	signal: "訊號線",
	histogram: "柱狀圖",
	mid: "中線",
	plus: "正向",
	minus: "負向",
};
export const title = (x: string) => titles[x] ?? names[x] ?? x;
export const label = (t: Term) =>
	title(t.key) +
	(t.out === "value" || title(t.key) === title(t.out)
		? ""
		: " · " + title(t.out)) +
	(t.params.n && (t.key !== "Basic" || t.out === "放量倍數")
		? " (" + t.params.n + ")"
		: "");
export const ops: Record<string, string> = {
	ge: "≥",
	le: "≤",
	gt: ">",
	lt: "<",
	eq: "＝",
	up: "向上穿越",
	down: "向下穿越",
	rising: "斜率為正",
	falling: "斜率為負",
};
export const modes: Record<string, string> = {
	state: "目前狀態",
	latest: "本整點剛收盤",
	recent: "最近 N 根內",
	streak: "連續 N 根",
};
type Item = {
	key: string;
	title: string;
	cat: string;
	help: string;
	outputs: string[];
	params: Record<string, number>;
	overlay: boolean;
};
const items = catalog.items as Item[];
export const meta = (k: string) => items.find((x) => x.key === k)!;
const term = (
	key: string,
	out = meta(key).outputs[0],
	params = meta(key).params,
): Term => ({ key, out, params });
const rule = (
	id: number,
	left = term("RSI"),
	frame = "1h",
	op = "ge",
	level = 70,
	right?: Term,
): Leaf => ({ id, left, right, op, level, frame, mode: "state", bars: 1 });
const bear = {
	...rule(2, term("K棒", "看跌吞噬"), "15m", "ge", 1),
	mode: "recent",
	bars: 4,
};
const bull = { ...bear, left: term("K棒", "看漲吞噬") };
const supports = rule(4, term("PA", "BreakUp"), "1h", "ge", 1);
const trend = rule(
	1,
	term("Basic", "close"),
	"4h",
	"down",
	0,
	term("TrendLine"),
);
const samples: Record<string, Group> = {
	"4h 跌破趨勢線 ＋ 15m 看跌吞噬": { logic: "AND", children: [trend, bear] },
	"4h 均線金叉 ＋ 15m 看漲吞噬": {
		logic: "AND",
		children: [
			rule(1, term("SMA"), "4h", "up", 0, term("SMA", "value", { n: 60 })),
			bull,
		],
	},
	"RSI 底背離 或 突破壓力": {
		logic: "OR",
		children: [rule(1, term("Divergence"), "1h", "ge", 1), supports],
	},
	"多週期巢狀 · RSI 與突破或吞噬": {
		logic: "AND",
		children: [
			rule(1, term("RSI"), "4h", "ge", 50),
			{ logic: "OR", children: [supports, bear] },
		],
	},
	自訂條件: { logic: "AND", children: [rule(1)] },
};
const common = ["RSI", "SMA", "EMA", "MACD", "K棒", "TrendLine", "PA", "BB"];
const choices = items.flatMap((x) =>
	x.outputs.map((out) => ({ x, out, text: label(term(x.key, out)) })),
);
const categories = [
	"常用",
	"支撐壓力",
	"通道與楔形",
	...new Set(items.map((x) => x.cat)),
];
function Pick({ t, change }: { t: Term; change: (t: Term) => void }) {
	const [show, toggle] = useState(false),
		[q, find] = useState(""),
		[cat, select] = useState("常用");
	const hits = choices.filter(({ x, out, text }) =>
		q
			? [text, x.title, x.key, x.cat, out]
					.join(" ")
					.toLowerCase()
					.includes(q.toLowerCase())
			: cat === "支撐壓力"
				? x.key === "Levels" ||
					(x.key === "PA" &&
						["區域", "突破"].includes(
							(catalog.groups as Record<string, string>)[out],
						)) ||
					["支撐反彈", "壓力遇阻"].includes(out)
				: cat === "通道與楔形"
					? x.key === "Geometry" ||
						(x.key === "PA" &&
							["通道", "楔形"].includes(
								(catalog.groups as Record<string, string>)[out],
							))
					: cat === "常用"
						? common.includes(x.key) && x.outputs[0] === out
						: x.cat === cat,
	);
	return (
		<div className="fxPick">
			<button type="button" onClick={() => toggle(!show)}>
				{label(t)}　⌕ 換指標
			</button>
			{show && (
				<div>
					<input
						type="search"
						placeholder="搜尋 RSI、吞噬、支撐…"
						value={q}
						onChange={(e) => find(e.target.value)}
					/>
					<div className="fxChips">
						{categories.map((c) => (
							<button
								type="button"
								data-on={cat === c && !q}
								key={c}
								onClick={() => {
									select(c);
									find("");
								}}
							>
								{c}
							</button>
						))}
					</div>
					<div className="fxHits">
						{hits.map(({ x, out, text }) => (
							<button
								type="button"
								key={x.key + out}
								onClick={() => {
									change(term(x.key, out));
									toggle(false);
									find("");
								}}
							>
								{text} {x.title !== x.key ? x.title : ""}
							</button>
						))}
						{!hits.length && "查無指標，試試分類"}
					</div>
				</div>
			)}
			<small>{meta(t.key).help}</small>
			{(t.key !== "Basic" || t.out === "放量倍數") &&
				Object.keys(t.params).length > 0 && (
					<details>
						<summary>調整參數 · {Object.values(t.params).join(" / ")}</summary>
						<div className="scanGrid">
							{Object.entries(t.params).map(([k, v]) => (
								<label key={k}>
									{paramNames[k] ??
										(
											{
												n: "期數",
												fast: "快線",
												slow: "慢線",
												signal: "訊號期數",
												body: "實體比例",
											} as Record<string, string>
										)[k] ??
										k}
									<input
										type="number"
										step="any"
										value={v}
										onChange={(e) =>
											change({
												...t,
												params: { ...t.params, [k]: +e.target.value },
											})
										}
									/>
								</label>
							))}
						</div>
					</details>
				)}
		</div>
	);
}
function Card({ r, change }: { r: Leaf; change: (r: Leaf) => void }) {
	const patch = (v: Partial<Leaf>) => change({ ...r, ...v });
	return (
		<details className="fxCard">
			<summary>
				{r.frame}　{label(r.left)} {ops[r.op]}{" "}
				{r.right
					? label(r.right)
					: ["falling", "rising"].includes(r.op)
						? ""
						: r.level}
			</summary>
			<label>
				原生週期
				<select
					value={r.frame}
					onChange={(e) => patch({ frame: e.target.value })}
				>
					{Object.keys(seconds).map((f) => (
						<option key={f}>{f}</option>
					))}
				</select>
			</label>
			<Pick
				t={r.left}
				change={(left) =>
					patch(
						left.key !== r.left.key || left.out !== r.left.out
							? {
									left,
									right: undefined,
									op: "ge",
									level: left.key === "RSI" ? 70 : 1,
								}
							: { left },
					)
				}
			/>
			<label>
				比較方式
				<select
					value={r.op}
					onChange={(e) =>
						patch({
							op: e.target.value,
							right: ["falling", "rising"].includes(e.target.value)
								? undefined
								: r.right,
						})
					}
				>
					{Object.entries(ops).map(([k, v]) => (
						<option value={k} key={k}>
							{v}
						</option>
					))}
				</select>
			</label>
			{!["falling", "rising"].includes(r.op) && (
				<>
					<label>
						<input
							type="checkbox"
							checked={!!r.right}
							onChange={(e) =>
								patch({ right: e.target.checked ? term("SMA") : undefined })
							}
						/>{" "}
						與另一指標比較
					</label>
					{r.right ? (
						<Pick t={r.right} change={(right) => patch({ right })} />
					) : (
						<label>
							門檻 · 型態成立填 1
							<input
								type="number"
								step="any"
								key={r.left.key + r.left.out}
								defaultValue={r.level}
								required
								onChange={(e) => patch({ level: e.target.valueAsNumber })}
							/>
						</label>
					)}
				</>
			)}
			<label>
				成立時機
				<select
					value={r.mode}
					onChange={(e) => patch({ mode: e.target.value })}
				>
					{Object.entries(modes).map(([k, v]) => (
						<option value={k} key={k}>
							{v}
						</option>
					))}
				</select>
			</label>
			{["recent", "streak"].includes(r.mode) && (
				<label>
					N 根
					<input
						type="number"
						min="1"
						max="500"
						value={r.bars}
						onChange={(e) => patch({ bars: +e.target.value })}
					/>
				</label>
			)}
		</details>
	);
}
function Branch({
	g,
	set,
	next,
	depth = 0,
}: {
	g: Group;
	set: (g: Group) => void;
	next: number;
	depth?: number;
}) {
	const add = (x: Group | Leaf) => set({ ...g, children: [...g.children, x] });
	return (
		<div className="fxBranch">
			<div className="fxChips">
				{(["AND", "OR"] as const).map((k) => (
					<button
						type="button"
						key={k}
						data-on={g.logic === k}
						onClick={() => set({ ...g, logic: k })}
					>
						{k === "AND" ? "AND 全部符合" : "OR 任一符合"}
					</button>
				))}
			</div>
			{g.children.map((x, i) => {
				const update = (v: Group | Leaf) =>
					set({ ...g, children: g.children.map((a, j) => (i === j ? v : a)) });
				return (
					<div
						className="fxRow"
						key={"id" in x ? x.id : "group" + leaves(x)[0].id}
					>
						{"id" in x ? (
							<Card r={x} change={update} />
						) : (
							<Branch g={x} set={update} next={next} depth={depth + 1} />
						)}
						{g.children.length > 1 && (
							<button
								type="button"
								onClick={() =>
									set({ ...g, children: g.children.filter((y) => y !== x) })
								}
							>
								移除{"id" in x ? "條件" : "群組"}
							</button>
						)}
					</div>
				);
			})}
			{!!next && (
				<div className="fxChips">
					<button type="button" onClick={() => add(rule(next))}>
						＋ 條件
					</button>
					{depth < 4 && (
						<button
							type="button"
							onClick={() => add({ logic: "OR", children: [rule(next)] })}
						>
							＋ 子群組
						</button>
					)}
				</div>
			)}
		</div>
	);
}
export function Fusion({ p, set }: { p: Plan; set: (p: Plan) => void }) {
	const [saved, store] = useState<{ id: string; name: string; p: Plan }[]>(
		() => {
			try {
				return JSON.parse(localStorage.getItem("labLibrary") ?? "[]");
			} catch {
				return [];
			}
		},
	);
	const [name, rename] = useState(""),
		[note, msg] = useState("");
	function persist(rows: typeof saved) {
		try {
			localStorage.setItem("labLibrary", JSON.stringify(rows));
			store(rows);
			msg("已更新本機策略庫");
		} catch {
			msg("未能寫入，請檢查本機空間");
		}
	}
	const rules = p.tree ? leaves(p.tree) : [];
	return (
		<div className="fx">
			<strong>自由組合 · 全指標與型態</strong>
			<small>
				點下方範本，再展開條件換指標。套用會取代目前入場條件。多空方向、分倉和出場設定保留。
			</small>
			<label>
				條件範本
				<select
					value=""
					onChange={(e) =>
						set({
							...p,
							tree: samples[e.target.value] ?? null,
							filters: [],
							entry: "all",
							preRank: false,
						})
					}
				>
					<option value="" disabled>
						選擇範本或自訂條件
					</option>
					{Object.keys(samples).map((k) => (
						<option key={k}>{k}</option>
					))}
					<option>清除條件 · 回簡易模式</option>
				</select>
			</label>
			{p.tree && (
				<>
					<label>
						排名順序
						<select
							value={Number(p.preRank)}
							onChange={(e) => set({ ...p, preRank: !!+e.target.value })}
						>
							<option value="0">先排名再篩選 · 不遞補</option>
							<option value="1">先篩選再排名 · 依序補足</option>
						</select>
					</label>
					<small>
						{p.preRank
							? "排名時只取符合者，保留未滿額資金。"
							: "僅在入榜商品內逐時尋找入場機會。"}
						每整點讀取已收盤 K，下一小時開盤撮合。15m 最近 4
						根涵蓋過去一小時。離線請用含 frames 的行情包。
					</small>
					<Branch
						g={p.tree}
						next={
							rules.length >= 16 ? 0 : Math.max(...rules.map((x) => x.id)) + 1
						}
						set={(tree) => set({ ...p, tree })}
					/>
					<button
						type="button"
						onClick={() => set({ ...p, tree: null, preRank: false })}
					>
						返回簡易入場
					</button>
				</>
			)}
			<details>
				<summary>我的實驗策略 · {saved.length}</summary>
				<input
					value={name}
					placeholder="輸入策略名稱"
					onChange={(e) => rename(e.target.value)}
				/>
				<button
					type="button"
					disabled={!name.trim()}
					onClick={() =>
						persist([
							{ id: crypto.randomUUID(), name: name.trim(), p },
							...saved,
						])
					}
				>
					另存新版本
				</button>
				<small>{note}</small>
				{saved.map((x) => (
					<div className="fxChips" key={x.id}>
						<b>{x.name}</b>
						<button
							type="button"
							onClick={() => {
								set(x.p);
								rename(x.name + " 副本");
							}}
						>
							複製編輯
						</button>
						<button
							type="button"
							onClick={() => persist(saved.filter((y) => y !== x))}
						>
							刪除
						</button>
					</div>
				))}
			</details>
		</div>
	);
}
