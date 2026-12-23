import { useEffect, useState } from "react";
import {
	FlaskConical,
	Plus,
	Activity,
	ArrowRight,
	LockKeyhole,
	Layers,
} from "lucide-react";
import { market, type Overview, type Dataset, type Series } from "./market";
import "./research.css";
type Strategy = {
	key: string;
	name: string;
	category: string;
	paths: string[];
};
type Axis = {
	family: string;
	path: string;
	values: (string | number)[];
	when: Record<string, string | number>;
};
type Scenario = Record<string, number>;
type Plan = {
	hypothesis: string;
	strategies: string[];
	markets: (Series & { reference?: string | null })[];
	costs: Scenario[];
	axes: Axis[];
	method: string;
	weights: Scenario;
	start: string;
	validation: string;
	holdout: string;
	end: string;
	seed: number;
	trials: number;
	seconds: number;
	ram: number;
	disk: number;
	cash: number;
	cores: number;
	top: number;
	minimum: number;
	cache: boolean;
	parent: number | null;
};
type Result = {
	metrics: Record<string, number | null>;
	score: number | null;
	reason: string;
	version: string;
};
type Trial = {
	seq: number;
	draw: {
		family: string;
		market: number;
		cost: number;
		params: Record<string, string | number>;
	};
	status: string;
	reason: string;
	rank: number | null;
	score: number | null;
	screen: Result | null;
	confirmation: { train: Result; validation: Result } | null;
	seconds: number;
	hits: number;
	fingerprint: string;
};
type Study = {
	id: number;
	plan: Plan;
	status: string;
	phase: string;
	reason: string;
	trials: Trial[];
	elapsed: number;
	count: number;
	completed: number;
	peak: number;
	bytes: number;
	cpu: number;
	candidates: number;
	failed: number;
	skipped: number;
	hits: number;
	misses: number;
};
const root = "/api/research";
async function api<T>(path: string, body?: unknown): Promise<T> {
	const r = await fetch(path, {
		method: body ? "POST" : "GET",
		headers: { "X-QuantLab": "research", "Content-Type": "application/json" },
		body: body ? JSON.stringify(body) : undefined,
	});
	const data = await r.json();
	if (!r.ok)
		throw Error(
			typeof data.detail === "string"
				? data.detail
				: (data.detail?.[0]?.msg ?? "研究工作失敗"),
		);
	return data;
}
const label: Record<string, string> = {
	total: "淨報酬",
	drawdown: "最大回撤",
	sharpe: "Sharpe",
	sortino: "Sortino",
	factor: "Profit Factor",
	trades: "完整交易",
	turnover: "換手倍數",
	costRatio: "成本占比",
	excess: "超額報酬",
	cost: "交易成本",
	benchmark: "買入持有",
	maker: "Maker",
	taker: "Taker",
	slip: "滑價",
	spread: "價差",
	trials: "試驗上限",
	seconds: "秒數上限",
	cores: "CPU 核心",
	ram: "RAM MiB",
	disk: "紀錄 MiB",
	minimum: "最少交易",
	seed: "隨機種子",
	cash: "初始資金",
	top: "事件複驗數",
	start: "訓練起日",
	validation: "初驗起日",
	holdout: "保留起日",
	end: "結束日",
	queued: "排隊中",
	running: "運算中",
	done: "已完成",
	limited: "資源限制",
	paused: "已暫停",
	cancelled: "已取消",
	failed: "失敗",
	candidate: "研究候選",
	screened: "向量初篩",
	pending: "等待運算",
	verifying: "事件複驗",
	excluded: "初驗未達門檻",
	skipped: "已略過",
	size: "倉位 %",
	stop: "停損 %",
	take: "停利 %",
	cooldown: "冷卻根數",
	perDay: "每日上限",
	maxHold: "持倉期限",
	order: "訂單型別",
	offset: "限價偏移",
	ttl: "有效根數",
};
const initial: Plan = {
	hypothesis: "均線週期與倉位對風險的影響",
	strategies: ["EMA"],
	markets: [],
	costs: [{ maker: 5, taker: 10, slip: 2, spread: 2 }],
	axes: [
		{ family: "EMA", path: "EMA.left.n", values: [4, 6, 8, 10], when: {} },
		{
			family: "EMA",
			path: "EMA.right.n",
			values: [16, 20, 24, 28, 32],
			when: {},
		},
	],
	method: "grid",
	weights: {
		total: 2,
		drawdown: 2,
		sharpe: 1,
		sortino: 1,
		factor: 1,
		trades: 0.25,
		turnover: 0.25,
		costRatio: 1,
		excess: 1,
	},
	start: "2024-01-01",
	validation: "2025-04-01",
	holdout: "2025-10-01",
	end: "2025-12-31",
	trials: 100,
	seconds: 300,
	cores: 1,
	ram: 1024,
	disk: 128,
	cash: 10000,
	seed: 42,
	minimum: 3,
	top: 5,
	cache: true,
	parent: null,
};
function bounds(d: Dataset) {
	const a = Date.parse(d.start),
		days = Math.floor((Date.parse(d.end) - a) / 86400000);
	const date = (n: number) =>
		new Date(a + n * 86400000).toISOString().slice(0, 10);
	return {
		...(d.source.startsWith("eq-")
			? { cash: /^eq-(TWSE|TPEX)/.test(d.source) ? 5000000 : 100000 }
			: {}),
		start: date(0),
		validation: date(Math.floor(days * 0.6)),
		holdout: date(Math.floor(days * 0.8)),
		end: date(days - 1),
	};
}
const scalar = (s: string) =>
	s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : s.trim();
