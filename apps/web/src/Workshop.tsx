import { useEffect, useState, useRef } from "react";
import {
	Star,
	Plus,
	Play,
	Copy,
	Download,
	Upload,
	History,
	GitCompareArrows,
	Save,
	Trash2,
	SlidersHorizontal,
	BookOpen,
} from "lucide-react";
import {
	initial,
	choose,
	Results,
	type Row,
	type Report,
	type Job,
} from "./Backtest";
import { type Dataset, type Overview, market } from "./market";
import { type Registry, frames } from "./chartApi";
import { Editor, Numeric, ruleText, leaf, type Program } from "./RuleEditor";
import "./workshop.css";

type Draft = Omit<typeof initial, "signal_frame"> & {
	signal_frame: null;
	program: Program;
	reference: string | null;
	revision: number | null;
};
type Template = {
	key: string;
	program: Program;
	risk: string;
	needs: string[];
};
type Revision = {
	id: number;
	version: number;
	book: number;
	spec: Draft;
	star: number;
	info: { ruleHash: string; strategyHash: string };
};
type Library = { templates: Template[]; versions: Revision[]; stars: string[] };
type Run = { id: number; report: Report; bars: Row[] };
const palette = ["#55e8c2", "#ffb966", "#c99aff", "#66b8ff"];
const root = "/api/strategies";
async function call<T>(
	path: string,
	body?: unknown,
	method = body ? "POST" : "GET",
): Promise<T> {
	const res = await fetch(path, {
		method,
		body:
			typeof body === "string" ? body : body ? JSON.stringify(body) : undefined,
		headers: { "Content-Type": "application/json", "X-QuantLab": "research" },
	});
	const v = await res.json();
	if (!res.ok)
		throw Error(
			typeof v.detail === "string"
				? v.detail
				: (v.detail?.[0]?.loc?.slice(1).join(" · ") ?? "參數") +
						"　" +
						(v.detail?.[0]?.msg ?? "請檢查數值範圍"),
		);
	return v;
}
function download(spec: Draft) {
	const a = document.createElement("a");
	a.href = URL.createObjectURL(
		new Blob([JSON.stringify({ ...spec, revision: null })], {
			type: "application/json",
		}),
	);
	a.download = "QuantLab-strategy.json";
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const num = (x: number | null, percent = false) =>
	x == null
		? "N/A"
		: (x * (percent ? 100 : 1)).toFixed(2) + (percent ? "%" : "");
function Compare({
	runs,
	chooseRun,
}: {
	runs: Run[];
	chooseRun: (n: number) => void;
}) {
	const curve = (key: "equity" | "drawdown") => {
		let min = Infinity,
			max = -Infinity;
		for (const { bars } of runs)
			for (const b of bars) {
				min = Math.min(min, b[key]);
				max = Math.max(max, b[key]);
			}
		return (
			<div>
				<small>
					{key === "equity" ? "資產" : "回撤"}　{num(min, key === "drawdown")} —{" "}
					{num(max, key === "drawdown")}
				</small>
				<svg
					viewBox="0 0 640 108"
					preserveAspectRatio="none"
					role="img"
					aria-label={key === "equity" ? "比較資產曲線" : "比較回撤曲線"}
				>
					{runs.map(({ bars, id }, i) => (
						<polyline
							key={id}
							fill="none"
							stroke={palette[i]}
							strokeWidth="1.6"
							vectorEffect="non-scaling-stroke"
							points={bars
								.filter(
									(_, j) =>
										j % Math.ceil(bars.length / 1600) === 0 ||
										j === bars.length - 1,
								)
								.map(
									(b, j) =>
										Math.min(
											640,
											(640 * j * Math.ceil(bars.length / 1600)) /
												(bars.length - 1),
										) +
										"," +
										(103 - (98 * (b[key] - min)) / (max - min || 1)),
								)
								.join(" ")}
						/>
					))}
				</svg>
			</div>
		);
	};
	return (
		<div className="wcard compare">
			<h2>同期間比較</h2>
			<small>同一行情版本與成交成本 · 點選名稱查看買賣點 · 依加入順序</small>
			<div className="btScroll">
				<table>
					<thead>
						<tr>
							{["策略", "報酬", "Sharpe", "最大回撤", "交易成本"].map((k) => (
								<th key={k}>{k}</th>
							))}
						</tr>
					</thead>
					<tbody>
						{runs.map(({ report: r, id }, i) => (
							<tr key={id}>
								<td>
									<button
										type="button"
										style={{ color: palette[i] }}
										onClick={() => chooseRun(i)}
									>
										{r.spec.program?.name} #{id}
									</button>
								</td>
								<td>{num(r.stats.total, true)}</td>
								<td>{num(r.stats.sharpe)}</td>
								<td>{num(r.stats.drawdown, true)}</td>
								<td>
									{num(
										(r.stats.fees ?? 0) +
											(r.stats.spread ?? 0) +
											(r.stats.slippage ?? 0),
									)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			{curve("equity")}
			{curve("drawdown")}
		</div>
	);
}
const general = {
	cash: "初始資金",
	size: "倉位 %",
	stop: "停損 %",
	take: "停利 %",
};
const cost = {
	maker: "Maker bp",
	taker: "Taker bp",
	slip: "滑價 bp",
	spread: "價差 bp",
	participation: "參與率 %",
	ttl: "有效根數",
	offset: "限價距離 bp",
	minimum: "最低金額",
	lot: "數量單位",
	tick: "價格單位",
	seed: "種子",
};
export default function Workshop({
	preset,
	onSaved,
	manage,
	history,
}: {
	manage: () => void;
	preset?: {
		key: string;
		dataset: Dataset;
		start: string;
		end: string;
		cash: number;
	};
	onSaved?: (id: number, spec: Draft) => void;
	history: () => void;
}) {
	const [lib, setLib] = useState<Library>({
			templates: [],
			versions: [],
			stars: [],
		}),
		[registry, setReg] = useState<Registry>(),
		[list, setList] = useState<Dataset[]>([]);
	const [draft, setDraft] = useState<Draft>(),
		[source, focus] = useState("SMA"),
		[search, find] = useState(""),
		[category, filter] = useState("全部"),
		[advanced, mode] = useState(false),
		[notice, note] = useState(""),
		[error, fail] = useState(""),
		[busy, busyText] = useState(""),
		[queue, stage] = useState<Draft[]>([]),
		[runs, results] = useState<Run[]>([]),
		[active, pick] = useState(0),
		[job, setJob] = useState(0);
	const pane = useRef<HTMLDivElement>(null),
		reportBox = useRef<HTMLDivElement>(null);
	const [libraryOpen, toggle] = useState(false);
	useEffect(() => {
		let live = true;
		Promise.all([
			call<Library>(root),
			call<Registry>("/api/chart/registry"),
			market<Overview>("overview?equities=true"),
		])
			.then(([l, r, o]) => {
				if (!live) return;
				setLib(l);
				setReg(r);
				setList(o.datasets);
				const d =
					o.datasets.find((d) => d.frame === "1h" && d.symbol === "BTCUSDT") ??
					o.datasets.find((d) => d.frame === "1h") ??
					o.datasets[0];
				if (preset) {
					const saved = l.versions.find((v) => "v" + v.id === preset.key);
					const t =
						l.templates.find((x) => x.key === preset.key) ?? l.templates[0];
					focus(saved ? String(saved.book) : t.key);
					mode(true);
					setDraft({
						...initial,
						...choose(preset.dataset),
						strategy: "Rules",
						program: t.program,
						reference: null,
						signal_frame: null,
						...saved?.spec,
						revision: saved?.id ?? null,
						start: preset.start,
						end: preset.end,
						cash: preset.cash,
					});
					return;
				}
				setDraft({
					...initial,
					...(d ? choose(d) : {}),
					strategy: "Rules",
					signal_frame: null,
					reference: null,
					revision: null,
					program: l.templates[0].program,
				});
			})
			.catch((e) => fail(e.message));
		return () => {
			live = false;
		};
	}, [preset]);
	if (!draft || !registry)
		return (
			<div>
				<h1>策略工坊</h1>
				<p>{error || "正在載入策略庫…"}</p>
			</div>
		);
	const s = draft,
		p = s.program;
	const versions = lib.versions.filter(
		(r, i, all) => all.findIndex((x) => x.book === r.book) === i,
	);
	const template = lib.templates.find((x) => x.key === source);
	const current = lib.versions.find((r) => r.id === s.revision);
	const books = lib.versions.filter((r) => r.book === current?.book);
	const entries = [
		...versions.map((x) => ({
			id: String(x.book),
			program: x.spec.program,
			star: !!x.star,
			saved: x,
		})),
		...lib.templates.map((t) => ({
			id: t.key,
			program: t.program,
			star: lib.stars.includes(t.key),
			saved: null,
		})),
	];
	const matches = entries.filter(
		(x) =>
			(category === "全部" ||
				x.program.category === category ||
				(category === "收藏" && x.star) ||
				(category === "我的" && x.saved)) &&
			[x.program.name, x.program.category, x.id]
				.join(" ")
				.toLowerCase()
				.includes(search.toLowerCase()),
	);
	const changed =
		current && JSON.stringify(p) !== JSON.stringify(current.spec.program);
	function edit(v: Partial<Draft>) {
		setDraft({ ...s, ...v });
		note("");
		fail("");
	}
	function update(v: Partial<Program>) {
		edit({ program: { ...p, ...v } });
	}
	function load(v: Draft, k: string) {
		setDraft(v);
		focus(k);
		note("");
		fail("");
		toggle(false);
	}
	function revision(r: Revision) {
		load({ ...r.spec, revision: r.id }, String(r.book));
	}
	async function guard(fn: () => Promise<void>) {
		fail("");
		note("");
		try {
			await fn();
		} catch (e) {
			fail((e as Error).message);
		}
	}
	function valid() {
		if (
			document.querySelector(".ws input[type=number]:invalid") ||
			Object.values(p).some(Number.isNaN)
		)
			throw Error("請檢查數值");
		return { ...s, revision: changed ? null : s.revision };
	}
	async function save(copy = false) {
		const item = await call<Revision>(root, {
			spec: valid(),
			parent: copy ? null : s.revision,
		});
		const data = await call<Library>(root);
		setLib(data);
		revision(data.versions.find((r) => r.id === item.id) as Revision);
		note(`已儲存版本 v${item.version}`);
		onSaved?.(item.id, valid());
	}
	async function refresh(path: string, method = "POST") {
		await call(root + path, {}, method);
		setLib(await call<Library>(root));
	}
	async function execute(batch: Draft[]) {
		const out: Run[] = [];
		busyText("準備回測…");
		results([]);
		pick(0);
		try {
			for (const [i, item] of batch.entries()) {
				const spec = {
					...s,
					program: item.program,
					revision: item.revision,
					size: item.size,
					take: item.take,
					stop: item.stop,
				};
				const { id } = await call<{ id: number }>(
					`/api/backtests${i ? `?match=${out[0].id}` : ""}`,
					spec,
				);
				setJob(id);
				for (;;) {
					const job = (await call<Job[]>("/api/backtests")).find(
						(x) => x.id === id,
					);
					if (!job) throw Error("找不到任務");
					busyText(`${i + 1}/${batch.length} · ${job.progress}%`);
					if (job.status === "done") break;
					if (!["running", "cancelling"].includes(job.status))
						throw Error(job.error || "任務已停止");
					await new Promise((resolve) => setTimeout(resolve, 350));
				}
				const [report, bars] = await Promise.all([
					call<Report>(`/api/backtests/${id}/report.json`),
					call<Row[]>(`/api/backtests/${id}/bars.json`),
				]);
				out.push({ id, report, bars });
			}
			results(out);
			requestAnimationFrame(() =>
				reportBox.current?.scrollIntoView({ block: "start" }),
			);
		} finally {
			busyText("");
			setJob(0);
		}
	}
	const fields = (items: Partial<Record<keyof Draft, string>>) =>
		Object.entries(items).map(([k, title]) => (
			<Numeric
				key={k}
				title={title}
				value={s[k as keyof Draft] as number}
				onChange={(v) => edit({ [k]: v })}
			/>
		));
	const ctx = {
		all: [
			...registry.indicators,
			registry.action,
			...(registry.regime ? [registry.regime] : []),
		],
		frame: s.frame,
		advanced,
	};
	return (
		<div className="ws">
			<div className="wrow whead">
				<h1>策略工坊</h1>
				<small>現貨研究 · 只做多</small>
				<button type="button" onClick={history}>
					<History />
					回測紀錄
				</button>
			</div>
			<div className="workspace">
				<div className={`wcard shelf ${libraryOpen ? "expanded" : ""}`}>
					<div className="wrow">
						<button
							type="button"
							className="shelfToggle"
							aria-expanded={libraryOpen}
							onClick={() => toggle(!libraryOpen)}
						>
							<BookOpen />
							策略庫 · {entries.length}
						</button>
						<button
							type="button"
							onClick={() => {
								load(
									{
										...s,
										revision: null,
										program: {
											...p,
											name: "自訂策略",
											category: "自訂",
											entry: leaf(),
											exit: { ...leaf(), op: "lt" },
											filters: null,
											quoteBudget: false,
											maxHold: 0,
											cooldown: 0,
											perDay: 0,
										},
									},
									"",
								);
								mode(true);
							}}
						>
							<Plus />
							新增
						</button>
					</div>
					<div className="shelfList">
						<input
							aria-label="搜尋策略"
							placeholder="搜尋名稱或指標"
							value={search}
							onChange={(e) => find(e.target.value)}
						/>
						<select
							aria-label="策略分類"
							value={category}
							onChange={(e) => filter(e.target.value)}
						>
							{Array.from(
								new Set([
									"全部",
									"收藏",
									"我的",
									...entries.map((x) => x.program.category),
								]),
							).map((c) => (
								<option key={c}>{c}</option>
							))}
						</select>
						<div className="shelfItems">
							{matches.map((x) => (
								<div className="preset" key={x.id}>
									<button
										type="button"
										aria-pressed={x.id === source}
										onClick={() =>
											x.saved
												? revision(x.saved)
												: load(
														{ ...s, program: x.program, revision: null },
														x.id,
													)
										}
									>
										{x.program.name}
										<small>
											{x.program.category}{" "}
											{x.saved ? ` · v${x.saved.version}` : ""}
										</small>
									</button>
									<button
										type="button"
										aria-label={`收藏 ${x.program.name}`}
										aria-pressed={x.star}
										onClick={() =>
											guard(() => refresh(`/favorite?key=${x.id}`))
										}
									>
										<Star fill={x.star ? "currentColor" : "none"} />
									</button>
								</div>
							))}
							{!matches.length && <p>沒有符合的策略</p>}
						</div>
					</div>
				</div>
				<div className="wmain" ref={pane}>
					<div className="wcard">
						<div className="wrow">
							<div className="wrow modes">
								{["簡易範本", "進階組合"].map((x, i) => (
									<button
										type="button"
										key={x}
										aria-pressed={advanced === !!i}
										onClick={() => mode(!!i)}
									>
										{x}
									</button>
								))}
							</div>
							<button type="button" onClick={() => guard(() => save())}>
								<Save />
								{s.revision ? "儲存新版本" : "儲存策略"}
							</button>
							<button
								type="button"
								onClick={() => {
									load(
										{
											...s,
											program: { ...p, name: `${p.name.slice(0, 50)} 副本` },
											revision: null,
										},
										"",
									);
									note("副本可獨立編輯，請儲存策略");
								}}
							>
								<Copy />
								複製
							</button>
						</div>
						<div className="wf names">
							<label>
								策略名稱
								<input
									value={p.name}
									maxLength={56}
									onChange={(e) => update({ name: e.target.value })}
								/>
							</label>
							<label>
								分類
								<input
									value={p.category}
									onChange={(e) => update({ category: e.target.value })}
								/>
							</label>
							{current && (
								<label>
									歷史版本
									<select
										value={current.id}
										onChange={(e) =>
											revision(
												books.find(
													(x) => x.id === Number(e.target.value),
												) as Revision,
											)
										}
									>
										{books.map((x) => (
											<option key={x.id} value={x.id}>
												v{x.version} · {x.info.ruleHash.slice(0, 8)}
											</option>
										))}
									</select>
								</label>
							)}
						</div>
						<small>
							{template
								? `${template.needs.join(" · ")}　${template.risk}`
								: "自訂規則會按收盤時點判斷，請核對參數與交易限制。"}
						</small>
						<div className="wrow files">
							<button
								type="button"
								onClick={() =>
									guard(async () => {
										const r = await call<{ spec: Draft }>(
											`${root}/validate`,
											valid(),
										);
										download(r.spec);
									})
								}
							>
								<Download />
								匯出 JSON
							</button>
							<label className="up">
								<Upload />
								匯入 JSON
								<input
									type="file"
									accept=".json,application/json"
									onChange={(e) => {
										const f = e.target.files?.[0];
										e.target.value = "";
										if (f)
											guard(async () => {
												if (f.size > 65536) throw Error("上限 64 KiB");
												const r = await call<{ spec: Draft }>(
													`${root}/validate`,
													await f.text(),
												);
												load({ ...r.spec, revision: null }, "");
												note("已驗證匯入內容，請儲存策略");
											});
									}}
								/>
							</label>
							{current && (
								<button
									type="button"
									onClick={() =>
										guard(async () => {
											if (!confirm("從策略庫刪除此策略？歷史回測會保留。"))
												return;
											await refresh(`/${current.book}`, "DELETE");
											load({ ...s, revision: null }, "");
											note("已從策略庫移除");
										})
									}
								>
									<Trash2 />
									刪除
								</button>
							)}
						</div>
					</div>
					<div className="wcard">
						<div className="wrow">
							<h2>
								<SlidersHorizontal />
								行情與執行
							</h2>
							<button type="button" onClick={manage}>
								市場資料
							</button>
						</div>
						{list.length ? (
							<div className="wf">
								<label>
									商品與來源
									<select
										value={`${s.symbol}/${s.source}`}
										onChange={(e) => {
											const d =
												list.find(
													(x) =>
														`${x.symbol}/${x.source}` === e.target.value &&
														x.frame === s.frame,
												) ??
												list.find(
													(x) => `${x.symbol}/${x.source}` === e.target.value,
												);
											if (d)
												edit({
													...choose(d),
													signal_frame: null,
													reference: null,
												});
										}}
									>
										{[
											...new Set(list.map((d) => `${d.symbol}/${d.source}`)),
										].map((k) => (
											<option key={k}>{k}</option>
										))}
									</select>
								</label>
								<label>
									K 線週期
									<select
										value={s.frame}
										onChange={(e) => edit({ frame: e.target.value })}
									>
										{(s.source.startsWith("eq-") ? ["1d"] : frames).map((k) => (
											<option key={k}>{k}</option>
										))}
									</select>
								</label>
								<label>
									開始 UTC
									<input
										type="date"
										value={s.start}
										onChange={(e) => edit({ start: e.target.value })}
									/>
								</label>
								<label>
									結束 UTC
									<input
										type="date"
										value={s.end}
										onChange={(e) => edit({ end: e.target.value })}
									/>
								</label>
							</div>
						) : (
							<p>請先從市場資料下載行情，再執行回測。</p>
						)}
						{advanced && (
							<label>
								相關與 Beta 的對照商品
								<select
									value={s.reference ?? ""}
									onChange={(e) => edit({ reference: e.target.value || null })}
								>
									<option value="">未選取</option>
									{[
										...new Set(
											list
												.filter(
													(x) => x.source === s.source && x.symbol !== s.symbol,
												)
												.map((x) => x.symbol),
										),
									].map((k) => (
										<option key={k}>{k}</option>
									))}
								</select>
							</label>
						)}
					</div>
					{(["entry", "exit", "filters"] as const).map((k, i) => {
						const rule = p[k];
						return (
							<div key={k} className={`wcard condition ${k}`}>
								{rule ? (
									<details>
										<summary>
											<b>{["01　進場", "02　出場", "03　趨勢與量能過濾"][i]}</b>
											{ruleText(rule)}
										</summary>
										<Editor
											value={rule}
											ctx={ctx}
											put={(next) => update({ [k]: next })}
										/>
										{k === "filters" && (
											<button
												type="button"
												onClick={() => update({ filters: null })}
											>
												移除過濾
											</button>
										)}
									</details>
								) : (
									<button
										type="button"
										onClick={() => {
											mode(true);
											update({ filters: leaf() });
										}}
									>
										<Plus />
										新增趨勢或量能過濾
									</button>
								)}
							</div>
						);
					})}
					<div className="wcard">
						<details>
							<summary>
								倉位與風險　·　{s.size}%　停損 {s.stop}%　停利 {s.take}%
							</summary>
							<div className="wf">
								{fields(general)}
								{(["maxHold", "cooldown", "perDay"] as const).map((key, i) => (
									<Numeric
										key={key}
										title={["持倉上限（根）", "冷卻（根）", "每日進場上限"][i]}
										value={p[key]}
										onChange={(n) => update({ [key]: n })}
									/>
								))}
							</div>
							<small>
								限制為 0 時關閉。限次按 UTC 日計，持倉和冷卻依實際成交。
							</small>
							<label>
								<input
									type="checkbox"
									checked={p.quoteBudget}
									onChange={(e) => update({ quoteBudget: e.target.checked })}
								/>
								市價按開盤可用預算換算
							</label>
						</details>
						<details>
							<summary>
								成交模型與成本　·　{s.order === "market" ? "市價" : "限價"}
								　Taker {s.taker} bp
							</summary>
							<div className="wf">
								<label>
									訂單
									<select
										value={s.order}
										onChange={(e) => edit({ order: e.target.value })}
									>
										<option value="market">市價</option>
										<option value="limit">限價</option>
									</select>
								</label>
								<label>
									同根歧義
									<select
										value={s.policy}
										onChange={(e) => edit({ policy: e.target.value })}
									>
										<option value="stop">停損優先</option>
										<option value="worst">最低價</option>
									</select>
								</label>
								{fields(cost)}
							</div>
						</details>
						<small>
							收盤確認，最早下一根執行。出場優先。研究範本不保證獲利。
						</small>
					</div>
					<div className="wcard">
						<div className="wrow">
							<button
								type="button"
								disabled={queue.length >= 4}
								onClick={() =>
									guard(async () => {
										const { spec } = await call<{ spec: Draft }>(
											`${root}/validate`,
											valid(),
										);
										stage([...queue, spec]);
									})
								}
							>
								<GitCompareArrows />
								加入比較 {queue.length}/4
							</button>
							{queue.map((x, i) => (
								<button
									type="button"
									key={x.program.name + String(i)}
									onClick={() => stage(queue.filter((_, j) => j !== i))}
								>
									{x.program.name} ×
								</button>
							))}
							{queue.length > 1 && (
								<button
									type="button"
									disabled={!!busy}
									onClick={() => guard(() => execute(queue))}
								>
									執行比較
								</button>
							)}
						</div>
						<small>
							比較共用目前商品、時段、初始資金、對照商品與成交模型，各自保留加入時的規則、倉位及風控。
						</small>
					</div>
					<div className="wrow wbar">
						<select
							aria-label="執行引擎"
							value={s.engine}
							onChange={(e) => edit({ engine: e.target.value })}
						>
							<option value="event">事件式 · 正式</option>
							<option value="vector">向量化 · 初篩</option>
						</select>
						{busy && job > 0 && (
							<button
								type="button"
								onClick={() =>
									guard(() => call(`/api/backtests/${job}/cancel`, {}))
								}
							>
								取消運算
							</button>
						)}
						<button
							type="button"
							className="launch"
							disabled={!!busy || !list.length}
							onClick={() => guard(() => execute([valid()]))}
						>
							<Play />
							{busy || "一鍵回測"}
						</button>
					</div>
					<div ref={reportBox} className="bt wreports">
						{runs.length > 1 && <Compare runs={runs} chooseRun={pick} />}
						{runs[active] && (
							<Results key={runs[active].id} {...runs[active]} />
						)}
					</div>
				</div>
			</div>
			{(notice || error) && (
				<button
					type="button"
					className={`wtoast ${error ? "error" : ""}`}
					onClick={() => {
						note("");
						fail("");
					}}
				>
					{error || notice}　×
				</button>
			)}
		</div>
	);
}
