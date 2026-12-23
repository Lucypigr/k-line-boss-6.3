import { useEffect, useState } from "react";
import { ShieldCheck, LockKeyhole, FileDown } from "lucide-react";
import "./research.css";
import "./evidence.css";

type Market = { symbol: string; source: string; frame: string };
type Plan = {
	hypothesis: string;
	markets: Market[];
	costs: Record<string, number>[];
	method: string;
	start: string;
	validation: string;
	holdout: string;
	end: string;
};
type Study = { id: number; status: string; plan: Plan };
type History = { id: number; state: string; stage: string; experiment: number };
const presets = {
	train: 180,
	test: 60,
	purge: 2,
	embargo: 2,
	blocks: 6,
	draws: 1000,
	block: 5,
	seed: 42,
	trades: 3,
	minReturn: 0,
	minExcess: 0,
	maxDD: 0.25,
	maxPBO: 0.5,
	minDSR: 0.95,
	minStable: 0.5,
	minStress: 0,
	minRobust: 0.5,
	tolerance: 0.05,
};
type Rule = typeof presets & {
	experiment: number;
	market: number;
	cost: number;
	hypothesis: string;
	mode: string;
	seen: boolean;
	final: string;
	parent: number | null;
};
type Stats = {
	total: number;
	benchmark?: number;
	drawdown: number;
	sharpe: number | null;
	trades: number;
	tradeShare?: number;
	barShare?: number;
	start?: string;
	until?: string;
};
type Dist = { values: number[]; quantiles: number[] | null };
type MC = {
	n: number;
	reason?: string;
	draws: number;
	lossRate: number;
	block: number;
	seed: number;
	returns: Dist;
	loss: Dist;
	drawdown: Dist;
};
type Stage = {
	stats: Stats;
	curve: number[];
	bootstrap: MC;
	psr: { psr?: number };
};
type Review = { state: string; failed: string[]; missing: string[] };
type Result = {
	train: Stats;
	validation: Stats;
	oos?: Stage;
	final?: Stage;
	bootstrap: MC;
	matrixHash: string;
	unique: number;
	matrix: {
		seq: number;
		params: object;
		family: string;
		train: number;
		validation: number;
		trades: number;
	}[];
	reviews: Record<string, Review>;
	cscv: {
		pbo?: number;
		reason?: string;
		decay: number;
		splits: { logit: number }[];
	};
	deflated: {
		reason?: string;
		psr: number;
		dsr: number;
		rho: number;
		effective: number;
		n: number;
		sr: number;
		se: number;
		skew: number;
		kurtosis: number;
		dispersion: number;
		sensitivity?: { trials: number; hurdle: number; dsr: number }[];
	};
	walk: {
		stable: number;
		reason?: string;
		curve?: number[][];
		total: number;
		benchmark: number;
		folds?: {
			train: string;
			cut: string;
			start: string;
			until: string;
			seq?: number;
			test?: Stats;
			benchmark: number;
			reason?: string;
		}[];
	};
	neighbors: {
		share: number;
		reason?: string;
		rows: {
			seq: number;
			axis: string;
			value: number;
			total: number;
			ok: boolean;
			close: boolean;
		}[];
		spike: boolean;
		ranges: object;
	};
	stress: (Stats & { label: string; reason?: string })[];
	comparisons: { market: Market; stats?: Stats; reason?: string }[];
};
type Evidence = History & {
	protocol: Rule;
	plan: Plan;
	hash: string;
	count: number;
	raw: number;
	candidate: { seq: number; draw: { family: string; params: object } };
	risks: string[];
	audit: { created: string; action: string; details: object }[];
	error?: string;
	result?: Result;
};
const root = "/api/evidence";
async function api<T>(url: string, body?: object): Promise<T> {
	const res = await fetch(url, {
		headers: { "Content-Type": "application/json", "X-QuantLab": "research" },
		method: body ? "POST" : "GET",
		body: body ? JSON.stringify(body) : undefined,
	});
	const obj = await res.json();
	if (!res.ok)
		throw Error(
			typeof obj.detail === "string"
				? obj.detail
				: (obj.detail?.[0]?.msg ?? "驗證失敗"),
		);
	return obj;
}
const fmt = (v?: number | null, pc = false) =>
	v == null ? "N/A" : pc ? `${(100 * v).toFixed(2)}%` : v.toFixed(3);