function values(s: string) {
	if (s.includes(":")) {
		const [a, b, c] = s.split(":").map(Number);
		if (!(c > 0 && a <= b && (b - a) / c < 1000)) return [];
		return Array.from({ length: Math.floor((b - a) / c + 1e-9) + 1 }, (_, i) =>
			Number((a + i * c).toPrecision(12)),
		);
	}
	return s
		.split(/[,，]/)
		.filter((v) => v.trim())
		.map(scalar);
}
function Choice({
	axis,
	change,
	options,
	prior,
	fields,
	remove,
}: {
	axis: Axis;
	change: (a: Axis) => void;
	options: Strategy[];
	prior: Axis[];
	fields: string[];
	remove: () => void;
}) {
	const [text, set] = useState(axis.values.join(","));
	const condition = Object.keys(axis.when)[0];
	prior = prior.filter((a) => a.family === "*" || axis.family === a.family);
	return (
		<div className="rxAxis">
			<label>
				適用策略
				<select
					value={axis.family}
					onChange={(e) =>
						change({ ...axis, family: e.target.value, path: "size", when: {} })
					}
				>
					<option value="*">全部策略</option>
					{options.map((o) => (
						<option key={o.key} value={o.key}>
							{o.name}
						</option>
					))}
				</select>
			</label>
			<label>
				研究參數
				<select
					value={axis.path}
					onChange={(e) => change({ ...axis, path: e.target.value })}
				>
					{fields.map((k) => (
						<option key={k} value={k}>
							{label[k] ?? k}
						</option>
					))}
				</select>
			</label>
			<label>
				取值 · {axis.values.length} 組
				<input
					required
					value={text}
					onChange={(e) => {
						set(e.target.value);
						change({ ...axis, values: values(e.target.value) });
					}}
				/>
			</label>
			<label>
				啟用條件
				<select
					value={condition ?? ""}
					onChange={(e) =>
						change({
							...axis,
							when: e.target.value
								? {
										[e.target.value]:
											prior.find((a) => a.path === e.target.value)?.values[0] ??
											0,
									}
								: {},
						})
					}
				>
					<option value="">一律啟用</option>
					{prior
						.filter((a) => a.family === "*" || axis.family === a.family)
						.map((a, i) => (
							<option key={String(i) + a.path} value={a.path}>
								{label[a.path] ?? a.path} 等於
							</option>
						))}
				</select>
			</label>
			{condition && (
				<label>
					條件值
					<select
						value={axis.when[condition]}
						onChange={(e) =>
							change({ ...axis, when: { [condition]: scalar(e.target.value) } })
						}
					>
						{prior
							.find((a) => a.path === condition)
							?.values.map((v, i) => (
								<option key={String(i) + v}>{v}</option>
							))}
					</select>
				</label>
			)}
			<button type="button" onClick={remove}>
				移除
			</button>
		</div>
	);
}
function Wizard({
	p,
	set,
	library,
	sets,
	launch,
	workshop,
	busy,
}: {
	p: Plan;
	set: (p: Plan) => void;
	library: Strategy[];
	sets: Dataset[];
	launch: () => void;
	workshop: () => void;
	busy: boolean;
}) {
	const [step, next] = useState(0);
	useEffect(() => {
		if (step > 0)
			document.querySelector(".rxCard")?.scrollIntoView({ block: "start" });
	}, [step]);
	const patch = (o: Partial<Plan>) => set({ ...p, ...o });
	const selected = library.filter((x) => p.strategies.includes(x.key));
	const [filter, search] = useState("");
	const id = (d: Series) => [d.symbol, d.source, d.frame].join("/");
	const fields = (a: Axis) =>
		a.family === "*"
			? [
					"size",
					"stop",
					"take",
					"cooldown",
					"perDay",
					"maxHold",
					"order",
					"offset",
					"ttl",
					"participation",
					"lot",
					"tick",
					"minimum",
					"policy",
				]
			: (selected.find((s) => s.key === a.family)?.paths ?? []);
	const volume =
		p.strategies.reduce(
			(sum, k) =>
				sum +
				p.axes
					.filter((a) => a.family === "*" || a.family === k)
					.reduce((n, a) => n * a.values.length, 1),
			0,
		) *
		p.costs.length *
		p.markets.length;
	return (
		<section className="rxCard">
			<div className="rxLine">
				{["市場與策略", "參數與成本", "排序與資源"].map((name, i) => (
					<button
						key={name}
						type="button"
						aria-pressed={step === i}
						onClick={() => next(i)}
					>
						{i + 1}　{name}
					</button>
				))}
			</div>
			{step === 0 ? (
				<>
					<label>
						研究假設
						<input
							maxLength={250}
							value={p.hypothesis}
							onChange={(e) => patch({ hypothesis: e.target.value })}
						/>
					</label>
					<p>
						切換市場會重設選取與日期。股票僅日線，成本情境費率另加於市場稅費。公司行為未完整認證。
					</p>
					<h3>市場資料 · {p.markets.length}</h3>
					<div className="rxLine">
						{sets.map((d) => {
							const area = (x: Series) =>
								x.source.startsWith("eq-")
									? /^eq-(TWSE|TPEX)/.test(x.source)
										? "TW"
										: "US"
									: "CRYPTO";
							const replace =
								p.markets.length > 0 && area(p.markets[0]) !== area(d);
							const on = p.markets.some((m) => id(m) === id(d));
							return (
								<button
									key={id(d)}
									type="button"
									aria-pressed={on}
									onClick={() =>
										patch({
											markets: on
												? p.markets.filter((m) => id(m) !== id(d))
												: [
														...(replace ? [] : p.markets),
														{
															symbol: d.symbol,
															source: d.source,
															frame: d.frame,
														},
													],
											...(!p.markets.length || replace ? bounds(d) : {}),
										})
									}
								>
									{d.symbol} · {d.frame} <small>{d.source}</small>
								</button>
							);
						})}
					</div>
					{!sets.length && <p>請先到市場中心準備至少三個完整 UTC 日的行情。</p>}
					{p.markets.map((d, i) => (
						<div key={id(d)} className="rxLine">
							<small>
								{id(d)}　{sets.find((x) => id(x) === id(d))?.start.slice(0, 10)}{" "}
								起
							</small>
							<select
								aria-label="相關係數對照"
								value={d.reference ?? ""}
								onChange={(e) =>
									patch({
										markets: p.markets.map((m, j) =>
											i === j ? { ...d, reference: e.target.value || null } : m,
										),
									})
								}
							>
								<option value="">無對照商品</option>
								{sets
									.filter(
										(x) =>
											x.source === d.source &&
											x.frame === d.frame &&
											x.symbol !== d.symbol,
									)
									.map((x) => (
										<option key={x.symbol}>{x.symbol}</option>
									))}
							</select>
						</div>
					))}
					<h3>依時間切割 · UTC</h3>
					<div className="rxGrid">
						{(["start", "validation", "holdout", "end"] as const).map((k) => (
							<label key={k}>
								{label[k]}
								<input
									type="date"
									value={p[k]}
									onChange={(e) => patch({ [k]: e.target.value })}
								/>
							</label>
						))}
					</div>
					<small>
						<LockKeyhole size={13} />{" "}
						保留期不計算、不排名。初驗只在訓練排名固定後執行。
					</small>
					<div className="rxLine">
						<h3>策略 · {p.strategies.length}</h3>
						<input
							placeholder="搜尋策略或分類"
							value={filter}
							onChange={(e) => search(e.target.value)}
						/>
						<button type="button" onClick={workshop}>
							編輯工坊條件
						</button>
					</div>
					<div className="rxLine rxList">
						{library
							.filter((o) =>
								(o.key + o.name + o.category)
									.toLowerCase()
									.includes(filter.toLowerCase()),
							)
							.map((o) => {
								const on = p.strategies.includes(o.key);
								return (
									<button
										key={o.key}
										type="button"
										aria-pressed={on}
										onClick={() =>
											patch({
												strategies: on
													? p.strategies.filter((k) => k !== o.key)
													: [...p.strategies, o.key],
												axes: on
													? p.axes.filter((a) => a.family !== o.key)
													: p.axes,
											})
										}
									>
										{o.name} {o.key.startsWith("v") ? o.key : ""}
									</button>
								);
							})}
					</div>
				</>
			) : step === 1 ? (
				<>
					<div className="rxLine">
						<h3>搜尋空間</h3>
						<button
							type="button"
							onClick={() =>
								patch({
									axes: [
										...p.axes,
										{
											family: "*",
											path: "size",
											values: [25, 50, 75],
											when: {},
										},
									],
								})
							}
						>
							新增參數
						</button>
					</div>
					<small>
						逗號分隔，或輸入 起點:終點:步長。例 5:20:5。entry 和 exit
						分別指定進出場，EMA.left.n 同步兩側規則的左運算元。比較可用
						gt、lt、up、down。價格行為選 PA，市場狀態選 Regime 路徑。
					</small>
					{p.axes.map((a, i) => (
						<Choice
							key={String(i) + a.path + a.family}
							axis={a}
							prior={p.axes.slice(0, i)}
							fields={fields(a)}
							options={selected}
							change={(x) =>
								patch({ axes: p.axes.map((y, j) => (i === j ? x : y)) })
							}
							remove={() => patch({ axes: p.axes.filter((_, j) => j !== i) })}
						/>
					))}
					<div className="rxLine">
						<h3>成本情境 · bp</h3>
						<button
							type="button"
							onClick={() =>
								patch({ costs: [...p.costs, { ...p.costs[0], taker: 15 }] })
							}
						>
							新增成本情境
						</button>
					</div>
					{p.costs.map((c, i) => (
						<div key={String(i) + Object.keys(c).join()} className="rxAxis">
							{Object.keys(c).map((k) => (
								<label key={k}>
									{label[k]}
									<input
										type="number"
										value={c[k]}
										onChange={(e) =>
											patch({
												costs: p.costs.map((v, j) =>
													i === j ? { ...c, [k]: Number(e.target.value) } : v,
												),
											})
										}
									/>
								</label>
							))}
							{i > 0 && (
								<button
									type="button"
									onClick={() =>
										patch({ costs: p.costs.filter((_, j) => j !== i) })
									}
								>
									移除
								</button>
							)}
						</div>
					))}
				</>
			) : (
				<>
					<div className="rxLine">
						<h3>搜尋方法</h3>
						{["grid", "random", "tpe"].map((m, i) => (
							<button
								type="button"
								key={m}
								aria-pressed={p.method === m}
								onClick={() => patch({ method: m })}
							>
								{["網格 Grid", "隨機 Random", "離散 TPE"][i]}
							</button>
						))}
					</div>
					<h3>評分權重</h3>
					<small>
						提高報酬、風險調整績效、樣本數及超額報酬。懲罰回撤、成本及換手。至少保留一項風險或成本權重。
					</small>
					<div className="rxGrid">
						{Object.keys(p.weights).map((k) => (
							<label key={k}>
								{label[k]}
								<input
									type="number"
									value={p.weights[k]}
									onChange={(e) =>
										patch({
											weights: { ...p.weights, [k]: Number(e.target.value) },
										})
									}
								/>
							</label>
						))}
					</div>
					<h3>工作預算</h3>
					<div className="rxGrid">
						{(
							[
								"trials",
								"seconds",
								"cores",
								"ram",
								"disk",
								"seed",
								"minimum",
								"top",
								"cash",
							] as const
						).map((k) => (
							<label key={k}>
								{label[k]}
								<input
									type="number"
									value={p[k]}
									onChange={(e) => patch({ [k]: Number(e.target.value) })}
								/>
							</label>
						))}
					</div>
					<small>
						每核心至少 256
						MiB。試驗次數含無效、失敗和重複提案。只儲存研究結果，不會送單。
					</small>
					<button
						type="button"
						aria-pressed={p.cache}
						onClick={() => patch({ cache: !p.cache })}
					>
						共用資料與特徵快取 · {p.cache ? "開" : "關"}
					</button>
				</>
			)}
			<div className="rxLine rxFoot">
				<small>
					最多 {Math.min(volume, p.trials)} 次 · 原始空間 {volume} 組
				</small>
				{step > 0 && (
					<button type="button" onClick={() => next(step - 1)}>
						上一步
					</button>
				)}
				{step < 2 ? (
					<button
						type="button"
						className="rxPrimary"
						onClick={() => next(step + 1)}
					>
						下一步 <ArrowRight size={14} />
					</button>
				) : (
					<button
						type="button"
						disabled={busy || !volume || !p.hypothesis.trim()}
						className="rxPrimary"
						onClick={launch}
					>
						加入研究佇列
					</button>
				)}
			</div>
		</section>
	);
}
const fmt = (n: number | null | undefined, pct = false) =>
	n == null ? "N/A" : (n * (pct ? 100 : 1)).toFixed(2) + (pct ? "%" : "");
