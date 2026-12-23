import Scanner from "./Scanner";
import Trading from "./Trading";
import {
	Activity,
	ArrowLeftRight,
	Blocks,
	ChartCandlestick,
	ChartPie,
	CheckCircle2,
	ChevronRight,
	Clock3,
	Database,
	FlaskConical,
	Globe2,
	HardDrive,
	History,
	Inbox,
	LayoutDashboard,
	ListTodo,
	LockKeyhole,
	Menu,
	Monitor,
	PanelLeft,
	Play,
	RefreshCw,
	ShieldCheck,
	X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { labels, type Market, request, snapshot } from "./api";
import { Terrain } from "./Terrain";
import "./style.css";
import { MarketCenter } from "./MarketCenter";

import Equity from "./Equity";
import type { Dataset } from "./market";
import { ChartSpline } from "lucide-react";
const Simple = lazy(() => import("./Simple"));
const Advanced = lazy(() => import("./Advanced"));
const EvidenceCenter = lazy(() => import("./Evidence"));
const Research = lazy(() => import("./Research"));
const Workshop = lazy(() => import("./Workshop"));
const Backtest = lazy(() => import("./Backtest"));
const Charts = lazy(() => import("./Charts"));
const pages = [
	"工作站總覽",
	"市場中心",
	"策略工坊",
	"回測中心",
	"研究中心",
	"市場狀態",
	"投資組合",
	"交易中心",
	"資料與設定",
	"技術圖表",
];
const icons = [
	LayoutDashboard,
	ChartCandlestick,
	Blocks,
	History,
	FlaskConical,
	Activity,
	ChartPie,
	ArrowLeftRight,
	Database,
	ChartSpline,
];
const details = [
	"",
	"商品搜尋與行情圖表",
	"策略條件與參數編輯",
	"歷史回測與績效分析",
	"研究實驗與策略比較",
	"Regime 分析與分類",
	"持倉與資產配置",
	"模擬交易與實盤下單",
	"資料匯入與來源管理",
];
const markets = {
	TW: ["台股", "TW"],
	US: ["美股", "US"],
	CRYPTO: ["虛擬貨幣", "CRYPTO"],
};
function Clock() {
	const [now, set] = useState(new Date());
	useEffect(() => {
		const id = setInterval(() => set(new Date()), 1000);
		return () => clearInterval(id);
	}, []);
	return (
		<span className="clock">
			<Clock3 />
			{now.toLocaleTimeString("en-GB", { timeZone: "Asia/Taipei" })}{" "}
			<small>UTC+8</small>
		</span>
	);
}
function App() {
	const [simple, mode] = useState(
		() =>
			location.search !== "?mode=pro" &&
			localStorage.getItem("ql.mode") !== "pro",
	);
	const [record, openRecord] = useState<number>();
	function switchMode(
		easy: boolean,
		n = 0,
		id?: number,
		v = false,
		d?: Dataset,
		m?: Market,
	) {
		localStorage.setItem("ql.mode", easy ? "easy" : "pro");
		mode(easy);
		verify(v);
		openRecord(id);
		setFocus(d);
		if (m) select(m);
		nav(n);
	}
	const [validation, verify] = useState(false);
	const [focus, setFocus] = useState<Dataset>();
	const [page, go] = useState(0),
		[open, toggle] = useState(false),
		[market, select] = useState<Market>("CRYPTO");
	const [data, set] = useState<Awaited<ReturnType<typeof snapshot>>>(),
		[busy, loading] = useState(true),
		[error, fail] = useState("");
	const refresh = useCallback(async (submit = false) => {
		loading(true);
		fail("");
		try {
			if (submit) await request("jobs/storage-check", "POST");
			set(await snapshot());
		} catch (e) {
			set(undefined);
			fail(
				e instanceof Error && /[㐀-鿿]/.test(e.message)
					? e.message
					: "無法連線，請確認本機服務已啟動。",
			);
		} finally {
			loading(false);
		}
	}, []);
	useEffect(() => {
		void refresh();
	}, [refresh]);
	const pending = data?.jobs.some((j) =>
		["running", "queued"].includes(j.status),
	);
	useEffect(() => {
		if (pending && !busy) {
			const id = setTimeout(() => refresh(), 750);
			return () => clearTimeout(id);
		}
	}, [pending, busy, refresh]);
	function nav(n: number) {
		go(n);
		toggle(false);
		window.scrollTo(0, 0);
	}
	const Icon = icons[page];
	const cards = (
		<section>
			<h2>
				<Globe2 />
				市場連線
			</h2>
			<div className="cards">
				{data?.catalog.markets.map(({ id }) => (
					<button
						type="button"
						key={id}
						className="card"
						onClick={() => {
							select(id);
							nav(1);
						}}
					>
						<i className={id}>
							{id === "TW" ? "🇹🇼" : id === "US" ? "🇺🇸" : "₿"}
						</i>
						<div>
							<b>{markets[id][0]}</b> <small>{id}</small>
							<p>
								<em />
								{id === "CRYPTO" ? "現貨歷史資料" : "股票與 ETF 日線"}
							</p>
						</div>
						<ChevronRight />
					</button>
				))}
			</div>
		</section>
	);
	const queue = (
		<section className="box">
			<div className="row">
				<h2>
					<ListTodo />
					工作佇列
				</h2>
				<button
					type="button"
					disabled={busy || pending}
					onClick={() => refresh(true)}
				>
					<Play />
					執行儲存檢查
				</button>
			</div>
			{!data?.jobs.length ? (
				<div className="empty">
					<Inbox />
					目前沒有工作
				</div>
			) : (
				data.jobs.map((j) => (
					<div className="job" key={j.id}>
						<span>#{j.id}　儲存檢查</span>
						<small>
							{new Date(`${j.created.replace(" ", "T")}Z`).toLocaleString(
								"zh-TW",
								{ timeZone: "Asia/Taipei" },
							)}
						</small>
						<strong className={j.error ? "bad" : ""}>
							{labels[j.status]}
							{j.error === "interrupted"
								? "（中斷）"
								: j.error
									? "（請檢查磁碟權限）"
									: ""}
						</strong>
					</div>
				))
			)}
		</section>
	);
	if (simple)
		return (
			<Suspense fallback={<p role="status">載入工作站…</p>}>
				{error ? (
					<div className="box empty bad" role="alert">
						{error}
						<button type="button" onClick={() => refresh()}>
							重試
						</button>
					</div>
				) : data ? (
					<Simple
						version={data.health.version}
						pro={(n, id, v, d, m) => switchMode(false, n, id, v, d, m)}
					/>
				) : (
					<p role="status">正在檢查研究環境…</p>
				)}
			</Suspense>
		);
	return (
		<>
			{open && (
				<button
					type="button"
					aria-label="關閉選單"
					className="shade"
					onClick={() => toggle(false)}
				/>
			)}
			<aside className={open ? "show" : ""}>
				<div className="brand">
					<svg width="33" height="33" viewBox="0 0 36 36" aria-hidden="true">
						<path
							fill="currentColor"
							fillRule="evenodd"
							d="M18 0 34 9V27L28 30.5 23 26 27 23V13L18 8 9 13V23L18 28 21 26.5 26 32 18 36 2 27V9Z M15 18 20 15 35 31 30 35Z"
						/>
					</svg>
					QuantLab
					<button
						type="button"
						className="mobile"
						onClick={() => toggle(false)}
						aria-label="關閉"
					>
						<X />
					</button>
				</div>
				<nav>
					{[0, 1, 9, 2, 3, 4, 5, 6, 7, 8].map((i) => {
						const p = pages[i];
						const Item = icons[i];
						return (
							<div key={p}>
								{i === 1 && <div className="group">研究工具</div>}
								{i === 6 && <div className="group">資產與交易</div>}
								{i === 8 && <div className="group">系統</div>}
								<button
									type="button"
									aria-current={page === i ? "page" : undefined}
									onClick={() => {
										setFocus(undefined);
										openRecord(undefined);
										nav(i);
									}}
								>
									<Item />
									{p}
								</button>
							</div>
						);
					})}
				</nav>
				<footer>
					<Monitor />
					本機工作站 <small>{data && `v${data.health.version}`}</small>
				</footer>
			</aside>
			<main>
				<header>
					<button
						type="button"
						aria-label="開啟選單"
						className="mobile"
						onClick={() => toggle(true)}
					>
						<Menu />
					</button>
					<span className="crumb">
						<PanelLeft />
						QuantLab <ChevronRight /> {pages[page]}
					</span>
					<button
						type="button"
						className="backEasy"
						onClick={() => switchMode(true)}
					>
						簡易模式
					</button>
					<Clock />
					<span className="mode">
						<FlaskConical />
						{page === 7 ? "獨立交易工作階段" : "研究模式"}
					</span>
				</header>
				<article className={page === 9 ? "chartPage" : undefined}>
					{page !== 4 && page !== 9 && page !== 3 && page !== 2 && (
						<div className="row">
							<h1>{pages[page]}</h1>
							<button type="button" disabled={busy} onClick={() => refresh()}>
								<RefreshCw />
								{busy ? "更新中" : "重新整理"}
							</button>
						</div>
					)}
					{error ? (
						<div role="alert" className="box empty bad">
							{error}
							<button type="button" onClick={() => refresh()}>
								重試
							</button>
						</div>
					) : !data ? (
						<div className="empty" role="status">
							正在讀取工作站狀態…
						</div>
					) : page === 7 ? (
						<Trading />
					) : page === 5 ? (
						<Suspense fallback={<p>載入市場狀態…</p>}>
							<Advanced
								jump={(n, v = false) => {
									verify(v);
									nav(n);
								}}
							/>
						</Suspense>
					) : page === 4 ? (
						<Suspense fallback={<p>載入研究中心…</p>}>
							<div className="rx evTabs">
								<div className="rxLine">
									<button
										type="button"
										aria-pressed={!validation}
										onClick={() => verify(false)}
									>
										策略研究
									</button>
									<button
										type="button"
										aria-pressed={validation}
										onClick={() => verify(true)}
									>
										統計驗證
									</button>
								</div>
							</div>
							{validation ? (
								<EvidenceCenter initialId={record} />
							) : (
								<Research initialId={record} workshop={() => nav(2)} />
							)}
						</Suspense>
					) : page === 2 ? (
						<Suspense fallback={<p>載入工坊…</p>}>
							<Workshop
								manage={() => {
									select("CRYPTO");
									nav(1);
								}}
								history={() => nav(3)}
							/>
						</Suspense>
					) : page === 3 ? (
						<Suspense fallback={<p>載入回測…</p>}>
							<Backtest
								initialId={record}
								manage={() => {
									select("CRYPTO");
									nav(1);
								}}
							/>
						</Suspense>
					) : page === 9 ? (
						<Suspense fallback={<p>載入圖表…</p>}>
							<Charts
								focus={focus}
								manage={() => {
									select("CRYPTO");
									nav(1);
								}}
							/>
						</Suspense>
					) : page === 0 ? (
						<>
							<Scanner validate={()=>{verify(true);nav(4)}} trade={()=>go(7)} />
							<div className="hero">
								<Terrain />
								<div className="intro">
									<strong>
										<em /> SYSTEM ONLINE
									</strong>
									<h3>工作站運作正常</h3>
									<p>本機研究環境已就緒，前往市場中心管理歷史資料。</p>
									<div className="tags">
										<span>
											<CheckCircle2 /> API 已連線
										</span>
										<span>
											<HardDrive />
											{data.catalog.storage.join(" / ")}
										</span>
										<span>
											<ShieldCheck />
											實盤已停用
										</span>
									</div>
								</div>
							</div>
							{cards}
							{queue}
						</>
					) : (
						<>
							{page === 1 && (
								<div className="tabs">
									{(Object.keys(markets) as Market[]).map((k) => (
										<button
											type="button"
											key={k}
											aria-pressed={k === market}
											onClick={() => select(k)}
										>
											{markets[k][0]}
										</button>
									))}
								</div>
							)}
							{page === 7 && (
								<div className="tabs">
									<strong>RESEARCH</strong>
									<span>
										<LockKeyhole />
										PAPER
									</span>
									<span>
										<LockKeyhole />
										LIVE
									</span>
								</div>
							)}
							{page === 1 && market !== "CRYPTO" ? (
								<Equity
									key={market}
									region={market}
									chart={(d) => {
										setFocus(d);
										nav(9);
									}}
								/>
							) : page === 1 && market === "CRYPTO" ? (
								<MarketCenter
									refreshKey={data}
									chart={(d) => {
										setFocus(d);
										nav(9);
									}}
								/>
							) : (
								<div className="box empty">
									<Icon />
									<h2>
										{page === 1 && markets[market][0]}
										{details[page]}尚未實作
									</h2>
									<p>
										{page === 1
											? "尚無市場資料"
											: page === 7
												? "目前僅供研究，無法送單。"
												: "此功能尚未開放。"}
									</p>
									<button type="button" onClick={() => nav(0)}>
										返回總覽
									</button>
								</div>
							)}
							{page === 8 && (
								<>
									{cards}
									{queue}
								</>
							)}
						</>
					)}
				</article>
			</main>
		</>
	);
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