const percent = (n?: number | null) => fmt(n, true);
const fields: Record<keyof typeof presets, string> = {
	train: "訓練天數",
	test: "測試天數",
	purge: "清除天數",
	embargo: "隔離天數",
	blocks: "CSCV 偶數分段",
	draws: "模擬次數",
	block: "區塊根數",
	seed: "亂數種子",
	trades: "最低交易筆數",
	minReturn: "最低淨報酬",
	minExcess: "最低超額報酬",
	maxDD: "最高回撤",
	maxPBO: "最高 PBO",
	minDSR: "最低 DSR",
	minStable: "最低勝基準窗口比",
	minStress: "最低壓力報酬",
	minRobust: "最低穩健比",
	tolerance: "鄰近報酬容差",
};
function initial(j: Study): Rule {
	const a = Date.parse(j.plan.holdout),
		n = (Date.parse(j.plan.end) - a) / 86400000;
	return {
		...presets,
		experiment: j.id,
		hypothesis: j.plan.hypothesis,
		mode: "anchored",
		market: 0,
		cost: 0,
		seen: true,
		parent: null,
		final: new Date(a + Math.ceil((n * 2) / 3) * 86400000)
			.toISOString()
			.slice(0, 10),
	};
}
function Bars({ values, title }: { values: number[]; title: string }) {
	if (!values.length) return <small>{title} · N/A，沒有樣本</small>;
	const lo = Math.min(...values),
		hi = Math.max(...values);
	const bins = Array(18).fill(0);
	for (const v of values)
		bins[Math.min(17, Math.floor(((v - lo) / (hi - lo || 1)) * 18))]++;
	const max = Math.max(...bins);
	return (
		<div>
			<h3>
				{title} · {values.length}
			</h3>
			<svg role="img" aria-label={title} viewBox="0 0 360 124">
				{bins.map((v, i) => (
					<rect
						key={String(i) + v}
						x={i * 20 + 1}
						width="17"
						rx="2"
						y={96 - (91 * v) / max}
						height={(91 * v) / max}
						fill={lo + ((i + 0.5) * (hi - lo)) / 18 < 0 ? "#f19485" : "#52cabb"}
					>
						<title>{v} 筆</title>
					</rect>
				))}
				<text x="0" y="116">
					{fmt(lo)}
				</text>
				<text textAnchor="end" x="360" y="116">
					{fmt(hi)}
				</text>
			</svg>
		</div>
	);
}
function Curve({ rows, title }: { rows: number[][]; title: string }) {
	if (!rows.length) return null;
	let lo = 1,
		hi = 1;
	for (const row of rows)
		for (const v of row) {
			lo = Math.min(lo, v);
			hi = Math.max(hi, v);
		}
	if (hi === lo) {
		hi += 0.01;
		lo -= 0.01;
	}
	const y = (v: number) => 148 - (138 * (v - lo)) / (hi - lo || 1);
	return (
		<div>
			<h3>{title}</h3>
			<svg
				className="evCurve"
				role="img"
				aria-label={title}
				viewBox="0 0 430 165"
			>
				{[hi, (hi + lo) / 2, lo].map((v, i) => (
					<g key={String(i) + v}>
						<text x="1" y={y(v) + 4}>
							{fmt(v)}
						</text>
						<line x1="50" x2="426" y1={y(v)} y2={y(v)} stroke="#324456" />
					</g>
				))}
				{rows[0].map((_, i) => (
					<polyline
						key={String(i) + title}
						fill="none"
						stroke={i ? "#edb564" : "#57e3c5"}
						strokeWidth="1.8"
						points={rows
							.map(
								(r, k) =>
									`${50 + (375 * k) / Math.max(1, rows.length - 1)},${y(r[i])}`,
							)
							.join(" ")}
					/>
				))}
			</svg>
		</div>
	);
}
function Table({
	head,
	rows,
}: {
	head: string[];
	rows: (string | number)[][];
}) {
	return (
		<div className="rxScroll">
			<table>
				<thead>
					<tr>
						{head.map((x) => (
							<th key={x}>{x}</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row, i) => (
						<tr key={String(i) + row[0]}>
							{row.map((v, j) => (
								<td key={head[j]}>{v}</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
function Simulation({ m }: { m: MC }) {
	if (m.reason) return <p>N/A · {m.reason}</p>;
	return (
		<>
			<small>
				{m.n} 根 · 環形區塊 {m.block} · Seed {m.seed} · 虧損情境{" "}
				{percent(m.lossRate)}
			</small>
			<div className="evGrid">
				<Bars values={m.returns.values} title="淨報酬分布" />
				<Bars values={m.drawdown.values} title="回撤分布" />
				<Bars values={m.loss.values} title="虧損分布" />
			</div>
			<Table
				head={["分位", "2.5%", "5%", "中位", "95%", "97.5%"]}
				rows={[m.returns, m.drawdown, m.loss].map((d, i) => [
					["淨報酬", "最大回撤", "僅虧損"][i],
					...(d.quantiles?.map(percent) ?? ["N/A"]),
				])}
			/>
			<small>
				中央 95% 為重抽樣經驗區間。區塊保留短期相依，無法預測新市場環境。
			</small>
		</>
	);
}
function Report({ r, e }: { r: Result; e: Evidence }) {
	const w = r.walk,
		d = r.deflated,
		c = r.cscv,
		n = r.neighbors;
	const periods = [r.train, r.validation, r.oos?.stats, r.final?.stats];
	return (
		<>
			{Object.entries(r.reviews).map(([key, v]) => (
				<div className="evAlert" key={key}>
					<b>
						{
							(
								{
									study: "開發期檢查",
									oos: "樣本外",
									final: "最終審查",
								} as Record<string, string>
							)[key]
						}{" "}
						· {v.state}
					</b>
					<p>
						{[...v.failed, ...v.missing].join(" · ") || "已達本階段設定門檻"}
					</p>
				</div>
			))}
			<h2>績效與集中風險</h2>
			<Table
				head={[
					"階段",
					"淨報酬",
					"買入持有",
					"回撤",
					"Sharpe",
					"交易",
					"最大單筆占比",
					"單根占比",
				]}
				rows={periods.map((m, i) => [
					["IS", "初驗", "OOS", "最終保留"][i],
					...(m
						? [
								percent(m.total),
								percent(m.benchmark),
								percent(m.drawdown),
								fmt(m.sharpe),
								m.trades,
								percent(m.tradeShare),
								percent(m.barShare),
							]
						: ["未解鎖"]),
				])}
			/>
			<small>
				表格可左右滑動。集中度按絕對損益或絕對報酬計。各段重新以相同資金空倉起算。
			</small>
			<div className="evGrid">
				{r.oos && (
					<Curve title="樣本外淨值" rows={r.oos.curve.map((x) => [x])} />
				)}
				{r.final && (
					<Curve title="最終保留淨值" rows={r.final.curve.map((x) => [x])} />
				)}
			</div>
			<h2>Walk-Forward · {e.protocol.mode}</h2>
			{w.reason && <p>N/A · {w.reason}</p>}
			{w.folds?.length ? (
				<>
					<div className="evTimeline">
						{w.folds.map((f, i) => (
							<div
								key={f.start}
								style={{
									background: !f.test
										? "#3c4857"
										: f.test.total >= 0
											? "#1a725f"
											: "#964c49",
								}}
							>
								{i + 1}
								<br />
								{percent(f.test?.total)}
							</div>
						))}
					</div>
					<Curve
						rows={w.curve?.map((x) => x.slice(1)) ?? []}
						title="不重疊窗口淨值"
					/>
					<small>
						綠色策略 {percent(w.total)}　金色基準 {percent(w.benchmark)}
						　勝基準窗口比 {percent(w.stable)}
					</small>
					<Table
						head={[
							"訓練起",
							"訓練迄*",
							"測試起",
							"測試迄*",
							"試驗",
							"報酬",
							"基準",
							"交易",
						]}
						rows={w.folds.map((f) => [
							f.train,
							f.cut,
							f.start,
							f.until,
							f.seq ?? "空倉",
							percent(f.test?.total),
							percent(f.benchmark),
							f.test?.trades ?? 0,
						])}
					/>
					<small>
						* UTC 右界不含當日。每輪依訓練 Sharpe
						選取，同分保留原順序。此為開發期重播，與固定候選 OOS 分開。
					</small>
				</>
			) : null}
			<h2>多重試驗與過擬合</h2>
			<div className="rxStats">
				{[
					["同組提案", e.raw],
					["規格去重", e.count],
					["報酬去重", r.unique],
					["有效估計", fmt(d.effective)],
					["PBO", percent(c.pbo)],
					["PSR", percent(d.psr)],
					["DSR", percent(d.dsr)],
				].map(([k, v]) => (
					<div key={k}>
						<small>{k}</small>
						<b>{v}</b>
					</div>
				))}
			</div>
			<div className="evGrid">
				<div>
					{c.reason ? (
						<p>PBO N/A · {c.reason}</p>
					) : (
						<>
							<Bars
								values={c.splits.map((x) => x.logit)}
								title="CSCV Logit 分布"
							/>
							<small>
								平均 Sharpe 衰退 {fmt(c.decay)} · 左側為樣本外低排名
							</small>
						</>
					)}
				</div>
				<div>
					<h3>DSR 敏感性</h3>
					{d.reason ? (
						<p>N/A · {d.reason}</p>
					) : (
						<Table
							head={["獨立次數", "修正門檻", "DSR"]}
							rows={
								d.sensitivity?.map((x) => [
									x.trials,
									fmt(x.hurdle),
									percent(x.dsr),
								]) ?? []
							}
						/>
					)}
				</div>
			</div>
			<small>
				每根 Sharpe {fmt(d.sr)} · 標準誤 {fmt(d.se)} · 跨試驗標準差{" "}
				{fmt(d.dispersion)} · n {d.n ?? "N/A"} · 偏態 {fmt(d.skew)} · 峰態{" "}
				{fmt(d.kurtosis)} · 平均相關 {fmt(d.rho)}
				。有效次數以平均相關線性折減並向上取整，DSR
				並非勝率。自適應搜尋或序列相依會限制解讀。
			</small>
			<h2>Monte Carlo · 區塊重抽樣</h2>
			<Simulation m={r.bootstrap} />
			{[r.oos, r.final].map(
				(x, i) =>
					x && (
						<details key={x.stats.start}>
							<summary>
								{i ? "最終保留" : "OOS"} 模擬 · PSR {percent(x.psr.psr)}
							</summary>
							<Simulation m={x.bootstrap} />
						</details>
					),
			)}
			<h2>初驗壓力與跨市場比較</h2>
			<Table
				head={["情境", "淨報酬", "回撤", "交易", "Sharpe"]}
				rows={r.stress.map((x) => [
					x.label,
					x.reason ?? percent(x.total),
					percent(x.drawdown),
					x.trades ?? "N/A",
					fmt(x.sharpe),
				])}
			/>
			{r.comparisons.length ? (
				<Table
					head={["商品", "週期", "淨報酬", "基準", "交易"]}
					rows={r.comparisons.map((x) => [
						x.market.symbol,
						x.market.frame,
						x.reason ?? percent(x.stats?.total),
						percent(x.stats?.benchmark),
						x.stats?.trades ?? "N/A",
					])}
				/>
			) : (
				<small>其他商品或週期資料不足</small>
			)}
			<h2>鄰近參數熱圖</h2>
			{n.reason ? (
				<p>N/A · {n.reason}</p>
			) : (
				<>
					<p>
						近鄰通過 {percent(n.share)} ·{" "}
						{n.spike ? "孤立尖峰" : "未見完全孤立"} · 連續區間{" "}
						{JSON.stringify(n.ranges)}
					</p>
					{[...new Set(n.rows.map((x) => x.axis))].map((k) => (
						<div key={k}>
							<b>{k}</b>
							<div className="evTimeline">
								{n.rows
									.filter((x) => x.axis === k)
									.sort((a, b) => a.value - b.value)
									.map((x) => (
										<div
											key={x.seq}
											style={{ background: x.ok ? "#185d51" : "#7b4247" }}
										>
											{x.value}
											{x.close ? " *" : ""}
											<br />
											{percent(x.total)}
										</div>
									))}
							</div>
						</div>
					))}
					<small>* 最近鄰。綠色代表初驗淨報酬在預設容差內或更高。</small>
				</>
			)}
			<details>
				<summary>固定集合 · 全部 {e.count} 組規格</summary>
				<Table
					head={["序號", "家族", "參數", "IS", "初驗", "交易"]}
					rows={r.matrix.map((x) => [
						x.seq,
						x.family,
						JSON.stringify(x.params),
						percent(x.train),
						percent(x.validation),
						x.trades,
					])}
				/>
			</details>
		</>
	);
}
const actions: Record<string, string> = {
	study: "執行開發期分析",
	oos: "解鎖樣本外",
	final: "解鎖最終保留",
	nominate: "列為模擬交易候選",
};
export default function EvidenceCenter({ initialId }: { initialId?: number }) {
	const [studies, setStudies] = useState<Study[]>([]),
		[history, list] = useState<History[]>([]),
		[p, set] = useState<Rule>(),
		[e, show] = useState<Evidence>(),
		[busy, lock] = useState(true),
		[error, warn] = useState(""),
		[ack, agree] = useState(false);
	const j = studies.find((x) => x.id === p?.experiment);
	const next = (
		{
			frozen: "study",
			study: "oos",
			oos: "final",
			final: e?.state === "樣本外已驗證" ? "nominate" : "",
		} as Record<string, string>
	)[e?.stage ?? ""];
	async function refresh(id?: number) {
		const history = await api<History[]>(root);
		list(history);
		if (id) show(await api<Evidence>(`${root}/${id}`));
	}
	useEffect(() => {
		let active = true;
		lock(true);
		Promise.all([api<Study[]>("/api/research"), api<History[]>(root)])
			.then(async ([jobs, h]) => {
				const done = jobs.filter((x) => x.status === "done");
				// Commit the first selection with its history. A slow detail response
				// must never replace a new registration while the user is typing.
				const record = h.length
					? await api<Evidence>(`${root}/${initialId ?? h[0].id}`)
					: undefined;
				if (!active) return;
				setStudies(done);
				list(h);
				set(done.length ? initial(done[0]) : undefined);
				show(record);
			})
			.catch((x) => {
				if (active) warn(String(x));
			})
			.finally(() => {
				if (active) lock(false);
			});
		return () => {
			active = false;
		};
	}, [initialId]);
	useEffect(() => {
		if (!e?.stage.startsWith("running-")) return;
		const id = e.id;
		const timer = setTimeout(() => {
			api<Evidence>(`${root}/${id}`)
				.then((x) => show((prev) => (prev?.id === id ? x : prev)))
				.catch((x) => warn(String(x)));
		}, 1100);
		return () => clearTimeout(timer);
	}, [e]);
	async function run(action: string) {
		lock(true);
		warn("");
		agree(false);
		try {
			const url = e ? `${root}/${e.id}/${action}?token=${e.hash}` : root;
			const r = await api<{ id: number }>(url, e ? {} : p);
			await refresh(r.id);
		} catch (x) {
			warn(String(x));
		} finally {
			lock(false);
		}
	}
	return (
		<div className="rx evCenter">
			<header className="rxLine">
				<h1>
					<ShieldCheck /> 統計驗證
				</h1>
				<button
					type="button"
					disabled={busy}
					onClick={() => {
						show(undefined);
						agree(false);
						warn("");
						if (studies.length) set(initial(studies[0]));
					}}
				>
					新增驗證
				</button>
			</header>
			<div className="rxLine">
				<select
					aria-label="證據紀錄"
					disabled={busy}
					value={e?.id ?? ""}
					onChange={(x) => {
						agree(false);
						warn("");
						const id = Number(x.target.value);
						if (id) {
							lock(true);
							void refresh(id)
								.catch((x) => warn(String(x)))
								.finally(() => lock(false));
						} else show(undefined);
					}}
				>
					<option value="">未驗證 · 預先登記</option>
					{history.map((x) => (
						<option key={x.id} value={x.id}>
							#{x.id} · 研究 {x.experiment} ·{" "}
							{e?.id === x.id ? e.state : x.state}
						</option>
					))}
				</select>
			</div>
			{error && (
				<p role="alert" className="evAlert">
					{error}
				</p>
			)}
			{e ? (
				<section className="rxCard">
					<div className="rxLine">
						<h2>{e.protocol.hypothesis}</h2>
						<b className="evBadge">{e.state}</b>
					</div>
					<p>
						{e.plan.markets[e.protocol.market].symbol} ·{" "}
						{e.plan.markets[e.protocol.market].frame} ·{" "}
						{e.candidate.draw.family} #{e.candidate.seq} ·{" "}
						{JSON.stringify(e.candidate.draw.params)}
					</p>
					<small>
						IS {e.plan.start}　初驗 {e.plan.validation}　OOS {e.plan.holdout}
						　最終保留 {e.protocol.final} 至 {e.plan.end} · UTC
					</small>
					<small>
						<LockKeyhole /> 凍結 SHA-256　{e.hash}
					</small>
					{e.risks.length > 0 && (
						<div className="evAlert">
							污染與偏差風險 · {e.risks.join(" · ")}
						</div>
					)}
					{e.error && <p role="alert">{e.error}</p>}
					{e.stage.startsWith("running-") && (
						<>
							<progress />
							<p>驗證執行中，請勿關閉工作站</p>
						</>
					)}
					{["oos", "final"].includes(next) && (
						<label className="evCheck">
							<input
								type="checkbox"
								checked={ack}
								onChange={(x) => agree(x.target.checked)}
							/>
							我確認候選與門檻已凍結，該時段僅能解鎖一次，即使失敗也保留紀錄。
						</label>
					)}
					<div className="rxLine">
						{next && (
							<button
								type="button"
								className="rxPrimary"
								disabled={busy || (["oos", "final"].includes(next) && !ack)}
								onClick={() => run(next)}
							>
								{actions[next]}
							</button>
						)}
						<button
							type="button"
							disabled={busy}
							onClick={() => {
								set({ ...e.protocol, parent: e.id });
								show(undefined);
								agree(false);
								warn("");
							}}
						>
							衍生版本
						</button>
						{["json", "csv"].map((kind) => (
							<a key={kind} download href={`${root}/${e.id}/export/${kind}`}>
								<FileDown /> {kind.toUpperCase()}
							</a>
						))}
					</div>
					<details>
						<summary>凍結條件與使用紀錄</summary>
						<pre>
							{JSON.stringify(
								{ protocol: e.protocol, audit: e.audit },
								null,
								2,
							)}
						</pre>
					</details>
					{e.result && <Report r={e.result} e={e} />}
				</section>
			) : p && j ? (
				<section className="rxCard">
					<h2>預先登記 {p.parent ? `· 衍生自 #${p.parent}` : ""}</h2>
					<label>
						來源研究
						<select
							value={j.id}
							onChange={(x) => {
								const study = studies.find(
									(s) => s.id === Number(x.target.value),
								);
								if (study) set(initial(study));
							}}
						>
							{studies.map((s) => (
								<option key={s.id} value={s.id}>
									#{s.id} · {s.plan.hypothesis}
								</option>
							))}
						</select>
					</label>
					<label>
						驗證假設
						<input
							maxLength={250}
							value={p.hypothesis}
							onChange={(x) => set({ ...p, hypothesis: x.target.value })}
						/>
					</label>
					<div className="rxGrid">
						<label>
							市場與週期
							<select
								value={p.market}
								onChange={(x) => set({ ...p, market: Number(x.target.value) })}
							>
								{j.plan.markets.map((m, i) => (
									<option key={JSON.stringify(m) + String(i)} value={i}>
										{m.symbol} · {m.frame} · {m.source}
									</option>
								))}
							</select>
						</label>
						<label>
							成本情境 bp
							<select
								value={p.cost}
								onChange={(x) => set({ ...p, cost: Number(x.target.value) })}
							>
								{j.plan.costs.map((c, i) => (
									<option key={JSON.stringify(c) + String(i)} value={i}>
										{i + 1} ·{" "}
										{Object.entries(c)
											.map(([k, v]) => `${k} ${v}`)
											.join(" ")}
									</option>
								))}
							</select>
						</label>
						<label>
							最終保留起日
							<input
								type="date"
								value={p.final}
								onChange={(x) => set({ ...p, final: x.target.value })}
							/>
						</label>
						<label>
							窗口方式
							<select
								value={p.mode}
								onChange={(x) => set({ ...p, mode: x.target.value })}
							>
								<option value="anchored">Anchored 擴張</option>
								<option value="rolling">Rolling 滾動</option>
							</select>
						</label>
					</div>
					<p>
						IS {j.plan.start}　初驗 {j.plan.validation}　OOS {j.plan.holdout}
						　結束 {j.plan.end} · UTC
					</p>
					<small>
						沿用來源研究的訓練加權分數，固定同市場同成本第一名，同分取較早序號。全組參與統計。採用原保留段前段或自訂切點作
						OOS，後段只作最終驗證。TPE 不回填窗口。
					</small>
					<h3>時間窗口及重抽樣</h3>
					{[false, true].map((gate) => (
						<div key={String(gate)}>
							{gate && <h3>證據門檻 · 小數 0.05 代表 5%</h3>}
							<div className="rxGrid">
								{(Object.keys(presets) as (keyof typeof presets)[])
									.filter((_, i) => i >= 8 === gate)
									.map((k) => (
										<label key={k}>
											{fields[k]}
											<input
												type="number"
												step="any"
												value={p[k]}
												onChange={(x) =>
													set({ ...p, [k]: Number(x.target.value) })
												}
											/>
										</label>
									))}
							</div>
						</div>
					))}
					<label className="evCheck">
						<input
							type="checkbox"
							checked={p.seen}
							onChange={(x) => set({ ...p, seen: x.target.checked })}
						/>
						曾接觸保留資料，或無法排除外部使用
					</label>
					<small>
						凍結後只能建立新版本，已解鎖期間不可重複正式驗證。所有策略均可能淘汰。只作研究，不會送單。
					</small>
					<button
						type="button"
						className="rxPrimary"
						disabled={busy}
						onClick={() => run("freeze")}
					>
						凍結候選與規則
					</button>
				</section>
			) : (
				<p>請先在研究中心完成含至少兩天保留資料的研究。</p>
			)}
		</div>
	);
}