const pct = ["total", "excess", "benchmark", "costRatio", "drawdown"];
const measure = (r: Trial, k: string) =>
	fmt(r.screen?.metrics[k], pct.includes(k));
function Figures({
	study,
	rows,
	pick,
}: {
	study: Study;
	rows: Trial[];
	pick: (n: number) => void;
}) {
	const axes = Array.from(
		new Set([...study.plan.axes.map((a) => a.path), "策略", "市場", "成本"]),
	);
	const [x, X] = useState(axes[0]),
		[y, Y] = useState(axes[1]);
	const attr = (r: Trial, k: string) =>
		String(
			k === "策略"
				? r.draw.family
				: k === "市場"
					? study.plan.markets[r.draw.market].symbol +
						"·" +
						study.plan.markets[r.draw.market].frame
					: k === "成本"
						? r.draw.cost + 1
						: (r.draw.params[k] ?? "—"),
		);
	const valid = rows.filter((r) => r.score != null);
	if (!valid.length)
		return <small>暫無通過統計門檻的試驗。請查看試驗原因。</small>;
	const groups = (k: string) =>
		[...new Set(valid.map((r) => attr(r, k)))].sort((a, b) =>
			a.localeCompare(b, undefined, { numeric: true }),
		);
	const xs = groups(x),
		ys = groups(y);
	const a = new Map<string, Trial[]>();
	const b = new Map<string, Trial[]>();
	for (const r of valid) {
		const h = JSON.stringify([attr(r, x), attr(r, y)]);
		if (!a.has(h)) a.set(h, []);
		a.get(h)?.push(r);
		const k = attr(r, x);
		if (!b.has(k)) b.set(k, []);
		b.get(k)?.push(r);
	}
	const axis = (k: string, fn: (v: string) => void, title: string) => (
		<select aria-label={title} value={k} onChange={(e) => fn(e.target.value)}>
			{axes.map((o) => (
				<option key={o} value={o}>
					{label[o] ?? o}
				</option>
			))}
		</select>
	);
	const returns = valid.map((t) => Number(t.screen?.metrics.total));
	const lo = Math.min(0, ...returns),
		hi = Math.max(0.00001, ...returns);
	const max = Math.max(
		0.001,
		...valid.map((t) => Number(t.screen?.metrics.drawdown)),
	);
	const py = (n: number) => 18 + ((hi - n) * 155) / (hi - lo);
	const px = (n: number) => 64 + (n * 296) / max;
	const mean = (list: Trial[]) =>
		list.reduce((v, t) => v + Number(t.score), 0) / list.length;
	return (
		<div className="rxCharts">
			<section>
				<h3>參數熱圖 · 訓練平均分</h3>
				<div className="rxLine">
					{axis(x, X, "熱圖橫軸")}
					{axis(y, Y, "熱圖縱軸")}
				</div>
				{xs.length * ys.length > 2500 ? (
					<small>格數超過 2,500，請縮小篩選範圍或改選座標軸。</small>
				) : (
					<div className="rxScroll">
						<table className="rxHeat">
							<thead>
								<tr>
									<th>Y ＼ X</th>
									{xs.map((v) => (
										<th key={v}>{v}</th>
									))}
								</tr>
							</thead>
							<tbody>
								{ys.map((v) => (
									<tr key={v}>
										<th>{v}</th>
										{xs.map((u) => {
											const set = a.get(JSON.stringify([u, v]));
											const score = set ? mean(set) : null;
											return (
												<td key={u}>
													{set && score != null ? (
														<button
															type="button"
															title={`${set.length} 筆，查看首筆`}
															onClick={() => pick(set[0].seq)}
															style={{
																background: `rgba(${score < 0 ? "237,100,99" : "34,202,161"},${0.14 + Math.min(0.7, Math.abs(score) * 2.5)})`,
															}}
														>
															{fmt(score)}
														</button>
													) : (
														"·"
													)}
												</td>
											);
										})}
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</section>
			<section>
				<h3>淨報酬 × 最大回撤</h3>
				<svg role="img" aria-label="報酬風險散點圖" viewBox="0 0 390 208">
					{[hi, 0, lo]
						.filter((v, i, l) => l.indexOf(v) === i)
						.map((v) => (
							<g key={v}>
								<line x1="64" x2="360" y1={py(v)} y2={py(v)} stroke="#344456" />
								<text x="1" y={py(v) + 4}>
									{fmt(v, true)}
								</text>
							</g>
						))}
					{valid.map((t) => (
						<circle
							key={t.seq}
							r={t.rank ? 5 : 3}
							cx={px(Number(t.screen?.metrics.drawdown))}
							cy={py(Number(t.screen?.metrics.total))}
							opacity={t.rank ? 1 : 0.62}
							fill={t.rank ? "#ffc766" : "#55d5c7"}
						>
							<title>
								#{t.seq} · {measure(t, "total")} / {measure(t, "drawdown")}
							</title>
						</circle>
					))}
					<text x="64" y="198">
						0%
					</text>
					<text x="175" y="198">
						最大回撤
					</text>
					<text x="304" y="198">
						{fmt(max, true)}
					</text>
				</svg>
				<small>每點為通過門檻的向量初篩，金色為入選複驗。</small>
			</section>
			<details className="rxWide">
				<summary>依橫軸參數查看淨報酬分布</summary>
				<div className="rxScroll">
					<table>
						<thead>
							<tr>
								{[x, "樣本", "最低", "中位", "最高"].map((k) => (
									<th key={k}>{k}</th>
								))}
							</tr>
						</thead>
						<tbody>
							{xs.map((u) => {
								const nums =
									b
										.get(u)
										?.map((t) => Number(t.screen?.metrics.total))
										.sort((a, b) => a - b) ?? [];
								return (
									<tr key={u}>
										<td>{u}</td>
										<td>{nums.length}</td>
										<td>{fmt(nums[0], true)}</td>
										<td>
											{fmt(
												(nums[Math.floor((nums.length - 1) / 2)] +
													nums[Math.floor(nums.length / 2)]) /
													2,
												true,
											)}
										</td>
										<td>{fmt(nums.at(-1), true)}</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
			</details>
		</div>
	);
}
function Results({ s, save }: { s: Study; save: (r: Trial) => void }) {
	const [status, filter] = useState(""),
		[family, choose] = useState(""),
		[pos, move] = useState(0),
		[seq, pick] = useState(0);
	const rows = s.trials
		.filter(
			(t) =>
				(!family || t.draw.family === family) &&
				(!status || t.status === status),
		)
		.sort((a, b) => (b.score ?? -2) - (a.score ?? -2) || a.seq - b.seq);
	const t = s.trials.find((r) => r.seq === seq);
	const columns = [
		"total",
		"drawdown",
		"sharpe",
		"sortino",
		"factor",
		"trades",
		"turnover",
		"cost",
		"costRatio",
		"benchmark",
		"excess",
	];
	return (
		<>
			<div className="rxLine">
				<h3>研究結果</h3>
				<select
					aria-label="策略篩選"
					value={family}
					onChange={(e) => {
						choose(e.target.value);
						move(0);
					}}
				>
					<option value="">所有策略</option>
					{s.plan.strategies.map((v) => (
						<option key={v}>{v}</option>
					))}
				</select>
				<select
					aria-label="狀態篩選"
					value={status}
					onChange={(e) => {
						filter(e.target.value);
						move(0);
					}}
				>
					<option value="">全部狀態</option>
					{Array.from(new Set([...s.trials.map((t) => t.status), status]))
						.filter(Boolean)
						.map((v) => (
							<option key={v} value={v}>
								{label[v]}
							</option>
						))}
				</select>
			</div>
			<Figures study={s} rows={rows} pick={pick} />
			{t && (
				<div className="rxDetail">
					<div className="rxLine">
						<strong>
							#{t.seq} · {t.draw.family} · {label[t.status]}
						</strong>
						{t.status === "candidate" && (
							<button type="button" onClick={() => save(t)}>
								另存為新策略版本
							</button>
						)}
						<button type="button" onClick={() => pick(0)}>
							關閉明細
						</button>
					</div>
					<p>{t.reason || "訓練排序固定，初驗資料不回饋搜尋。"}</p>
					<small>
						{JSON.stringify(t.draw.params)} ·{" "}
						{JSON.stringify(s.plan.costs[t.draw.cost])} · {t.fingerprint}
					</small>
					<div className="rxScroll">
						<table>
							<thead>
								<tr>
									<th>績效</th>
									<th>向量訓練</th>
									<th>事件訓練</th>
									<th>事件初驗</th>
								</tr>
							</thead>
							<tbody>
								{columns.map((k) => (
									<tr key={k}>
										<td>{label[k]}</td>
										<td>{measure(t, k)}</td>
										<td>
											{fmt(t.confirmation?.train.metrics[k], pct.includes(k))}
										</td>
										<td>
											{fmt(
												t.confirmation?.validation.metrics[k],
												pct.includes(k),
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</div>
			)}
			<div className="rxLine">
				<strong>試驗清單 · {rows.length}</strong>
				<small>依訓練分數排序。點編號檢查事件複驗。</small>
			</div>
			<div className="rxScroll">
				<table>
					<thead>
						<tr>
							{[
								"編號",
								"策略",
								"狀態",
								"市場",
								"分數",
								"初驗報酬",
								...columns.map((k) => label[k]),
								"原因",
								"參數",
							].map((k) => (
								<th key={k}>{k}</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.slice(pos, pos + 40).map((r) => {
							const m = s.plan.markets[r.draw.market];
							return (
								<tr key={r.seq}>
									<td>
										<button type="button" onClick={() => pick(r.seq)}>
											#{r.seq}
										</button>
									</td>
									<td>{r.draw.family}</td>
									<td className={r.status === "candidate" ? "rxGood" : ""}>
										{label[r.status]}
									</td>
									<td>
										{m.symbol} · {m.frame}
									</td>
									<td>{fmt(r.score)}</td>
									<td>{fmt(r.confirmation?.validation.metrics.total, true)}</td>
									{columns.map((k) => (
										<td key={k}>{measure(r, k)}</td>
									))}
									<td>{r.reason}</td>
									<td>{JSON.stringify(r.draw.params)}</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
			<div className="rxLine">
				<button type="button" disabled={!pos} onClick={() => move(pos - 40)}>
					上一頁
				</button>
				{pos / 40 + 1} / {Math.max(1, Math.ceil(rows.length / 40))}
				<button
					type="button"
					disabled={pos + 40 >= rows.length}
					onClick={() => move(pos + 40)}
				>
					下一頁
				</button>
			</div>
		</>
	);
}
export default function Research({
	workshop,
	initialId,
}: {
	workshop: () => void;
	initialId?: number;
}) {
	const [lib, library] = useState<Strategy[]>([]),
		[sets, catalog] = useState<Dataset[]>([]),
		[p, set] = useState(initial),
		[history, list] = useState<Study[]>([]),
		[s, show] = useState<Study>(),
		[id, select] = useState(initialId ?? -1),
		[message, note] = useState(""),
		[busy, lock] = useState(false),
		[rev, refresh] = useState(0);
	useEffect(() => {
		Promise.all([
			api<Strategy[]>(`${root}/library`),
			market<Overview>("overview?equities=true"),
		])
			.then(([l, o]) => {
				library(l);
				catalog(o.datasets);
				const d =
					o.datasets.find((x) => x.frame === "1d" && x.symbol === "BTCUSDT") ??
					o.datasets[0];
				if (d)
					set((prev) =>
						prev.markets.length
							? prev
							: {
									...prev,
									markets: [
										{ symbol: d.symbol, source: d.source, frame: d.frame },
									],
									...bounds(d),
								},
					);
			})
			.catch((e) => note(e.message));
	}, []);
	useEffect(() => {
		let live = true,
			timer: number;
		async function poll() {
			try {
				const jobs = await api<Study[]>(root);
				if (!live) return;
				list(jobs);
				if (id < 0) {
					select(jobs[0]?.id ?? 0);
					return;
				}
				if (id) {
					const data = await api<Study>(`${root}/${id}`);
					if (live) show(data);
				}
				if (live && jobs.some((j) => ["running", "queued"].includes(j.status)))
					timer = window.setTimeout(poll, 1100);
			} catch (e) {
				if (live) note(String(e));
			}
		}
		if (rev >= 0) void poll();
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [id, rev]);
	async function guard(fn: () => Promise<void>) {
		lock(true);
		note("");
		try {
			await fn();
			refresh((v) => v + 1);
		} catch (e) {
			note(String(e));
		} finally {
			lock(false);
		}
	}
	function open(n: number) {
		select(n);
		show(undefined);
		note("");
	}
	function submit(path: string, body: unknown) {
		void guard(async () => {
			const r = await api<{ id: number }>(path, body);
			if (r.id !== id) open(r.id);
		});
	}
	function save(t: Trial) {
		void guard(async () => {
			const spec = await api<{ program: { name: string } }>(
				`${root}/${id}/candidate/${t.seq}`,
			);
			spec.program.name =
				Array.from(spec.program.name).slice(0, 31).join("") +
				` R${id}-T${t.seq}`;
			const item = await api<{ version: number }>("/api/strategies", {
				spec,
				parent: null,
			});
			note(`已另存至策略工坊 v${item.version} · ${spec.program.name}`);
			library(await api<Strategy[]>(`${root}/library`));
		});
	}
	return (
		<div className="rx">
			<header className="rxLine">
				<h1>
					<FlaskConical /> 研究中心
				</h1>
				<button
					type="button"
					className="rxPrimary"
					onClick={() => {
						set({
							...initial,
							markets: p.markets,
							...(sets.length
								? bounds(
										sets.find(
											(d) =>
												d.symbol === p.markets[0]?.symbol &&
												d.frame === p.markets[0]?.frame,
										) ?? sets[0],
									)
								: {}),
						});
						open(0);
					}}
				>
					<Plus size={16} /> 新增研究
				</button>
			</header>
			<div className="rxLine">
				<select
					aria-label="實驗紀錄"
					value={id}
					onChange={(e) => open(Number(e.target.value))}
				>
					<option value={0}>建立精靈</option>
					{history.map((j) => (
						<option key={j.id} value={j.id}>
							#{j.id} · {label[j.status]} · {j.plan.hypothesis}
						</option>
					))}
				</select>
				<small>
					<Layers size={13} /> {history.length} 筆研究 ·{" "}
					{history.filter((j) => j.status === "queued").length} 筆排隊
				</small>
				<button type="button" onClick={() => refresh((v) => v + 1)}>
					重新整理
				</button>
			</div>
			{message && (
				<p className="rxMessage" role="status">
					{message}
				</p>
			)}
			{id === 0 ? (
				<Wizard
					p={p}
					set={set}
					library={lib}
					sets={sets}
					launch={() => submit(root, p)}
					workshop={workshop}
					busy={busy}
				/>
			) : s ? (
				<section className="rxCard">
					<div className="rxLine">
						<h2>{s.plan.hypothesis}</h2>
						<strong className="rxGood">
							<Activity size={14} /> {label[s.status]} ·{" "}
							{s.phase === "verify" ? "事件複驗" : s.plan.method.toUpperCase()}
						</strong>
					</div>
					<small>
						#{id} {s.plan.parent ? `· 衍生自 #${s.plan.parent}` : ""}　訓練{" "}
						{s.plan.start} 起　初驗 {s.plan.validation} 起　保留{" "}
						{s.plan.holdout} 至 {s.plan.end} · UTC
					</small>
					<progress
						max={s.status === "done" ? s.count : s.plan.trials}
						value={s.completed}
					/>
					<div className="rxStats">
						{[
							[
								"完成試驗",
								`${s.completed} / ${s.status === "done" ? s.count : s.plan.trials}`,
							],
							["研究候選", s.candidates],
							["失敗 / 略過", `${s.failed} / ${s.skipped}`],
							["經過時間", `${fmt(s.elapsed)} s`],
							["峰值 RAM", `${fmt(s.peak / 1048576)} MiB`],
							["快取命中", s.hits ?? 0],
						].map(([k, v]) => (
							<div key={k}>
								<small>{k}</small>
								<b>{v}</b>
							</div>
						))}
					</div>
					<div className="rxLine">
						{["running", "queued", "paused"].includes(s.status) ? (
							(s.status === "paused"
								? ["resume", "cancel"]
								: ["pause", "cancel"]
							).map((k) => (
								<button
									type="button"
									disabled={busy}
									key={k}
									onClick={() => submit(`${root}/${id}/${k}`, {})}
								>
									{k === "resume"
										? "繼續"
										: k === "pause"
											? "暫停"
											: "取消研究"}
								</button>
							))
						) : (
							<button
								type="button"
								disabled={busy}
								onClick={() => submit(`${root}/${id}/repeat`, {})}
							>
								原快照重跑
							</button>
						)}
						<button
							type="button"
							onClick={() => {
								set({ ...s.plan, parent: id });
								open(0);
							}}
						>
							修改為新版本
						</button>
						{["csv", "json"].map((k) => (
							<a key={k} href={`${root}/${id}/export/${k}`} download>
								{k.toUpperCase()}
							</a>
						))}
					</div>
					{s.reason && <p>{s.reason}</p>}
					<details>
						<summary>研究設定與資源紀錄</summary>
						<pre>
							{JSON.stringify(
								{ plan: s.plan, cpu: s.cpu, bytes: s.bytes, misses: s.misses },
								null,
								2,
							)}
						</pre>
					</details>
					<Results key={id} s={s} save={save} />
				</section>
			) : (
				<small>載入研究資料…</small>
			)}
		</div>
	);
}
