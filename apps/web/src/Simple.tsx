import {
	lazy,
	Suspense,
	useState,
	useEffect,
	useMemo,
	useCallback,
	useRef,
} from "react";
import {
	ArrowRight,
	ArrowUpRight,
	ChartCandlestick,
	FlaskConical,
	Bookmark,
	WalletCards,
	ChevronRight,
	PanelsTopLeft,
	SlidersHorizontal,
	ShieldCheck,
	Download,
	ArrowLeft,
	Layers3,
	Database,
	Play,
	FolderOpen,
	Lock,
	Activity,
	Clock3,
	Save,
	ChevronDown,
} from "lucide-react";
import { market, message, type Dataset, type Overview } from "./market";
import type { Market } from "./api";

import { ruleText } from "./RuleEditor";
import {
	type Book,
	type Target,
	type Outcome,
	amount,
	api,
	download,
	group,
	id,
	idle,
	initialRange,
	label,
	library,
	percent,
	readResult,
	short,
	starter,
	status,
	summarize,
} from "./guide";
import "./simple.css";
const Workshop = lazy(() => import("./Workshop"));
const Charts = lazy(() => import("./Charts"));
const Advanced = lazy(() => import("./Advanced"));
const routes = ["市場分析", "策略研究", "我的策略", "交易管理"];
const icons = [ChartCandlestick, FlaskConical, Bookmark, WalletCards];
const regions = { CRYPTO: "虛擬貨幣", TW: "台股", US: "美股" };
const reader = "https://lucypigr.github.io/k-line-boss-6.3/m09-1/";
type Pro = (
	n: number,
	j?: number,
	v?: boolean,
	d?: Dataset,
	m?: Market,
) => void;
function RouteArt() {
	return (
		<svg
			className="ribbons"
			aria-hidden="true"
			viewBox="0 0 670 244"
			preserveAspectRatio="none"
		>
			<defs>
				<linearGradient id="mesh">
					<stop stopColor="#16699d" stopOpacity="0" />
					<stop offset=".36" stopColor="#3592e0" />
					<stop offset=".76" stopColor="#40efc9" />
					<stop offset="1" stopColor="#bbfff6" />
				</linearGradient>
			</defs>
			{Array.from({ length: 47 }, (_, i) => {
				const k = i / 46;
				return (
					<path
						key={k}
						d={`M0 ${154 + 89 * k} C125 ${236 - 123 * k} 170 ${48 + 199 * k} 285 ${122 + 31 * k} S453 ${219 - 208 * k} 544 ${92 + 13 * k} S674 ${46 + 200 * k} 720 ${-60 + 160 * k}`}
						stroke="url(#mesh)"
						opacity={0.22 + 0.53 * Math.sin(k * 3.1)}
						strokeWidth=".95"
						fill="none"
					/>
				);
			})}
		</svg>
	);
}
function Review({
	out,
	pro,
	onSaved,
}: {
	out: Outcome;
	pro: Pro;
	onSaved: () => void;
}) {
	const [saved, set] = useState(""),
		[saving, lock] = useState(false);
	const s = summarize(out);
	const p = out.proof,
		study = out.study,
		r = p?.result;
	const spec = out.run?.spec ?? p?.candidate.spec;
	const stats = out.run?.stats ?? r?.validation;
	const t = out.target;
	async function save() {
		lock(true);
		try {
			const row = await api<{ version: number; id: number }>("strategies", {
				spec: { ...spec, engine: "event", revision: null },
			});
			set(`已儲存至「我的策略」 · #${row.id} v${row.version}`);
			onSaved();
		} catch (e) {
			set(String(e));
			lock(false);
		}
	}
	const title = out.run ? "回測結果" : "研究結果";
	return (
		<div className="deskCard review">
			<div className="gLine">
				<h2>{title}</h2>
				<b className="flag">
					{p?.stage === "study" ? "開發期 · " : ""}
					{s.state}
				</b>
			</div>
			<h3>
				{s.symbol} · {s.frame}　{s.name}
			</h3>
			{stats && (
				<>
					<p>
						{s.basis}　{s.start} 至 {s.end} · {spec?.source}
					</p>
					{r && s.notes.length > 0 && (
						<p className="reason91">
							{s.notes[0].replace("DSR", "多次試驗修正後的夏普比率")}
						</p>
					)}
					<div className="metrics">
						{[
							["淨報酬率", percent(s.total)],
							["最大回撤", percent(s.dd)],
							["完整交易", `${short(s.trades)} 筆`],
							["交易成本", short(s.cost)],
							["正式樣本外", s.oos == null ? "未解鎖" : percent(s.oos)],
							["參數穩健率", s.robust == null ? "證據不足" : percent(s.robust)],
						].map(([k, x]) => (
							<div key={k}>
								{k}
								<strong>{x}</strong>
							</div>
						))}
					</div>
					<p>
						金額以原報價幣別計算，交易成本含費稅、滑價與價差。
						{s.trades === 0 ? "尚無完整交易，不能推論策略效果。" : ""}
					</p>
				</>
			)}
			{study && (
				<p>
					共 {study.count} 組試驗 · {study.candidates} 組事件式候選
				</p>
			)}
			{r && (
				<p>
					開發期分窗樣本外報酬　
					{r.walk.valid >= 2 ? percent(r.walk.total) : "有效窗口不足"} ·{" "}
					{r.walk.valid} 個有效窗口。開發期不代表正式驗證。
				</p>
			)}
			{out.reason && (
				<div className="advice">
					{out.reason}　請檢查參數或增加歷史期間，不會強制選出策略。
				</div>
			)}
			{!out.reason && s.notes.length > 0 && (
				<div className="advice">{s.notes.slice(0, 2).join(" · ")}</div>
			)}
			<details>
				<summary>
					詳細研究證據 <ChevronDown />
				</summary>
				{stats && (
					<p>
						淨利 {short(stats.net)}　費稅 {short(stats.fees)}　滑價{" "}
						{short(stats.slippage)}　價差 {short(stats.spread)}
					</p>
				)}
				{p && (
					<>
						<p>
							證據 #{p.id} · {p.state} · 試驗 #{p.candidate.seq}
						</p>
						<p>
							窗口穩定度 {percent(s.stable)}　PBO {percent(s.pbo)}　DSR{" "}
							{percent(s.dsr)}　最終保留{" "}
							{s.final == null ? "未解鎖" : percent(s.final)}
						</p>
						<p>
							穩健率代表鄰近參數通過比例。DSR
							用於檢查多次試驗偏差，並非獲利機率。
						</p>
						{s.notes.map((x) => (
							<p key={x}>{x}</p>
						))}
					</>
				)}
				{study?.plan.axes.map((a) => (
					<p key={a.path}>
						{a.path} · {a.values.join(" / ")}
					</p>
				))}
				{spec?.program && (
					<>
						<p>進場　{ruleText(spec.program.entry)}</p>
						<p>出場　{ruleText(spec.program.exit)}</p>
						{spec.program.filters && (
							<p>過濾　{ruleText(spec.program.filters)}</p>
						)}
					</>
				)}
				<small>{s.hash}</small>
				<div className="gLine">
					{study && (
						<button type="button" onClick={() => pro(4, study.id)}>
							試驗明細
						</button>
					)}
					{p && (
						<button type="button" onClick={() => pro(4, p.id, true)}>
							統計驗證中心
						</button>
					)}
					{out.run && (
						<button type="button" onClick={() => pro(3, t.id)}>
							資產曲線與交易明細
						</button>
					)}
				</div>
			</details>
			<div className="gLine">
				{spec?.program && stats && (
					<button
						type="button"
						className="solid"
						disabled={saving}
						onClick={save}
					>
						<Save />
						儲存策略
					</button>
				)}
				{stats && (
					<button type="button" onClick={() => download(out)}>
						<Download />
						匯出手機報告
					</button>
				)}
			</div>
			{saved && <p role="status">{saved}</p>}
			<p>
				歷史結果無法保證未來收益。
				{stats && (
					<>
						將 JSON 傳到手機，在
						<a href={reader} target="_blank" rel="noreferrer">
							報告閱讀器
						</a>
						開啟。
					</>
				)}
			</p>
		</div>
	);
}
export default function Simple({
	version,
	pro,
}: {
	version: string;
	pro: Pro;
}) {
	const [page, tab] = useState(0),
		[tool, open] = useState(""),
		[book, load] = useState<Book>(),
		[asset, pick] = useState(sessionStorage.getItem("ql.asset") ?? ""),
		[strategy, choose] = useState("EMA"),
		[dates, range] = useState({ start: "", end: "" }),
		[cash, fund] = useState(100000),
		[error, warn] = useState(""),
		[busy, note] = useState(""),
		[out, show] = useState<Outcome>(),
		[section, view] = useState("已儲存"),
		[search, find] = useState("");
	const [target, inspect] = useState<Target>();
	const [refresh, again] = useState(0);
	const first = useRef(true);
	const transfer = useRef(0);
	const [extra, extend] = useState<Dataset>();
	const context = useRef<{ x: Dataset; a: string; b: string } | undefined>(
		undefined,
	);
	const sync = useCallback((x: Dataset, a: string, b: string) => {
		context.current = { x, a, b };
	}, []);
	const data = book?.data.slice() ?? [];
	if (extra && !data.some((x) => id(x) === id(extra))) data.push(extra);
	const d = data.find((x) => id(x) === asset) ?? starter;
	const choice = book?.choices.find((x) => x.key === strategy);
	const preset = useMemo(
		() => ({ key: strategy, dataset: d, ...dates, cash }),
		[strategy, d, dates, cash],
	);
	const change = useCallback((x: Dataset) => {
		pick(id(x));
		sessionStorage.setItem("ql.asset", id(x));
		range(initialRange(x));
		fund(amount(x));
		warn("");
		choose("EMA");
		show(undefined);
	}, []);
	useEffect(() => {
		void refresh;
		let live = true;
		library()
			.then((x) => {
				if (!live) return;
				load(x);
				if (first.current) {
					first.current = false;
					change(
						x.data.find((y) => id(y) === asset) ??
							x.data.find((y) => id(y) === id(starter)) ??
							x.data[0] ??
							starter,
					);
				}
			})
			.catch((e) => {
				if (live) warn(String(e));
			});
		return () => {
			live = false;
		};
	}, [refresh, change, asset]);
	useEffect(() => {
		if (!target) return;
		let live = true,
			timer: number;
		async function check(t: Target) {
			try {
				const result = await readResult(t, (x) => {
					if (live) note(x);
				});
				if (!live) return;
				if (!result) {
					timer = window.setTimeout(() => check(t), 1000);
					return;
				}
				show(result);
				note("");
				inspect(undefined);
				again((n) => n + 1);
			} catch (e) {
				if (live) {
					note("");
					warn(String(e));
					inspect(undefined);
				}
			}
		}
		check(target);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [target]);
	function go(i: number) {
		if (tool && context.current && (i === 0 || i === 1)) {
			const { x, a, b } = context.current;
			extend(x);
			change(x);
			const fallback = initialRange(x);
			range({ start: a || fallback.start, end: b || fallback.end });
		}
		context.current = undefined;
		open("");
		tab(i);
		warn("");
		find("");
		window.scrollTo(0, 0);
		if (i === 2) again((n) => n + 1);
	}
	function result(t: Target) {
		go(1);
		show(undefined);
		inspect(t);
		note("取得研究紀錄…");
	}
	function manage(m = group(d)) {
		pro(1, undefined, false, undefined, m);
	}
	function selectVersion(key: string) {
		const c = book?.choices.find((x) => x.key === key);
		if (c?.spec) {
			const s = c.spec;
			const match = data.find((x) => id(x) === id(s));
			if (!match) {
				warn("這個版本的原始行情不存在，請先到市場中心補齊。");
				return;
			}
			change(match);
			fund(s.cash);
			range({ start: s.start, end: s.end });
		}
		choose(key);
		show(undefined);
		go(1);
	}
	async function prepare() {
		if (!dates.start || !dates.end || dates.end < dates.start)
			throw Error("請選擇正確的起迄日期");
		if (
			d === extra &&
			d.count &&
			dates.start >= d.start.slice(0, 10) &&
			dates.end < d.end.slice(0, 10)
		)
			return;
		if (d.source !== "binance") {
			if (
				!d.count ||
				dates.start < d.start.slice(0, 10) ||
				dates.end >= d.end.slice(0, 10)
			)
				throw Error("超出本機資料期間，請到市場中心匯入或下載更多行情");
			return;
		}
		if (
			d.count &&
			!d.gaps &&
			dates.start >= d.start.slice(0, 10) &&
			dates.end < d.end.slice(0, 10)
		)
			return;
		if ((Date.parse(dates.end) - Date.parse(dates.start)) / 86400000 >= 366)
			throw Error("自動下載一次最多一年，請縮短期間或到市場中心分批下載。");
		const job = await market<{ id: number }>("download", {
			symbol: d.symbol,
			frame: d.frame,
			...dates,
		});
		transfer.current = job.id;
		try {
			for (;;) {
				const item = (await market<Overview>("overview")).jobs.find(
					(x) => x.id === job.id,
				);
				if (!item) throw Error("找不到下載，請到市場中心檢查");
				if (item.status === "done") break;
				if (!["running", "cancelling", "queued"].includes(item.status))
					throw Error(item.error ? message(item.error) : "下載已取消");
				note(`準備歷史行情 · ${item.progress} / ${item.total} 天`);
				await idle();
			}
		} finally {
			transfer.current = 0;
			again((n) => n + 1);
		}
	}
	async function start(kind: string) {
		window.scrollTo(0, 0);
		warn("");
		show(undefined);
		note("檢查行情與期間…");
		try {
			if ((kind === "research" || kind === "backtests") && (!cash || cash < 0))
				throw Error("初始資金必須大於零");
			await prepare();
			if (kind === "chart" || kind === "regime") {
				open(kind);
				window.scrollTo(0, 0);
				return;
			}
			if (kind === "download") return;
			if (!choice) throw Error("請先選擇策略");
			const base = { symbol: d.symbol, frame: d.frame, source: d.source };
			const spec = choice.spec;
			const req =
				kind === "research"
					? {
							market: { ...base, reference: spec?.reference ?? null },
							key: choice.key,
							...dates,
							cash,
						}
					: {
							...(group(d) === "CRYPTO" ? {} : { maker: 0, taker: 0 }),
							...spec,
							...base,
							...dates,
							cash,
							revision: spec ? Number(choice.key.slice(1)) : null,
							engine: "event",
							strategy: "Rules",
							program: choice.program,
						};
			const job = await api<{ id: number }>(
				kind === "research" ? "guided" : "backtests",
				req,
			);
			result({
				id: job.id,
				kind: kind === "research" ? "research" : "backtests",
			});
		} catch (e) {
			warn(String(e));
		} finally {
			note("");
		}
	}
	const waiting = !!busy || !!target;
	const picker = (
		<div className="deskCard">
			<div className="gLine">
				<h2>
					<Database />
					研究商品
				</h2>
				<button type="button" className="textOnly" onClick={() => manage()}>
					管理行情 <ArrowUpRight />
				</button>
			</div>
			<div className="fields">
				<label>
					商品與週期
					<select
						value={id(d)}
						onChange={(e) => {
							const x = data.find((a) => id(a) === e.target.value);
							change(x ?? starter);
						}}
					>
						{!data.some((x) => id(x) === id(starter)) && (
							<option value={id(starter)}>BTCUSDT · 1h · 免費下載</option>
						)}
						{data.map((x) => (
							<option key={id(x)} value={id(x)}>
								{regions[group(x)]} · {label(x)}
							</option>
						))}
					</select>
				</label>
				<label>
					起日
					<input
						type="date"
						value={dates.start}
						onChange={(e) => range({ ...dates, start: e.target.value })}
					/>
				</label>
				<label>
					迄日
					<input
						type="date"
						value={dates.end}
						onChange={(e) => range({ ...dates, end: e.target.value })}
					/>
				</label>
			</div>
			<p>
				{d.count
					? `本機 ${short(d.count)} 根 · ${d.start.slice(0, 10)} 至 ${new Date(Date.parse(d.end) - 1).toISOString().slice(0, 10)}`
					: "尚無本機行情。首次執行將下載 Binance 免費歷史樣本，僅供個人研究。"}
				{d.gaps > 0 && " · 資料有缺漏"}
			</p>
			{page === 0 && (
				<div className="gLine">
					<button type="button" className="solid" onClick={() => go(1)}>
						選擇策略 <ArrowRight />
					</button>
					<button type="button" onClick={() => start("chart")}>
						<ChartCandlestick />K 線與指標
					</button>
					<button type="button" onClick={() => start("regime")}>
						<Layers3 />
						市場狀態
					</button>
				</div>
			)}
		</div>
	);
	const visible =
		book?.choices.filter(
			(x) =>
				!x.version &&
				[x.key, x.program.category, x.program.name]
					.join(" ")
					.toLowerCase()
					.includes(search.toLowerCase()),
		) ?? [];
	const saved = book?.choices.filter((x) => x.version) ?? [];
	const latest = book?.studies ?? [];
	return (
		<div className="easy">
			<div className="bar91">
				<div className="barInner">
					<button type="button" className="logo91" onClick={() => go(0)}>
						<img src="/icon.svg" alt="" />
						QuantLab
					</button>
					<div className="nav91">
						{routes.map((x, i) => {
							const Icon = icons[i];
							return (
								<button
									key={x}
									type="button"
									aria-current={i === page ? "page" : undefined}
									onClick={() => go(i)}
								>
									<Icon />
									{x}
								</button>
							);
						})}
					</div>
					<button
						type="button"
						className="pro91"
						disabled={waiting}
						onClick={() => pro(0)}
					>
						<PanelsTopLeft />
						專業模式
					</button>
				</div>
			</div>
			<div className="wrap91">
				<div className="gLine top91">
					<small>
						<i />
						本機工作站　/　僅限研究
					</small>
					<small>簡易模式　v{version}</small>
				</div>
				{error && (
					<div role="alert" className="advice">
						{error.replace(/^Error: /, "")}
						<div className="gLine">
							<button
								type="button"
								onClick={() => {
									warn("");
									again((n) => n + 1);
								}}
							>
								重新讀取
							</button>
							<button type="button" onClick={() => manage()}>
								補充行情
							</button>
						</div>
					</div>
				)}
				{waiting && (
					<div role="status" className="deskCard">
						<h2>
							<Clock3 />
							{busy || "正在準備…"}
						</h2>
						<progress />
						{transfer.current > 0 && (
							<button
								type="button"
								onClick={() =>
									market(`cancel/${transfer.current}`, {}).catch((e) =>
										warn(String(e)),
									)
								}
							>
								取消下載
							</button>
						)}
						{target && (
							<button
								type="button"
								onClick={() => {
									inspect(undefined);
									note("");
									go(2);
									view("研究紀錄");
								}}
							>
								背景執行，稍後查看
							</button>
						)}
					</div>
				)}
				{!book && !error && <p role="status">讀取策略及行情…</p>}
				{book && tool ? (
					<>
						<div className="gLine">
							<button type="button" onClick={() => go(page)}>
								<ArrowLeft />
								返回{routes[page]}
							</button>
							<button type="button" onClick={() => go(1)}>
								選擇策略 <ArrowRight />
							</button>
						</div>
						<Suspense fallback={<p>讀取研究工具…</p>}>
							{tool === "chart" ? (
								<Charts
									onInstrument={sync}
									focus={d}
									bounds={dates}
									manage={() => manage()}
								/>
							) : tool === "regime" ? (
								<Advanced
									onInstrument={sync}
									preset={preset}
									jump={(n, v) => pro(n, undefined, v)}
								/>
							) : (
								<Workshop
									preset={preset}
									onSaved={(v, s) => {
										const x = data.find((a) => id(a) === id(s));
										if (x) change(x);
										range({ start: s.start, end: s.end });
										fund(s.cash);
										again((n) => n + 1);
										choose(`v${v}`);
										go(1);
									}}
									manage={() => manage()}
									history={() => pro(3)}
								/>
							)}
						</Suspense>
					</>
				) : (
					book && (
						<fieldset className="guided" disabled={waiting}>
							{page === 0 && (
								<>
									<div className="hero91">
										<RouteArt />
										<div>
											<small>QUANTLAB　 /　 RESEARCH</small>
											<h1>市場分析</h1>
											<p>從一個商品開始，看看策略在不同市況下的表現。</p>
										</div>
									</div>
									<div className="columns91">
										<div>
											{picker}
											<div className="deskCard">
												<div className="gLine">
													<h2>
														<Activity />
														市場資料庫
													</h2>
													<small>本機歷史行情</small>
												</div>
												{(["CRYPTO", "TW", "US"] as const).map((m) => {
													const ds = data.filter((x) => group(x) === m);
													return (
														<button
															type="button"
															className="list91"
															key={m}
															onClick={() => manage(m)}
														>
															<b className="coin91">
																{m === "CRYPTO" ? "₿" : m}
															</b>
															<div>
																{regions[m]}
																<small>
																	{m === "CRYPTO"
																		? "現貨 · Binance"
																		: "股票與 ETF · 日線"}
																</small>
															</div>
															<strong>
																{new Set(ds.map((x) => x.symbol)).size} 檔
															</strong>
															<ChevronRight />
														</button>
													);
												})}
											</div>
										</div>
										<div>
											<div className="deskCard steps91">
												<h2>
													<FlaskConical />
													第一次研究
												</h2>
												{[
													"選擇商品和日期",
													"選擇策略，執行研究",
													"檢查風險，儲存版本",
												].map((x, i) => (
													<div key={x}>
														<b>0{i + 1}</b>
														{x}
													</div>
												))}
												<p>
													系統會分開訓練、初驗與保留期間。圖表與直接回測會查看所選日期，請避開預留的驗證資料。
												</p>
											</div>
											<div className="deskCard">
												<div className="gLine">
													<h2>
														<Clock3 />
														近期研究
													</h2>
													<button
														type="button"
														className="textOnly"
														onClick={() => {
															go(2);
															view("研究紀錄");
														}}
													>
														全部
													</button>
												</div>
												{latest.slice(0, 3).map((x) => (
													<button
														key={x.id}
														className="list91"
														type="button"
														onClick={() =>
															result({ kind: "research", id: x.id })
														}
													>
														<div>
															{x.plan.markets[0].symbol} ·{" "}
															{x.plan.strategies.join(" / ")}
															<small>
																#{x.id}　{status[x.status] ?? x.status}
															</small>
														</div>
														<ChevronRight />
													</button>
												))}
												{!latest.length && (
													<p>第一次研究完成後，結果會保留在這裡。</p>
												)}
											</div>
										</div>
									</div>
								</>
							)}
							{page === 1 &&
								(out ? (
									<>
										<button type="button" onClick={() => show(undefined)}>
											<ArrowLeft />
											返回策略研究
										</button>
										<Review
											key={out.target.kind + out.target.id}
											out={out}
											pro={pro}
											onSaved={() => again((n) => n + 1)}
										/>
									</>
								) : (
									<>
										<h1>策略研究</h1>
										<p className="brief91">
											一鍵研究會保留最後約四分之一資料。只做回測會查看整段期間。
										</p>
										<div className="columns91">
											<div>
												{picker}
												<div className="deskCard">
													<div className="gLine">
														<h2>
															<FlaskConical />
															選擇策略
														</h2>
														<button
															type="button"
															className="textOnly"
															onClick={() => open("edit")}
														>
															<SlidersHorizontal />
															自訂條件
														</button>
													</div>
													<input
														type="search"
														aria-label="搜尋範本"
														placeholder="搜尋策略名稱或類別"
														value={search}
														onChange={(e) => find(e.target.value)}
													/>
													<label>
														策略範本
														<select
															value={strategy}
															onChange={(e) => {
																selectVersion(e.target.value);
																find("");
															}}
														>
															{choice &&
																!visible.includes(choice) &&
																!choice.version && (
																	<option value={choice.key}>
																		{choice.program.name}（目前選擇）
																	</option>
																)}
															{visible.map((x) => (
																<option key={x.key} value={x.key}>
																	{x.program.name} · {x.program.category}
																</option>
															))}
															{saved.map((x) => (
																<option key={x.key} value={x.key}>
																	{x.program.name} · #{x.key.slice(1)} v
																	{x.version}
																</option>
															))}
														</select>
													</label>
													{search && (
														<div>
															{!visible.length
																? "沒有符合的範本"
																: visible.slice(0, 4).map((x) => (
																		<button
																			key={x.key}
																			type="button"
																			className="list91"
																			onClick={() => selectVersion(x.key)}
																		>
																			{x.program.name}
																			<ChevronRight />
																		</button>
																	))}
														</div>
													)}
													<p>{choice?.risk}</p>
													{choice && (
														<details>
															<summary>
																進出場規則 <ChevronDown />
															</summary>
															<p>進場　{ruleText(choice.program.entry)}</p>
															<p>出場　{ruleText(choice.program.exit)}</p>
															{choice.program.filters && (
																<p>過濾　{ruleText(choice.program.filters)}</p>
															)}
														</details>
													)}
												</div>
											</div>
											<div>
												<div className="deskCard execute91">
													<small>RESEARCH　 /　{d.frame}</small>
													<h2>
														{d.symbol} · {choice?.program.name}
													</h2>
													<label>
														初始虛擬資金
														<input
															type="number"
															min="1"
															inputMode="decimal"
															value={cash || ""}
															onChange={(e) => fund(+e.target.value)}
														/>
													</label>
													<p>
														研究會搜尋參數並做時序與過度擬合檢查，保留最後約四分之一資料。正式解鎖需另到統計驗證中心。
													</p>
													<div className="launch91">
														<button
															type="button"
															disabled={!choice}
															className="solid"
															onClick={() => start("research")}
														>
															<Play />
															一鍵研究
														</button>
														<button
															type="button"
															disabled={!choice}
															onClick={() => start("backtests")}
														>
															只做回測
														</button>
													</div>
													<p>
														直接回測會使用所選全期，不再適合作未查看樣本。歷史收益不保證未來表現。
													</p>
												</div>
											</div>
										</div>
									</>
								))}
							{page === 2 && (
								<>
									<div className="gLine">
										<h1>我的策略</h1>
										<button type="button" onClick={() => pro(2)}>
											管理版本 <ArrowUpRight />
										</button>
									</div>
									<div className="deskCard">
										<div className="switch91">
											{["已儲存", "研究紀錄", "回測紀錄", "驗證狀態"].map(
												(k) => (
													<button
														type="button"
														key={k}
														aria-pressed={section === k}
														onClick={() => view(k)}
													>
														{k}
													</button>
												),
											)}
										</div>
										{section === "已儲存" &&
											(saved.length ? (
												saved.map((x) => (
													<button
														type="button"
														className="list91"
														key={x.key}
														onClick={() => selectVersion(x.key)}
													>
														<div>
															{x.program.name}　v{x.version}
															<small>
																#{x.key.slice(1)} · {x.spec && label(x.spec)}
															</small>
														</div>
														再研究 <ChevronRight />
													</button>
												))
											) : (
												<p>尚未儲存策略。完成研究或回測後可儲存當次規則。</p>
											))}
										{section === "研究紀錄" &&
											(latest.length ? (
												latest.map((x) => (
													<button
														type="button"
														className="list91"
														key={x.id}
														onClick={() =>
															result({ kind: "research", id: x.id })
														}
													>
														<div>
															#{x.id} · {x.plan.hypothesis}
															<small>
																{label(x.plan.markets[0])} · {x.plan.start} –{" "}
																{x.plan.end}
															</small>
														</div>
														{status[x.status] ?? x.status}
														<ChevronRight />
													</button>
												))
											) : (
												<p>尚無研究紀錄</p>
											))}
										{section === "回測紀錄" &&
											(book.jobs.length ? (
												book.jobs.map((x) => (
													<button
														className="list91"
														type="button"
														key={x.id}
														onClick={() =>
															result({ kind: "backtests", id: x.id })
														}
													>
														<div>
															#{x.id} ·{" "}
															{x.spec.program?.name ?? x.spec.strategy}
															<small>
																{label(x.spec)} · {x.spec.start} – {x.spec.end}
															</small>
														</div>
														{status[x.status] ?? x.status}
														<ChevronRight />
													</button>
												))
											) : (
												<p>尚無回測紀錄</p>
											))}
										{section === "驗證狀態" &&
											(book.evidence.length ? (
												book.evidence.map((x) => (
													<button
														className="list91"
														type="button"
														key={x.id}
														onClick={() =>
															result({ kind: "evidence", id: x.id })
														}
													>
														<div>
															證據 #{x.id} · 研究 #{x.experiment}
															<small>{x.state}</small>
														</div>
														<ChevronRight />
													</button>
												))
											) : (
												<p>尚無驗證</p>
											))}
										<button
											type="button"
											className="textOnly"
											onClick={() =>
												window.open(reader, "_blank", "noopener,noreferrer")
											}
										>
											<FolderOpen />
											開啟手機報告閱讀器
										</button>
									</div>
								</>
							)}
							{page === 3 && (
								<>
									<h1>交易管理</h1>
									<div className="deskCard">
										<h2>
											<ShieldCheck />
											僅供研究
										</h2>
										<p>不會連接券商、交易帳戶或發送訂單。</p>
										{["模擬交易", "實盤交易"].map((x) => (
											<div className="list91" key={x}>
												<Lock />
												<div>{x}</div>
												<span>尚未開放</span>
											</div>
										))}
										<button type="button" onClick={() => go(1)}>
											前往歷史回測 <ArrowRight />
										</button>
									</div>
								</>
							)}
						</fieldset>
					)
				)}
			</div>
		</div>
	);
}
