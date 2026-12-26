import { Fusion } from "./Fusion";
import { Evidence } from "./LabEvidence";
import { ArrowRight, FlaskConical, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
	date,
	type Filter,
	indicatorLabels,
	defaults,
	singleRank,
	names,
	type Plan,
	type Result,
} from "./cross";
import "./lab.css";
type Output = {
	report: Result;
	list: {
		kind: Plan["kind"];
		net?: number;
		dd: number;
		trades: number;
		error?: string;
	}[];
	coverage: [string, number][];
	source: string;
};
const fmt = (v: number | null) =>
	v === null || !Number.isFinite(v)
		? "N/A"
		: v.toLocaleString("en-US", {
				minimumFractionDigits: 2,
				maximumFractionDigits: 2,
			});
const pct = (v: number) => fmt(v * 100) + "%";
function download(data: Output) {
	const a = document.createElement("a");
	a.href = URL.createObjectURL(
		new Blob([JSON.stringify(data)], { type: "application/json" }),
	);
	a.download =
		"QuantLab-" + data.report.p.kind + "-" + data.report.p.start + ".json";
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function Report({ data }: { data: Output }) {
	const { report: r, coverage, list, source } = data;
	const [picked, pick] = useState<number>();
	const [d, choose] = useState(0),
		[page, turn] = useState(0);
	const v = r.curve.map((x) => x.value),
		low = Math.min(...v),
		high = Math.max(...v);
	const points = v
		.map((y, i) =>
			[
				(i * 600) / (v.length - 1),
				144 - ((y - low) / (high - low || 1)) * 138,
			].join(","),
		)
		.join(" ");
	const dec = r.decisions[d];
	const months = Object.entries(r.months),
		max = Math.max(...months.map((x) => Math.abs(x[1])), 0.0001);
	return (
		<section className="scanCard labReport">
			<small>
				{names[r.p.kind]} · {r.p.start} — {r.p.end}
			</small>
			<h2>
				淨收益 <b data-up={r.net >= 0}>{fmt(r.net)} USDT</b>
			</h2>
			<div className="labLine">
				<b>{pct(r.net / r.p.capital)}</b>
				<span>期末 {fmt(r.cash)}</span>
			</div>
			{(r.p.tree || r.checksLog.length > 0) && (
				<Evidence r={r} picked={picked} pick={pick} />
			)}
			<svg aria-label="資金曲線" viewBox="0 0 600 155" width="100%">
				<defs>
					<linearGradient id="labfill" x2="0" y2="1">
						<stop stopColor="#62e6c5" stopOpacity=".25" />
						<stop offset="1" stopColor="#62e6c5" stopOpacity="0" />
					</linearGradient>
				</defs>
				{[6, 75, 144].map((y) => (
					<path key={y} d={`M0 ${y} H600`} stroke="#284052" />
				))}
				<polygon points={"0,155 " + points + " 600,155"} fill="url(#labfill)" />
				<polyline
					points={points}
					stroke="#62e6c5"
					strokeWidth="3"
					fill="none"
				/>
			</svg>
			<small>
				每日權益 · {fmt(low)} — {fmt(high)} USDT
			</small>
			<div className="labMetrics">
				{Object.entries({
					初始資金: fmt(r.p.capital),
					最大回撤: pct(r.dd),
					毛損益: fmt(r.gross),
					手續費: fmt(r.fees),
					資金費淨額: fmt(r.funding),
					滑價與取整: fmt(r.slippage),
					平倉次數: r.trades,
					勝率: pct(r.win),
					Sharpe: fmt(r.sharpe),
					強平: r.liquidations,
					...(singleRank(r.p.kind) && r.p.protect
						? {
								停損次數: r.log.filter((x) => x.event === "停損").length,
								停利次數: r.log.filter((x) => x.event === "停利").length,
								同輪再進場: r.reentries,
							}
						: {}),
					...(singleRank(r.p.kind) &&
					(r.p.entry !== "all" || r.p.filters.length > 0)
						? { 入場未達: r.missed, 指標資料不足: r.insufficient }
						: {}),
					正收益月份: pct(
						months.filter((x) => x[1] > 0).length / months.length,
					),
					分段後報酬: r.oos === null ? "未切分" : pct(r.oos),
				}).map(([k, x]) => (
					<div key={k}>
						<small>{k}</small>
						{x}
					</div>
				))}
			</div>
			<small>
				{source} · {coverage.filter((x) => x[1]).length} / {coverage.length}{" "}
				檔有資料 · 有限樣本，歷史結果不保證未來收益。
				<br />1 倍逐倉簡化模型 · 規格為假設值 · 未核實完整歷史可交易資格。
			</small>
			{r.warnings.length > 0 && (
				<details>
					<summary>注意 · {r.warnings.length} 項缺額或拒單</summary>
					{r.warnings.map((w) => (
						<p key={w}>{w}</p>
					))}
				</details>
			)}
			<details open>
				<summary>月度報酬</summary>
				{months.map(([m, y]) => (
					<div className="labLine" key={m}>
						{m}
						<i
							style={{
								width: (Math.abs(y) / max) * 40 + "%",
								background: y < 0 ? "#fc9388" : "#62e6c5",
							}}
						/>
						{pct(y)}
					</div>
				))}
			</details>
			{list.length > 0 && (
				<details open>
					<summary>同期間比較 · 依淨損益</summary>
					<small>
						分倉與
						入場條件、停損設定只套用單邊漲跌榜，其他範本採整組投入比例。現貨定投逐次投入，對沖分攤兩腿，實際曝險有別。
					</small>
					{[...list]
						.sort((x, y) => (y.net ?? -Infinity) - (x.net ?? -Infinity))
						.map((x) => (
							<div className="labLine" key={x.kind}>
								{names[x.kind]}
								{x.error ? (
									<small>{x.error}</small>
								) : (
									<b data-up={Number(x.net) >= 0}>{fmt(x.net ?? null)}</b>
								)}
							</div>
						))}
				</details>
			)}
			<details>
				<summary>排名證據 · {r.decisions.length} 輪</summary>
				<select
					aria-label="排名日期"
					value={d}
					onChange={(e) => choose(+e.target.value)}
				>
					{r.decisions.map((x, i) => (
						<option key={x.time} value={i}>
							{x.time}
						</option>
					))}
				</select>
				<small>
					預定成交 {dec.execution} 台灣 ·{" "}
					{r.p.kind === "carry"
						? "已知費率"
						: r.p.kind === "random"
							? "亂數分數"
							: ["hold", "dca"].includes(r.p.kind)
								? "代號順序"
								: "區間漲跌"}
				</small>
				{dec.ranking.map((x, i) => (
					<div className="labLine" key={x.s}>
						{i + 1} · {x.s}
						<b>
							{x.side > 0
								? r.p.kind === "carry"
									? "對沖"
									: "多"
								: x.side < 0
									? r.p.kind === "carry"
										? "對沖"
										: "空"
									: ""}
						</b>
						{pct(x.score)}
					</div>
				))}
			</details>
			<details>
				<summary>個別商品淨貢獻</summary>
				{r.contribution.map(([s, n]) => (
					<div className="labLine" key={s}>
						{s}
						<b data-up={n >= 0}>{fmt(n)}</b>
					</div>
				))}
			</details>
			<details>
				<summary>交易帳本 · {r.log.length} 筆</summary>
				<div className="labLine">
					<button type="button" disabled={!page} onClick={() => turn(page - 1)}>
						上頁
					</button>
					{page + 1} / {Math.ceil(r.log.length / 40)}
					<button
						type="button"
						disabled={(page + 1) * 40 >= r.log.length}
						onClick={() => turn(page + 1)}
					>
						下頁
					</button>
				</div>
				{r.log.slice(page * 40, page * 40 + 40).map((x) => (
					<div
						className="labTrade"
						key={x.time + x.event + x.s + x.q + x.pnl + x.price}
					>
						<small>
							{x.time} · {x.event}
							{x.signal && (
								<small>
									訊號 {x.signal} {x.rsi != null && ` · RSI ${fmt(x.rsi)}`} ·
									保證金 {fmt(x.margin)}
								</small>
							)}
						</small>
						{x.signal && r.proof[x.s] && (
							<button
								type="button"
								onClick={() => {
									pick(
										r.checksLog.findIndex(
											(a) => a.s === x.s && date(a.h) === x.signal,
										),
									);
									document.querySelector(".fxEvidence")?.scrollIntoView();
								}}
							>
								入場證據
							</button>
						)}
						{x.values?.map((v, i) => (
							<small key={r.p.filters[i].id}>
								{indicatorLabels[r.p.filters[i].key]} · {fmt(v)}
							</small>
						))}
						{x.stop != null && (
							<small>
								停損價 {Number(x.stop.toPrecision(8))} ／ 停利價{" "}
								{Number(x.take?.toPrecision(8))}
							</small>
						)}
						{x.s} · {x.q}{" "}
						<small>
							永續 {x.price} ／ 現貨 {x.spot} · 費 {fmt(x.fee)} · 損益{" "}
							{fmt(x.pnl)}
						</small>
					</div>
				))}
			</details>
			<button type="button" onClick={() => download(data)}>
				下載完整報告 JSON
			</button>
		</section>
	);
}
export default function Lab({ web }: { web: boolean }) {
	const [open, show] = useState(location.hash === "#lab");
	const [p, set] = useState<Plan>(() => {
		try {
			return {
				...defaults,
				...JSON.parse(localStorage.getItem("lab1") ?? "{}"),
			};
		} catch {
			return defaults;
		}
	});
	const [compare, all] = useState(false),
		[file, attach] = useState<File>(),
		[status, msg] = useState(""),
		[out, save] = useState<Output>(),
		[busy, run] = useState(false);
	const worker = useRef<Worker | null>(null),
		target = useRef<HTMLDivElement>(null);
	const backend = useRef<Worker | null>(null),
		request = useRef<AbortController | null>(null);
	function cleanup() {
		worker.current?.terminate();
		backend.current?.terminate();
		backend.current = null;
		request.current?.abort();
	}
	useEffect(
		() => () => {
			worker.current?.terminate();
			backend.current?.terminate();
			request.current?.abort();
		},
		[],
	);
	function stop() {
		cleanup();
		run(false);
		msg("已取消，已快取行情可重用");
	}
	function modify(id: number, patch: Partial<Filter>) {
		set({
			...p,
			filters: p.filters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
		});
	}
	function add() {
		const id = Math.max(0, ...p.filters.map((c) => c.id)) + 1;
		set({
			...p,
			filters: [
				...p.filters,
				{ id, key: "sma", period: 20, above: true, level: 0 },
			],
		});
	}
	function preset(filter: boolean) {
		set({
			...p,
			kind: "fade",
			n: 10,
			look: 24,
			hold: 24,
			step: 24,
			clock: 8,
			perSlot: true,
			slotPct: 5,
			tree: null,
			preRank: false,
			entry: filter ? "above" : "all",
			filters: [],
			logic: "AND",
			stopUnit: "pct",
			takeUnit: "R",
			period: 14,
			threshold: 70,
			protect: true,
			stop: 2,
			reward: 2,
			retry: true,
			retain: false,
			weight: "equal",
		});
		save(undefined);
		msg("");
	}
	function start() {
		save(undefined);
		run(true);
		msg("準備行情…");
		try {
			localStorage.setItem("lab1", JSON.stringify(p));
		} catch {}
		if (!file && !web) {
			msg("私有工作站保持同源隔離，請匯入行情包或使用 GitHub Pages。");
			run(false);
			return;
		}
		const w = new Worker(new URL("./lab.worker.ts", import.meta.url), {
			type: "module",
		});
		worker.current = w;
		w.onerror = () => {
			msg("運算中斷，請縮小範圍或改用離線工具");
			run(false);
			cleanup();
		};
		w.onmessage = ({ data }) => {
			if (data.features) {
				const send = (featuresReply: unknown) =>
					w.postMessage({ featuresReply });
				if (web) {
					if (!backend.current) {
						const py = new Worker("./compute.js?lab=2");
						backend.current = py;
						py.onmessage = ({ data }) => send(data);
						py.onerror = () => send({ error: "無法啟動公開計算引擎" });
					}
					backend.current.postMessage({ ...data.features, lab: true });
				} else {
					request.current = new AbortController();
					fetch("/api/scanner/lab", {
						method: "POST",
						signal: request.current.signal,
						headers: {
							"X-QuantLab": "research",
							"Content-Type": "application/json",
						},
						body: JSON.stringify(data.features),
					})
						.then(async (res) => {
							const result = await res.json();
							send(
								res.ok
									? { result }
									: { error: result.detail || res.statusText },
							);
						})
						.catch((e) => send({ error: String(e) }));
				}
				return;
			}
			if (data.status) {
				msg(data.status);
				return;
			}
			run(false);
			cleanup();
			msg(data.error ?? "完成 · 研究模擬");
			if (data.report) {
				save(data);
				setTimeout(
					() => target.current?.scrollIntoView({ block: "start" }),
					50,
				);
			}
		};
		w.postMessage({ p, file, compare: !p.tree && compare });
	}
	function field(key: keyof Plan, label: string, type = "number") {
		return (
			<label>
				{label}
				<input
					type={type}
					value={String(p[key])}
					onChange={(e) =>
						set({
							...p,
							[key]: type === "number" ? +e.target.value : e.target.value,
						})
					}
				/>
			</label>
		);
	}
	return (
		<>
			<button
				type="button"
				className="scanEntry labEntry"
				aria-label="特殊策略實驗室"
				onClick={() => show(true)}
			>
				<FlaskConical />
				<span>
					<b>特殊策略實驗室</b>
					<small>固定時間排名 · 多空組合回測</small>
				</span>
				<ArrowRight />
			</button>
			{open &&
				createPortal(
					<div
						role="dialog"
						aria-modal="true"
						aria-label="特殊策略實驗室"
						className="scanRoot labRoot"
					>
						<div className="scanWrap">
							<div className="scanHead">
								<FlaskConical />
								<b>特殊策略實驗室</b>
								<small>RESEARCH</small>
								<button
									type="button"
									aria-label="關閉實驗室"
									onClick={() => {
										if (busy) stop();
										show(false);
									}}
								>
									<X />
								</button>
							</div>
							<div className="scanIntro">
								<small>01　排名　／　02　模擬　／　03　核對</small>
								<h1>固定時間，重新選擇部位</h1>
							</div>
							<div className="scanSplit">
								<div>
									<fieldset className="scanCard" disabled={busy}>
										{!web && (
											<p>
												私人工作站請匯入行情包，或
												<a
													href="https://lucypigr.github.io/k-line-boss-6.3/#lab"
													rel="noreferrer"
													target="_blank"
												>
													在公開版直接下載
												</a>
												。
											</p>
										)}
										<label>
											實驗策略
											<select
												value={p.kind}
												onChange={(e) =>
													set({
														...p,
														tree: singleRank(e.target.value as Plan["kind"])
															? p.tree
															: null,
														kind: e.target.value as Plan["kind"],
													})
												}
											>
												{Object.entries(names).map(([k, n]) => (
													<option key={k} value={k}>
														{n}
													</option>
												))}
											</select>
										</label>
										<div className="scanGrid">
											{field("start", "開始日", "date")}
											{field("end", "結束日・平倉", "date")}
											{field("n", "每側商品數")}
											{singleRank(p.kind) && p.perSlot
												? field("slotPct", "每倉比例 %")
												: field("percent", "投入比例 %")}
										</div>
										{singleRank(p.kind) && (
											<>
												<div className="labQuick">
													<small>快速套用 · 做空漲幅榜</small>
													<div className="scanGrid">
														<button type="button" onClick={() => preset(false)}>
															前 10 全開
														</button>
														<button type="button" onClick={() => preset(true)}>
															只空 RSI 超買
														</button>
													</div>
												</div>
												<Fusion p={p} set={set} />
												<details open>
													<summary>分倉、AND／OR 入場、停損停利</summary>
													<label>
														<input
															type="checkbox"
															checked={p.perSlot}
															onChange={(e) =>
																set({ ...p, perSlot: e.target.checked })
															}
														/>{" "}
														每倉固定比例
													</label>
													{p.perSlot && (
														<small>
															每倉約 {fmt((p.capital * p.slotPct) / 100)} USDT ×
															最多 {p.n} 倉，合計上限 {fmt(p.slotPct * p.n)}
															%。未入場資金保留。
														</small>
													)}
													{!p.tree && (
														<>
															<label>
																主要 RSI 條件
																<select
																	value={p.entry}
																	onChange={(e) =>
																		set({ ...p, entry: e.target.value })
																	}
																>
																	<option value="all">不限制 RSI</option>
																	<option value="above">RSI 超買 ≥ 門檻</option>
																	<option value="below">RSI 超賣 ≤ 門檻</option>
																</select>
															</label>
															{p.entry !== "all" && (
																<>
																	<div className="scanGrid">
																		{field("period", "RSI 期數 · 1h")}
																		{field("threshold", "RSI 門檻")}
																	</div>
																	<small>
																		先取榜單，再逐小時檢查已收盤
																		指標。只開符合者，不以榜外商品遞補。
																	</small>
																</>
															)}
															<div className="labRules">
																<label>
																	入場條件組合
																	<select
																		value={p.logic}
																		onChange={(e) =>
																			set({ ...p, logic: e.target.value })
																		}
																	>
																		<option value="AND">AND · 全部符合</option>
																		<option value="OR">OR · 任一符合</option>
																	</select>
																</label>
																<small>
																	主 RSI
																	與下列條件一起判斷。未設條件時，榜內全部入場。
																</small>
																{p.filters.map((c, i) => (
																	<div className="labCriterion" key={c.id}>
																		<div className="labLine">
																			<b>
																				{i > 0 || p.entry !== "all"
																					? p.logic
																					: "條件"}{" "}
																				· {i + 1}
																			</b>
																			<button
																				type="button"
																				onClick={() =>
																					set({
																						...p,
																						filters: p.filters.filter(
																							(x) => x.id !== c.id,
																						),
																					})
																				}
																			>
																				移除條件
																			</button>
																		</div>
																		<label>
																			指標 {i + 1}
																			<select
																				aria-label={`指標 ${i + 1}`}
																				value={c.key}
																				onChange={(e) => {
																					const key = e.target
																						.value as Filter["key"];
																					modify(c.id, {
																						key,
																						period: key === "rsi" ? 14 : 20,
																						level:
																							key === "rsi"
																								? 70
																								: key === "volume"
																									? 1.5
																									: key === "band"
																										? 100
																										: 0,
																					});
																				}}
																			>
																				{Object.entries(indicatorLabels).map(
																					([value, title]) => (
																						<option key={value} value={value}>
																							{title}
																						</option>
																					),
																				)}
																			</select>
																		</label>
																		{c.key !== "macd" && (
																			<label>
																				回看期數 · 1h
																				<input
																					type="number"
																					min="2"
																					max="500"
																					value={c.period}
																					onChange={(e) =>
																						modify(c.id, {
																							period: +e.target.value,
																						})
																					}
																				/>
																			</label>
																		)}
																		<div className="scanGrid">
																			<label>
																				比較
																				<select
																					value={c.above ? "ge" : "le"}
																					onChange={(e) =>
																						modify(c.id, {
																							above: e.target.value === "ge",
																						})
																					}
																				>
																					<option value="ge">≥ 以上</option>
																					<option value="le">≤ 以下</option>
																				</select>
																			</label>
																			<label>
																				條件門檻
																				<input
																					type="number"
																					step="any"
																					value={c.level}
																					onChange={(e) =>
																						modify(c.id, {
																							level: +e.target.value,
																						})
																					}
																				/>
																			</label>
																		</div>
																		<small>
																			{
																				{
																					sma: "0 以上代表收盤在均線上或相等",
																					ema: "0 以上代表收盤在均線上或相等",
																					roc: "以百分比比較區間漲跌",
																					rsi: "0 至 100，常見超買門檻 70",
																					volume:
																						"1.5 代表最近一根成交額為過去均值的 1.5 倍",
																					macd: "快慢線差減訊號線，正負以 0 區分",
																					band: "0 為下軌，100 為上軌，使用兩倍標準差",
																				}[c.key]
																			}
																		</small>
																	</div>
																))}
																<button
																	type="button"
																	className="labAdd"
																	disabled={p.filters.length >= 8}
																	onClick={add}
																>
																	＋ 新增指標條件
																</button>
															</div>
														</>
													)}
													<label>
														<input
															type="checkbox"
															checked={p.protect}
															onChange={(e) =>
																set({ ...p, protect: e.target.checked })
															}
														/>{" "}
														各倉獨立停損停利
													</label>
													{p.protect && (
														<>
															<div className="scanGrid">
																<label>
																	停損單位
																	<select
																		value={p.stopUnit}
																		onChange={(e) =>
																			set({ ...p, stopUnit: e.target.value })
																		}
																	>
																		<option value="pct">百分比 %</option>
																		<option value="u">固定 USDT</option>
																	</select>
																</label>
																{p.stopUnit === "u"
																	? field("stopU", "每倉停損 U")
																	: field("stop", "停損幅度 %")}
																<label>
																	停利單位
																	<select
																		value={p.takeUnit}
																		onChange={(e) =>
																			set({ ...p, takeUnit: e.target.value })
																		}
																	>
																		<option value="R">風險倍數 R</option>
																		<option value="pct">百分比 %</option>
																		<option value="u">固定 USDT</option>
																	</select>
																</label>
																{p.takeUnit === "u"
																	? field("takeU", "每倉停利 U")
																	: p.takeUnit === "pct"
																		? field("takePct", "停利幅度 %")
																		: field("reward", "停利倍數 R")}
															</div>
															<small>
																每倉停損{" "}
																{p.stopUnit === "u"
																	? fmt(p.stopU) + " U"
																	: fmt(p.stop) + "%"}{" "}
																／ 停利{" "}
																{p.takeUnit === "u"
																	? fmt(p.takeU) + " U"
																	: p.takeUnit === "pct"
																		? fmt(p.takePct) + "%"
																		: p.stopUnit === "u"
																			? fmt(p.stopU * p.reward) + " U"
																			: fmt(p.stop * p.reward) + "%"}
																。固定 U
																按成交數量換算毛損益，百分比按入場價計。跳空、費用與滑價會影響實際金額。
															</small>
															<label>
																<input
																	type="checkbox"
																	checked={p.retry}
																	onChange={(e) =>
																		set({ ...p, retry: e.target.checked })
																	}
																/>{" "}
																停損後重新檢查，符合再入場
															</label>
														</>
													)}
												</details>
											</>
										)}
										<small>
											台灣 {p.clock}:00 讀取前 {p.look}{" "}
											小時已收盤行情，下一小時開盤模擬成交。本金{" "}
											{fmt(p.capital)} USDT。
										</small>
										<details>
											<summary>商品範圍與離線匯入</summary>
											{file && (
												<button
													type="button"
													onClick={(e) => {
														attach(undefined);
														const node =
															e.currentTarget.parentElement?.querySelector(
																"input",
															);
														if (node) node.value = "";
													}}
												>
													移除行情包
												</button>
											)}
											<label>
												USDT 代號 · 空格或逗號分隔
												<textarea
													value={p.symbols}
													onChange={(e) =>
														set({ ...p, symbols: e.target.value })
													}
												/>
											</label>
											<label>
												使用本機行情包內全部商品 {file?.name}
												<input
													type="file"
													accept=".json"
													onChange={(e) => attach(e.target.files?.[0])}
												/>
											</label>
											<a href="https://github.com/Lucypigr/k-line-boss-6.3/blob/scan/market/docs/LAB.md">
												離線下載與大型研究說明
											</a>
										</details>
										<details>
											<summary>專業參數與再平衡</summary>
											<div className="scanGrid">
												{field("capital", "本金 USDT")}
												{field("clock", "台灣時 0–23")}
												{field("look", "排名時數")}
												{field("step", "再平衡間隔 h")}
												{field("hold", "最長持有 h")}
												{field("minVolume", "區間成交額下限")}
											</div>
											<label>
												再平衡
												<select
													value={+p.retain}
													onChange={(e) =>
														set({ ...p, retain: !!+e.target.value })
													}
												>
													<option value="0">全部平倉重開</option>
													<option value="1">續持同方向，只換異動商品</option>
												</select>
											</label>
											<label>
												分配
												<select
													disabled={singleRank(p.kind) && p.perSlot}
													value={
														singleRank(p.kind) && p.perSlot ? "equal" : p.weight
													}
													onChange={(e) =>
														set({ ...p, weight: e.target.value })
													}
												>
													<option value="equal">等權</option>
													<option value="rank">排名倒數加權</option>
													<option value="volume">成交額加權</option>
												</select>
											</label>
											<small>
												週／月依固定週或次月首日換倉。續持可展期。現貨基準按代號順序選取，定投分期，持有至結束。
											</small>
											<div className="scanGrid">
												{field("fee", "永續費率 bp")}
												{field("spotFee", "現貨費率 bp")}
												{field("slip", "單邊滑價 bp")}
												{field("maintenance", "維持保證金 %")}
												{field("tick", "價格跳動")}
												{field("lot", "數量步長")}
												{field("min", "最小金額")}
												{field("seed", "隨機種子")}
											</div>
											<label>
												隨機方向
												<select
													value={+p.short}
													onChange={(e) =>
														set({ ...p, short: !!+e.target.value })
													}
												>
													<option value="1">空</option>
													<option value="0">多</option>
												</select>
											</label>
											{field("split", "樣本外觀察起點（不代表未使用）", "date")}
										</details>
										<label>
											<input
												type="checkbox"
												disabled={!!p.tree}
												checked={!p.tree && compare}
												onChange={(e) => all(e.target.checked)}
											/>{" "}
											同時比較 14 個範本
										</label>
									</fieldset>
									<div className="scanActions">
										<button
											type="button"
											disabled={busy}
											onClick={() => {
												set(defaults);
												all(false);
											}}
										>
											還原參數
										</button>
										<button
											type="button"
											className="scanRun"
											onClick={busy ? stop : start}
										>
											{busy ? "取消運算" : "開始回測"}
										</button>
									</div>
									<p role="status">{status}</p>
								</div>
								<div ref={target} style={{ scrollMarginTop: 74 }}>
									{out ? (
										<Report data={out} />
									) : (
										<section className="scanCard">
											<small>BINANCE　／　USDT</small>
											<h2>模擬前先確認</h2>
											<p>
												{file ? file.name : "指定商品清單"} ·
												有限樣本，可能有存活者偏誤。逐小時篩選有資料的商品，不保證完整歷史放空資格。
											</p>
											<p>
												永續採 1
												倍逐倉簡化模型，依標記價格及歷史資金費計算。交易規格為研究假設，缺持倉行情停止估值。只做歷史研究，沒有下單功能。
											</p>
											<p>資料來自公開端點，若連線受限，可改用本機行情包。</p>
										</section>
									)}
								</div>
							</div>
						</div>
					</div>,
					document.body,
				)}
		</>
	);
}
