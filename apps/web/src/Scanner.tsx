import Lab from "./Lab";
import {
	Board,
	Distance,
	groupOf,
	current,
	Reports,
	type Report,
} from "./RadarBoard";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Radar, ArrowRight, X, Star, Radio } from "lucide-react";
import {
	Builder,
	minimum,
	recommended,
	sampleRules,
	summary,
	humanLine,
	moreRules,
	scanMeta,
} from "./ScanBuilder";
import { Evidence } from "./ScanEvidence";
import { term, ruleText, type Rule, type Program } from "./RuleEditor";
import { names } from "./Action";
import {
	Analyzer,
	candles,
	universe,
	publicData,
	seconds,
	storage,
	csv,
	type Reading,
	type RequestData,
	type Catalog,
	type Asset,
	type Market,
	type Template,
} from "./scanData";
import "./scanner.css";

const num = (x: number | null | undefined) =>
	x == null ? "—" : x.toLocaleString("zh-TW", { maximumSignificantDigits: 6 });
const pct = (x: number) => `${(100 * x).toFixed(2)}%`;
const time = (t: number) =>
	t ? new Date(t * 1000).toLocaleString("zh-TW", { hour12: false }) : "—";
const series = [
	"新觸發",
	"持續成立",
	"接近觸發",
	"已失效",
	"未符合",
	"過期",
	"資料不足",
	"不相容",
	"錯誤",
	"已排除",
];
const markets = { CRYPTO: "虛擬貨幣", TW: "台股", US: "美股" };
function presets(c: Catalog): Template[] {
	const t = (
		key: string,
		output = "value",
		params = {},
		frame: string | null = null,
		lag = 0,
	) => ({
		...term(
			key,
			scanMeta(c.meta).find((x) => x.key === key),
		),
		params: {
			...term(
				key,
				scanMeta(c.meta).find((x) => x.key === key),
			).params,
			...params,
		},
		output,
		frame,
		lag,
	});
	const rule = (
		left: ReturnType<typeof term>,
		op: string,
		right: number | ReturnType<typeof term>,
	): Rule => ({ left, op, right, high: null, consecutive: 1 });
	const list: [string, Rule][] = [
		["RSI 強勢 高於 50", rule(t("RSI"), "gt", 50)],
		["RSI 超賣 低於 30", rule(t("RSI"), "lt", 30)],
		["MACD 黃金交叉", rule(t("MACD", "macd"), "up", t("MACD", "signal"))],
		["EMA 斜率向上", rule(t("EMA"), "gt", t("EMA", "value", {}, null, 1))],
		["布林上軌突破", rule(t("close"), "up", t("BB", "upper"))],
		["成交量放大", rule(t("volume"), "gt", { ...t("VolumeMA"), scale: 1.5 })],
		[
			"日線多頭與四小時強勢",
			{
				op: "and",
				children: [
					rule(
						t("close", "value", {}, "1d"),
						"gt",
						t("SMA", "value", { n: 20 }, "1d"),
					),
					rule(t("RSI", "value", {}, "4h"), "gt", 50),
				],
			},
		],
		...[
			"BreakUp",
			"FallingWedge",
			"RisingWedge",
			"UpChannel",
			"Support",
			"Resistance",
			"CHoCHUp",
		].map((k): [string, Rule] => [
			(names[k] ?? k).replace("↑", "向上"),
			rule(t("PA", k), "gt", 0),
		]),
	];
	list.push(
		...sampleRules(c.meta),
		["看漲吞噬", rule(t("K棒", "看漲吞噬"), "gt", 0)],
		["KDJ 黃金交叉", rule(t("KDJ", "K"), "up", t("KDJ", "D"))],
		["ADX 趨勢強度", rule(t("ADX"), "gt", 25)],
		["ATR 擴張", rule(t("ATR"), "gt", t("ATR", "value", {}, null, 1))],
		[
			"EMA 均線交叉",
			rule(t("EMA", "value", { n: 12 }), "up", t("EMA", "value", { n: 26 })),
		],
	);
	list.push(...moreRules(c.meta).filter(([name]) => name !== "看漲吞噬"));
	list.push(
		[
			"順勢突破 · 站上壓力線",
			{
				op: "and",
				children: [
					rule(t("close"), "up", t("Levels", "壓力")),
					rule(
						t("EMA", "value", { n: 20 }),
						"gt",
						t("EMA", "value", { n: 60 }),
					),
				],
			},
		],
		[
			"回檔反轉 · RSI 回升",
			{
				op: "and",
				children: [
					rule(t("RSI"), "up", 30),
					rule(t("close"), "gt", t("EMA", "value", { n: 60 })),
				],
			},
		],
	);
	return list.map(([name, entry], i) => ({
		key: `preset${i}`,
		program: {
			schemaVersion: "1",
			name,
			category: "掃描",
			entry,
			exit: { op: "not", children: [entry] },
			filters: null,
			cooldown: 0,
			perDay: 0,
			maxHold: 0,
			quoteBudget: false,
		},
	}));
}
type Plan = {
	warnAt?: number;
	market: Market;
	frame: string;
	scope: string;
	symbols: string;
	quote: string;
	min: number;
	limit: number;
	bars: number;
	reference?: string;
	template: Template;
};
type Row = Partial<Reading> & { asset: Asset; status: string; id: string };
type Log = {
	key: string;
	symbol: string;
	name: string;
	status: string;
	at: number;
	frame: string;
	source: string;
	rule: string;
};
type Snapshot = { plan: Plan; row: Row; data: RequestData; version: 2 };
type Saved = { version?: number; title: string; config: Plan };
const code = (x: Asset) => `${x.market}:${x.symbol}`;
function read<T>(name: string, fallback: T): T {
	try {
		return (
			JSON.parse(localStorage.getItem(`ql.scan.${name}`) ?? "null") ?? fallback
		);
	} catch {
		return fallback;
	}
}
function write(name: string, x: unknown) {
	localStorage.setItem(`ql.scan.${name}`, JSON.stringify(x));
}
function label(e: unknown) {
	return e instanceof Error ? e.message : String(e);
}
export default function Scanner({
	release,
	trade,
	validate,
}: {
	release?: Catalog;
	trade?: () => void;
	validate?: () => void;
}) {
	const [open, show] = useState(location.hash === "#scan");
	const [catalog, set] = useState<Catalog | undefined>(release),
		[error, warn] = useState("");
	useEffect(() => {
		if (!open || release) return;
		fetch("/api/scanner")
			.then((r) => r.json())
			.then(set)
			.catch(() => warn("本機掃描服務未啟動"));
	}, [open, release]);
	return (
		<>
			<button
				type="button"
				aria-label="市場掃描器"
				className="scanEntry"
				onClick={() => show(true)}
			>
				<Radar />
				<span>
					<b>市場掃描器</b>
					<small>先選條件，找出符合的商品</small>
				</span>
				<ArrowRight />
			</button>
			<Lab web={Boolean(release)} />
			{open &&
				createPortal(
					<div
						className="scanRoot"
						role="dialog"
						aria-label="市場掃描器"
						aria-modal="true"
					>
						<div className="scanWrap">
							<div className="scanHead">
								<Radar />
								<b>市場掃描器</b>
								<small>RESEARCH</small>
								<button
									type="button"
									onClick={() => show(false)}
									aria-label="關閉掃描器"
								>
									<X />
								</button>
							</div>
							{catalog ? (
								<Console
									catalog={catalog}
									validate={
										validate
											? () => {
													show(false);
													validate();
												}
											: undefined
									}
									web={!!release}
									trade={
										trade
											? () => {
													show(false);
													trade();
												}
											: undefined
									}
								/>
							) : (
								error || "讀取策略…"
							)}
						</div>
					</div>,
					document.body,
				)}
		</>
	);
}
function Console({
	catalog,
	web,
	trade,
	validate,
}: {
	catalog: Catalog;
	web: boolean;
	trade?: () => void;
	validate?: () => void;
}) {
	const [tab, setTab] = useState("市場雷達"),
		[totalPool, setPool] = useState(0),
		[sector, setSector] = useState(""),
		[reports, storeReports] = useState<Report[]>(() => read("performance", []));
	const limit = (v: Plan) => v.warnAt ?? 1;
	const [archive, storeArchive] = useState<{ key: string; title: string }[]>(
		() => read("archives2", []),
	);
	const [common] = useState(() => presets(catalog));
	const templates = [
		...common,
		...catalog.strategies,
		...(catalog.versions ?? []).map((v) => ({
			key: `v${v.id}`,
			program: v.spec.program,
			settings: v.spec,
		})),
	];
	const [p, config] = useState<Plan>({
		market: "CRYPTO",
		frame: "1h",
		scope: "top",
		symbols: "BTCUSDT, ETHUSDT",
		quote: "USDT",
		min: 0,
		limit: 12,
		bars: 300,
		template: common[0],
	});
	const [saved, save] = useState<Saved[]>(() => read("plans", [])),
		[watch, star] = useState<string[]>(() => read("stars", [])),
		[log, history] = useState<Log[]>(() => read("history", []));
	const [rows, results] = useState<Row[]>([]),
		[progress, count] = useState([0, 0]),
		[busy, loading] = useState(false),
		[msg, note] = useState(""),
		[error, warn] = useState(""),
		[filter, show] = useState(""),
		[sort, order] = useState("status"),
		[page, go] = useState(0),
		[interval, monitor] = useState(0),
		[alerts, notify] = useState<string[]>([]),
		[last, stamp] = useState(0);
	const [selected, select] = useState<{
			data: RequestData;
			row: Row;
			bt?: Reading;
		}>(),
		[consent, allow] = useState(false),
		[title, name] = useState("");
	const output = useRef<HTMLElement>(null);
	const ctl = useRef<AbortController | null>(null),
		engine = useRef(new Analyzer()),
		snap = useRef(new Map<string, RequestData>()),
		start = useRef<() => void>(() => {}),
		detail = useRef<HTMLDivElement>(null);
	const program = p.template.program;
	const peer = /"key":"(Beta|Correlation)"/.test(JSON.stringify(program));
	const benchmark = p.reference ?? p.template.settings?.reference ?? "BTCUSDT";
	useEffect(() => {
		if (selected) detail.current?.scrollIntoView({ block: "start" });
	}, [selected]);
	const optionsDisabled = busy || interval > 0;
	function change(update: Partial<Plan>) {
		const next = { ...p, ...update };
		if (next.market === "CRYPTO" && (update.template || update.frame)) {
			const prog = next.template.program;
			for (const rule of [prog.entry, prog.filters, prog.exit])
				if (rule) next.frame = minimum(rule, next.frame);
			if (update.template && !update.bars) {
				const needed = Math.max(
					...[prog.entry, prog.filters, prog.exit].map((x) =>
						x ? recommended(x, next.frame) : 0,
					),
				);
				next.bars = Math.max(
					next.bars,
					[300, 1000, 2000, 5000].find((x) => x >= needed) ?? 5000,
				);
			}
		}
		config(next);
		setSector("");
		setPool(0);
		results([]);
		select(undefined);
		count([0, 0]);
		go(0);
		show("");
		note("");
		warn("");
		notify([]);
		stamp(0);
	}
	function edit(update: Partial<Program>) {
		const next = { ...program, ...update };
		if (update.entry && p.template.key.startsWith("preset"))
			next.exit = { op: "not", children: [update.entry] };
		change({ template: { ...p.template, program: next } });
	}
	function cancel() {
		monitor(0);
		ctl.current?.abort();
		engine.current.close();
		note("已取消 · 保留本輪已完成結果");
	}
	useEffect(() => {
		const a = engine.current,
			old = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		return () => {
			document.body.style.overflow = old;
			ctl.current?.abort();
			a.close();
		};
	}, []);
	useEffect(() => {
		if (!interval) return;
		const id = setInterval(() => {
			if (!document.hidden && !ctl.current) start.current();
		}, interval * 60000);
		return () => clearInterval(id);
	}, [interval]);
	function persist(custom?: string) {
		const config = custom ? { ...p, scope: "custom", symbols: custom } : p;
		const titleText =
			(custom ? `${custom} · ` : "") + (title.trim() || program.name);
		const next = [{ version: 2, config, title: titleText }, ...saved].slice(
			0,
			50,
		);
		try {
			write("plans", next);
			save(next);
			name("");
			note("已儲存條件 · 可從我的掃描載入");
		} catch {
			warn("儲存空間不足");
		}
	}
	async function toggle(asset: Asset) {
		const k = code(asset),
			enabled = !watch.includes(k),
			next = enabled ? [...watch, k] : watch.filter((x) => x !== k);
		try {
			if (!web && asset.market === "CRYPTO") {
				const r = await fetch("/api/market/watch", {
					method: "POST",
					headers: {
						"X-QuantLab": "research",
						"Content-Type": "application/json",
					},
					body: JSON.stringify({ symbol: asset.symbol, enabled }),
				});
				if (!r.ok) throw Error("同步自選失敗");
			}
			write("stars", next);
			star(next);
		} catch (e) {
			warn(label(e));
		}
	}
	async function run() {
		if (ctl.current) return;
		const controller = new AbortController(),
			signal = controller.signal;
		ctl.current = controller;
		const t0 = performance.now();
		loading(true);
		warn("");
		results([]);
		count([0, 0]);
		note("核對商品與收盤時間…");
		notify([]);
		select(undefined);
		go(0);
		snap.current.clear();
		stamp(0);
		const records: Row[] = [],
			notifications: string[] = [];
		try {
			let cat = catalog;
			if (!web) cat = await (await fetch("/api/scanner", { signal })).json();
			if (
				p.market !== "CRYPTO" &&
				[program.entry, program.filters, program.exit].some(
					(r) => r && minimum(r, "1d") !== "1d",
				)
			)
				throw Error("股票只支援日線。請改用日線條件或切換到虛擬貨幣。");
			const selectedSymbols = [
				...new Set(
					p.symbols
						.toUpperCase()
						.split(/[\s,，]+/)
						.filter(Boolean),
				),
			];
			let pool = await universe(
				p.market,
				cat,
				p.scope === "custom" || p.scope === "watch" ? "" : p.quote,
				signal,
				note,
				web,
			);
			if (p.scope === "custom") {
				if (!selectedSymbols.length) throw Error("請輸入商品代號");
				pool = selectedSymbols.flatMap((symbol) => {
					const assets = pool.filter((x) => x.symbol === symbol);
					return assets.length
						? assets
						: [{ symbol, market: p.market, source: "unavailable" }];
				});
			}
			if (p.scope === "watch")
				pool = pool.filter(
					(x) =>
						watch.includes(code(x)) ||
						x.star ||
						(x.market === "CRYPTO" && cat.watch?.includes(x.symbol)),
				);
			if (p.market === "CRYPTO")
				pool = pool.filter(
					(x) => x.source === "unavailable" || (x.volume ?? 0) >= p.min,
				);
			const total = new Set(pool.map((a) => a.symbol)).size;
			setPool(total);
			if (p.scope === "top") pool = pool.slice(0, p.limit);
			if (!pool.length)
				throw Error(
					p.scope === "watch"
						? "尚無符合條件的自選"
						: "無可掃描商品，請檢查流動性或匯入日線",
				);
			count([0, pool.length]);
			let asof = Math.floor(Date.now() / 1000);
			if (p.market === "CRYPTO") {
				const clock = await publicData("time", signal, note, web);
				asof = Math.floor(clock.serverTime / 1000);
				if (Math.abs(Date.now() / 1000 - asof) > 30)
					throw Error("交易所時間與裝置相差過大，請校時");
			}
			let referenceRows: RequestData["referenceRows"];
			if (peer && p.market === "CRYPTO") {
				if (!/^[A-Z0-9]{3,40}$/.test(benchmark))
					throw Error("基準交易對格式無效");
				referenceRows = await candles(
					{ market: p.market, symbol: benchmark, source: "binance" },
					p.frame,
					p.bars,
					asof,
					signal,
					note,
					web,
				);
			}
			const logs = read<Log[]>("history", []),
				seen = read<
					Record<string, { on: boolean; at: number; near?: boolean }>
				>("seen", {});
			const signature = Array.from(
				new Uint8Array(
					await crypto.subtle.digest(
						"SHA-256",
						new TextEncoder().encode(
							JSON.stringify([
								p.frame,
								p.template,
								p.bars,
								limit(p),
								peer ? benchmark : "",
							]),
						),
					),
				),
			)
				.map((x) => x.toString(16).padStart(2, "0"))
				.join("");
			for (const [idx, asset] of pool.entries()) {
				signal.throwIfAborted();
				const id = `${code(asset)}:${asset.source}`;
				note(
					(web && !idx ? "首次將載入 Python 運算引擎 · " : "") +
						asset.symbol +
						" · 每批 10 檔",
				);
				let row: Row = { asset, id, status: "不相容" };
				try {
					if (asset.source === "unavailable") throw Error("範圍內無此商品");
					const bars = await candles(
						asset,
						p.frame,
						p.bars,
						asof,
						signal,
						note,
						web,
					);
					const data: RequestData = {
						...asset,
						frame: p.frame,
						scan: true,
						asof,
						program,
						rows: bars,
						referenceRows,
						settings: {
							cash: p.market === "TW" ? 5000000 : 10000,
							...p.template.settings,
							reference: peer ? benchmark : undefined,
						},
					};
					const result = await engine.current.run(data, web, signal);
					if (result.bars) {
						data.rows = result.bars;
						delete result.bars;
					}
					row = { ...result, asset, id };
					if (result.count) {
						if (asset.market !== "CRYPTO" && result.turnover < p.min)
							row.status = "已排除";
						if (
							asset.market === "CRYPTO" &&
							Date.now() / 1000 >= result.confirmed + seconds[p.frame]
						)
							row.status = "過期";
						if (
							row.status === "未符合" &&
							limit(p) > 0 &&
							row.proximity != null &&
							row.proximity <= limit(p)
						)
							row.status = "接近觸發";
						const key = `${signature}:${id}`;
						const previous = seen[key];
						if (
							series.indexOf(row.status) >= 0 &&
							series.indexOf(row.status) < 5 &&
							(!previous || previous.at < result.confirmed)
						) {
							if (previous?.on && !result.matched) row.status = "已失效";
							if (
								(result.matched &&
									(!previous?.on || row.status === "新觸發")) ||
								(row.status === "接近觸發" && !previous?.near) ||
								row.status === "已失效"
							) {
								const event = {
									key: `${key}:${result.confirmed}`,
									symbol: asset.symbol,
									source: asset.source,
									frame: p.frame,
									at: result.confirmed,
									status: row.status,
									name: program.name,
									rule: ruleText(program.entry),
								};
								logs.unshift(event);
								notifications.push(`${asset.symbol} ${row.status}`);
							}
							seen[key] = {
								near: row.status === "接近觸發",
								on: result.matched,
								at: result.confirmed,
							};
						}
						if (records.length < 50) snap.current.set(id, data);
						else await storage(`last:${id}`, data);
					}
				} catch (e) {
					signal.throwIfAborted();
					const reason = label(e);
					if (/限流|限額|運算引擎|逾時|服務暫時|載入失敗/.test(reason)) throw e;
					row.reason = reason;
					row.status = asset.source === "unavailable" ? "不相容" : "錯誤";
				}
				records.push(row);
				if (idx < 10 || idx % 10 === 9 || idx === pool.length - 1) {
					results([...records]);
					count([idx + 1, pool.length]);
					notify([...notifications]);
					history(logs.slice(0, 300));
					write("history", logs.slice(0, 300));
					write("seen", Object.fromEntries(Object.entries(seen).slice(-8000)));
				}
			}
			stamp(Date.now());
			note(
				`完成 · ${((performance.now() - t0) / 1000).toFixed(1)} 秒 · 範圍 ${total} 檔`,
			);
		} catch (e) {
			if (!signal.aborted) {
				warn(label(e));
				note("本輪未完成");
				monitor(0);
			}
			results([...records]);
			count((a) => [records.length, a[1]]);
		} finally {
			loading(false);
			ctl.current = null;
		}
	}
	start.current = run;
	useEffect(() => {
		if (!last || p.market !== "CRYPTO") return;
		const id = setInterval(() => {
			const now = Date.now() / 1000;
			results((old) =>
				old.map((x) =>
					x.confirmed &&
					series.indexOf(x.status) < 5 &&
					x.confirmed + seconds[p.frame] <= now
						? { ...x, status: "過期" }
						: x,
				),
			);
		}, 10000);
		return () => clearInterval(id);
	}, [last, p.frame, p.market]);
	async function open(row: Row, backtest = false) {
		if (ctl.current) return;
		monitor(0);
		warn("");
		const controller = new AbortController();
		ctl.current = controller;
		loading(true);
		try {
			const data =
				(row === selected?.row ? selected.data : undefined) ??
				snap.current.get(row.id) ??
				(await storage<RequestData>(`last:${row.id}`));
			if (
				!data ||
				data.asof !== row.updated ||
				data.frame !== p.frame ||
				JSON.stringify(data.program) !== JSON.stringify(program)
			)
				throw Error("快照已變更，請重新掃描");
			const bt = await engine.current.run(
				{ ...data, backtest, proof: true },
				web,
				controller.signal,
			);
			if (!bt || (backtest && !bt.stats) || bt.hash !== row.hash)
				throw Error(bt?.reason ?? "行情或策略版本不一致");
			if (bt.stats && bt.equity) {
				const report: Report = {
					hash: bt.hash,
					symbol: row.asset.symbol,
					market: p.market,
					frame: p.frame,
					name: program.name,
					rule:
						summary(program.entry) +
						(program.filters ? ` AND ${summary(program.filters)}` : ""),
					end: bt.confirmed,
					stats: bt.stats,
					equity: [bt.cash, ...bt.equity],
				};
				const next = [
					report,
					...reports.filter((x) => x.hash !== bt.hash),
				].slice(0, 30);
				storeReports(next);
				try {
					write("performance", next);
				} catch {
					warn("儲存空間不足，本次績效僅保留至關頁");
				}
			}
			select({ data, row, bt });
		} catch (e) {
			if (!controller.signal.aborted) warn(label(e));
		} finally {
			loading(false);
			ctl.current = null;
		}
	}
	const sorted = rows
		.filter((x) => !sector || (current(x) && groupOf(x.asset)[0] === sector))
		.filter(
			(x) =>
				!filter ||
				x.status === filter ||
				(current(x) && x.pulse === filter) ||
				(current(x) && filter === "已觸發" && x.matched) ||
				(filter === "符合" && series.indexOf(x.status) < 2),
		)
		.sort((a, b) =>
			sort === "near"
				? (a.proximity ?? Infinity) - (b.proximity ?? Infinity)
				: sort === "status"
					? series.indexOf(a.status) - series.indexOf(b.status)
					: sort === "symbol"
						? a.asset.symbol.localeCompare(b.asset.symbol)
						: Number(b[sort as "price"] ?? -Infinity) -
							Number(a[sort as "price"] ?? -Infinity),
		);
	async function retain() {
		if (!selected) return;
		const { row, data } = selected;
		const key = `scan2:${row.hash}:${data.asof}`;
		try {
			await storage<Snapshot>(key, { plan: p, row, data, version: 2 });
			const list = [
				{
					key,
					title: `${row.asset.symbol} · ${data.frame} · ${time(data.asof)}`,
				},
				...archive.filter((a) => a.key !== key),
			];
			write("archives2", list);
			storeArchive(list);
			note("已儲存快照");
		} catch {
			warn("快照儲存失敗，請確認網站儲存空間");
		}
	}
	async function replay(key: string) {
		try {
			const snap = await storage<Snapshot>(key);
			if (snap?.version !== 2) throw Error("找不到此快照");
			monitor(0);
			change(snap.plan);
			const { data, row } = snap;
			loading(true);
			const bt = await engine.current.run(
				{ ...data, proof: true },
				web,
				new AbortController().signal,
			);
			if (bt.hash !== row.hash) throw Error("快照版本不符");
			select({ data, row: { ...row, status: `歷史快照 · ${row.status}` }, bt });
		} catch (e) {
			warn(label(e));
		} finally {
			loading(false);
		}
	}
	const groups = [
		common,
		catalog.strategies,
		templates.slice(common.length + catalog.strategies.length),
	];
	return (
		<>
			<div className="rbNav">
				{["市場雷達", "策略觀察", "交易管理", "績效分析"].map((k) => (
					<button
						key={k}
						type="button"
						aria-pressed={tab === k}
						disabled={busy}
						onClick={() => {
							setTab(k);
							if (k === "交易管理" || k === "績效分析") monitor(0);
						}}
					>
						{k}
					</button>
				))}
			</div>
			{tab === "交易管理" && (
				<section className="scanCard">
					<h2>現貨交易管理</h2>
					<p>
						{web
							? "公開 Pages 僅供研究，不讀取帳戶。請在私人工作站開啟交易管理。"
							: "請在私人交易中心核對委託、持倉、手續費與風險上限。"}
					</p>
					{trade && (
						<button className="scanRun" type="button" onClick={trade}>
							開啟私人交易中心
						</button>
					)}
					<h3>保證金 · 不適用</h3>
					<p>
						現貨不借款。已使用、可用、初始及維持保證金均無有效資料。未提供期貨、融資與放空。
					</p>
				</section>
			)}
			{tab === "績效分析" && (
				<>
					{validate && (
						<div className="scanGrid">
							<button type="button" onClick={validate}>
								樣本外驗證
							</button>
							<button type="button" onClick={trade}>
								模擬與實盤帳本
							</button>
						</div>
					)}
					<Reports items={reports} />
				</>
			)}
			{tab === "策略觀察" && (
				<section className="scanCard">
					<h2>策略觀察</h2>
					<p>
						選擇已儲存條件，或在下方組合新規則。定期掃描只在前景運作，不會送單。
					</p>
					<div className="scanTags">
						{saved.map((v, i) => (
							<button
								key={JSON.stringify([v.title, i])}
								type="button"
								disabled={optionsDisabled}
								onClick={() => change(v.config)}
							>
								{v.title} · {v.config.frame}
							</button>
						))}
					</div>
					<button
						type="button"
						disabled={optionsDisabled}
						onClick={() => persist()}
					>
						儲存目前觀察
					</button>
					<small>
						　自選 {watch.length} 檔 · 最近訊號 {log.length} 筆
					</small>
					{log.slice(0, 3).map((x) => (
						<p key={x.key}>
							{x.symbol} · {x.status} · {time(x.at)}
						</p>
					))}
				</section>
			)}
			<div hidden={tab === "交易管理" || tab === "績效分析"}>
				<header className="rbTitle">
					<b>
						SCANNER 03 · RADAR　/　{markets[p.market]} · {p.frame}
					</b>
					<small>只用已收盤行情 · 不送單</small>
				</header>
				<div className="scanSplit">
					<div>
						<fieldset className="scanCard" disabled={optionsDisabled}>
							<div className="scanGrid">
								<label>
									市場
									<select
										value={p.market}
										onChange={(e) => {
											const market = e.target.value as Market;
											change({
												market,
												scope: market === "CRYPTO" ? "top" : "all",
												frame: market === "CRYPTO" ? "1h" : "1d",
												symbols: {
													CRYPTO: "BTCUSDT, ETHUSDT",
													TW: "2330, 0050",
													US: "IBM",
												}[market],
												min: 0,
											});
										}}
									>
										{Object.entries(markets).map(([k, v]) => (
											<option value={k} key={k}>
												{v}
											</option>
										))}
									</select>
								</label>
								<label>
									掃描週期
									<select
										disabled={p.market !== "CRYPTO"}
										value={p.frame}
										onChange={(e) => change({ frame: e.target.value })}
									>
										{Object.keys(seconds).map((k) => (
											<option key={k}>{k}</option>
										))}
									</select>
								</label>
							</div>
							<label>
								指標或策略 · 切換會取代目前組合
								<select
									value={p.template.key}
									onChange={(e) => {
										const template = templates.find(
											(x) => x.key === e.target.value,
										);
										if (template)
											change({
												template,
												frame:
													template.key === "preset6" && p.market === "CRYPTO"
														? "4h"
														: p.market === "CRYPTO"
															? template.key === "preset14" ||
																template.key === "preset15"
																? "15m"
																: (template.settings?.frame ?? p.frame)
															: "1d",
											});
									}}
								>
									{groups.map(
										(group, i) =>
											group.length > 0 && (
												<optgroup
													key={group[0].key}
													label={["常用條件", "策略範本", "我的策略"][i]}
												>
													{group.map((x) => (
														<option key={x.key} value={x.key}>
															{x.program.name}
															{i === 2 ? ` · ${x.key}` : ""}
														</option>
													))}
												</optgroup>
											),
									)}
								</select>
							</label>
							{peer && (
								<label>
									基準交易對（限現貨）
									<input
										value={benchmark}
										onChange={(e) =>
											change({ reference: e.target.value.toUpperCase() })
										}
									/>
								</label>
							)}
							<div className="scanRule">
								{summary(program.entry)}
								{program.filters && ` AND ${summary(program.filters)}`}
							</div>
							<Builder
								all={catalog.meta}
								frame={p.frame}
								stock={p.market !== "CRYPTO"}
								templates={templates}
								value={program.entry}
								put={(entry) => edit({ entry })}
							>
								{program.filters && (
									<details>
										<summary>策略過濾</summary>
										<Builder
											all={catalog.meta}
											stock={p.market !== "CRYPTO"}
											templates={templates}
											frame={p.frame}
											value={program.filters}
											put={(filters) => edit({ filters })}
										/>
									</details>
								)}
								{p.template.key.startsWith("preset") ? (
									<p>常用條件不成立時出場，資料不足時不判定。</p>
								) : (
									<details>
										<summary>出場條件</summary>
										<Builder
											all={catalog.meta}
											stock={p.market !== "CRYPTO"}
											templates={templates}
											frame={p.frame}
											value={program.exit}
											put={(exit) => edit({ exit })}
										/>
									</details>
								)}
							</Builder>
							<label>
								預警距離 · % 或振盪指標點數
								<select
									value={limit(p)}
									onChange={(e) => change({ warnAt: Number(e.target.value) })}
								>
									{[0, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10].map((x) => (
										<option key={x} value={x}>
											{x ? `${x} 以內` : "關閉"}
										</option>
									))}
								</select>
							</label>
							<label>
								商品範圍
								<select
									value={p.scope}
									onChange={(e) => change({ scope: e.target.value })}
								>
									{p.market === "CRYPTO" && (
										<option value="top">
											成交額前 {p.limit} 檔 · {p.quote || "全部報價幣"}
										</option>
									)}
									<option value="all">
										全部可取得商品 {p.market === "CRYPTO" && p.quote}
									</option>
									<option value="watch">我的自選</option>
									<option value="custom">自訂商品</option>
								</select>
							</label>
							{p.scope === "custom" && (
								<label>
									商品代號（逗號分隔）
									<input
										value={p.symbols}
										onChange={(e) => change({ symbols: e.target.value })}
									/>
								</label>
							)}
							{p.market !== "CRYPTO" && (
								<details open>
									<summary>授權日線 · 匯入或更新</summary>
									<p>
										{web
											? "使用本裝置 CSV。"
											: "讀取本機股票主檔中的日線，亦可匯入 CSV。"}
										日期使用 2024–2026 交易日，原價、股數，類別 stock 或
										ETF。相同日期更新快取。
									</p>
									<code>symbol,date,open,high,low,close,volume,asset</code>
									<small>
										可再附加 ,industry,source（產業、https 來源網址）。
									</small>
									<label>
										<input
											type="checkbox"
											checked={consent}
											onChange={(e) => allow(e.target.checked)}
										/>{" "}
										我有權在此研究使用這些行情
									</label>
									<input
										type="file"
										accept=".csv,text/csv"
										disabled={!consent}
										aria-label="匯入股票日線"
										onChange={async (e) => {
											const file = e.target.files?.[0];
											if (!file) return;
											try {
												if (file.size > 12000000) throw Error("CSV 限 12 MB");
												const n = await csv(await file.text(), p.market);
												change({});
												note(`已更新 ${n} 檔日線`);
											} catch (err) {
												warn(label(err));
											}
										}}
									/>
									<p>
										資料缺少公司行為時，只供價格研究。台股以新台幣、美股以美元各自計算。
									</p>
								</details>
							)}
							<details>
								<summary>流動性與資料範圍</summary>
								{p.market === "CRYPTO" && (
									<>
										{(p.scope === "top" || p.scope === "all") && (
											<label>
												報價幣
												<select
													value={p.quote}
													onChange={(e) => change({ quote: e.target.value })}
												>
													{["USDT", "USDC", "BTC", "ETH", "BNB", ""].map(
														(k) => (
															<option key={k} value={k}>
																{k || "全部 · 不折算幣別"}
															</option>
														),
													)}
												</select>
											</label>
										)}
										{p.scope === "top" && (
											<label>
												成交額前幾檔
												<input
													type="number"
													min="1"
													max="500"
													value={p.limit}
													onChange={(e) =>
														change({
															limit: Math.min(
																500,
																Math.max(1, Math.floor(+e.target.value)),
															),
														})
													}
												/>
											</label>
										)}
										<label>
											歷史根數
											<select
												value={p.bars}
												onChange={(e) => change({ bars: +e.target.value })}
											>
												{[300, 1000, 2000, 5000].map((k) => (
													<option key={k}>{k}</option>
												))}
											</select>
										</label>
									</>
								)}
								<label>
									最低成交額 ·{" "}
									{p.market === "CRYPTO" ? "24h 原報價幣" : "最近收盤價 × 股數"}
									<input
										value={p.min}
										type="number"
										min="0"
										onChange={(e) =>
											change({ min: Math.max(0, +e.target.value) })
										}
									/>
								</label>
							</details>
							<details>
								<summary>我的掃描 · {saved.length}</summary>
								{archive.length > 0 && (
									<details>
										<summary>已儲存行情快照 · {archive.length}</summary>
										{archive.map((x) => (
											<button
												type="button"
												key={x.key}
												onClick={() => replay(x.key)}
											>
												{x.title}
											</button>
										))}
									</details>
								)}
								<label>
									條件名稱
									<input
										value={title}
										maxLength={48}
										placeholder={program.name}
										onChange={(e) => name(e.target.value)}
									/>
								</label>
								<button type="button" onClick={() => persist()}>
									儲存條件
								</button>
								{saved.map((x, i) => (
									<div
										className="scanLine"
										key={JSON.stringify([x.title, x.config, saved.length - i])}
									>
										<button type="button" onClick={() => change(x.config)}>
											{x.title} · {x.config.frame}
										</button>
										<button
											type="button"
											onClick={() => {
												const n = saved.filter((y) => y !== x);
												write("plans", n);
												save(n);
											}}
										>
											移除
										</button>
									</div>
								))}
							</details>
						</fieldset>
						<div className="scanActions">
							{busy ? (
								<button type="button" onClick={cancel}>
									取消掃描
								</button>
							) : (
								<button
									type="button"
									className="scanRun"
									onClick={() => {
										run();
										if (window.innerWidth < 760)
											output.current?.scrollIntoView({ block: "start" });
									}}
								>
									<Radar /> {rows.length ? "重新掃描" : "開始掃描"}
								</button>
							)}
							{interval ? (
								<button type="button" onClick={() => monitor(0)}>
									停止監控
								</button>
							) : (
								<select
									aria-label="定期掃描"
									value={interval}
									disabled={busy}
									onChange={(e) => {
										monitor(+e.target.value);
										if (+e.target.value) run();
									}}
								>
									<option value="0">手動更新</option>
									{[1, 5, 15, 60].map((x) => (
										<option key={x} value={x}>
											每 {x} 分鐘
										</option>
									))}
								</select>
							)}
						</div>
						<small>
							{interval ? "監控中 · " : ""}
							僅限掃描頁開啟且在前景，關閉或查看結果即暫停監控。
							{p.market === "CRYPTO"
								? "Binance 現貨近 24h 有成交的英數交易對。不同報價幣成交額無法直接比較。"
								: "只掃描已備妥的日線，未自動取得新報價。"}
						</small>
					</div>
					<div>
						<section ref={output} className="scanCard">
							<div className="scanLine">
								<h2>掃描結果</h2>
								<b>
									{progress[0]} / {progress[1]}
								</b>
							</div>
							{busy && <progress max={progress[1] || 1} value={progress[0]} />}
							<div role="status">{msg}</div>
							{error && <p role="alert">{error}</p>}
							{alerts.length > 0 && (
								<div className="scanNotice" role="alert">
									<Radio size={16} /> 本輪提醒 {alerts.length} 筆 ·{" "}
									{alerts.slice(0, 4).join("、")}
								</div>
							)}
							{last > 0 && (
								<small>
									掃描完成 {time(last / 1000)} · 各檔以最後確認時間為準
								</small>
							)}
							{!rows.length && !busy && (
								<div className="scanEmpty">
									<Radar size={54} />
									<b>等待第一輪掃描</b>
									<p>
										選好市場、週期和條件後，按「開始掃描」。
										<br />
										只使用收盤資料，行情可能延遲。
									</p>
								</div>
							)}
							{!!rows.length && (
								<>
									<Board
										rows={rows}
										total={totalPool}
										pick={(v) => {
											setSector(v);
											show("");
											go(0);
										}}
										group={sector}
										choose={(v) => {
											show(v);
											go(0);
										}}
										filter={filter}
									/>
									{sector && (
										<button
											type="button"
											onClick={() => {
												setSector("");
												go(0);
											}}
										>
											{sector} · 清除族群 ×
										</button>
									)}
									<div className="scanTags">
										{series.map((k) => {
											const n = rows.filter((r) => r.status === k).length;
											return (
												n > 0 && (
													<button
														type="button"
														key={k}
														aria-pressed={filter === k}
														onClick={() => {
															show(filter === k ? "" : k);
															go(0);
														}}
													>
														{k} {n}
													</button>
												)
											);
										})}
									</div>
									<div className="scanGrid">
										<select
											aria-label="狀態篩選"
											value={filter}
											onChange={(e) => {
												show(e.target.value);
												go(0);
											}}
										>
											<option value="">全部結果</option>
											{["符合", "多頭", "空頭", "已觸發", ...series].map(
												(k) => (
													<option key={k}>{k}</option>
												),
											)}
										</select>
										<select
											aria-label="排序"
											value={sort}
											onChange={(e) => {
												order(e.target.value);
												go(0);
											}}
										>
											{Object.entries({
												status: "訊號優先",
												near: "距離由近到遠",
												symbol: "代號 A–Z",
												price: "價格高至低",
												change: "漲幅高至低",
												value: "指標高至低",
												confirmed: "確認時間最新",
											}).map(([k, v]) => (
												<option value={k} key={k}>
													{v}
												</option>
											))}
										</select>
									</div>
									<small>
										變動採前一根收盤比較。接近度依預警距離換算，非成功機率。MACD
										以收盤價為分母。訊號是進場條件，出場優先。過期行情不觸發提醒。
									</small>
									{sorted.slice(page * 10, page * 10 + 10).map((r) => (
										<div className="scanRow" key={r.id}>
											<div className="scanLine">
												<b>
													{r.asset.symbol} {r.asset.name}
												</b>
												<span data-match={r.matched && r.status !== "過期"}>
													{r.status}
												</span>
												<button
													type="button"
													aria-label={`自選 ${r.asset.symbol}`}
													aria-pressed={watch.includes(code(r.asset))}
													onClick={() => toggle(r.asset)}
												>
													<Star size={17} />
												</button>
											</div>
											{r.reason ? (
												<p>
													{r.status === "不相容" ? "條件不支援 · " : ""}
													{r.reason}
												</p>
											) : (
												<>
													<div className="scanLine">
														<strong>{num(r.price)}</strong>
														<span
															className={
																Number(r.change) >= 0 ? "positive" : "negative"
															}
														>
															{pct(Number(r.change))}
														</span>
														<small>
															{humanLine(r.checks?.[0]?.rule ?? "")
																.split(" ")[0]
																.replace(/^(PA|K棒)\.([^()]+).*/, "$2")}{" "}
															· {num(r.value)}
														</small>
													</div>
													<Distance row={r} limit={limit(p)} />
													<div className="scChips">
														{r.checks?.map((c, i) => (
															<span
																key={JSON.stringify([i, c.rule])}
																data-match={c.met === true}
															>
																{i + 1} · {c.frame}{" "}
																{humanLine(c.rule).match(
																	/壓力線|支撐線|趨勢線/,
																)?.[0] ??
																	humanLine(c.rule)
																		.split(/[(@ ]/)[0]
																		.replace("K棒.", "")}{" "}
																{c.met == null
																	? "資料不足"
																	: c.met
																		? "成立"
																		: "未成立"}
															</span>
														))}
													</div>
													<small>
														{r.asset.source} · {p.frame} · 收盤確認{" "}
														{time(Number(r.confirmed))}
														<br />
														最近符合 {time(Number(r.trigger))} · 核對{" "}
														{time(Number(r.updated))}
													</small>
													<div className="scanLine">
														<button
															type="button"
															disabled={busy}
															onClick={() => open(r)}
														>
															K 線與證據
														</button>
														<button
															type="button"
															disabled={busy}
															onClick={() => open(r, true)}
														>
															一鍵回測
														</button>
														<button
															type="button"
															disabled={busy}
															onClick={() => {
																change({
																	symbols: r.asset.symbol,
																	scope: "custom",
																});
																persist(r.asset.symbol);
																monitor(5);
															}}
														>
															監控
														</button>
													</div>
												</>
											)}
										</div>
									))}
									{!sorted.length && <p>此狀態沒有結果。</p>}
									{sorted.length > 10 && (
										<div className="scanLine">
											<button
												type="button"
												disabled={!page}
												onClick={() => go(page - 1)}
											>
												上一頁
											</button>
											{page + 1} / {Math.ceil(sorted.length / 10)}
											<button
												type="button"
												disabled={(page + 1) * 10 >= sorted.length}
												onClick={() => go(page + 1)}
											>
												下一頁
											</button>
										</div>
									)}
								</>
							)}
						</section>
						{selected && (
							<section ref={detail} className="scanCard">
								<div className="scanLine">
									<h2>
										{selected.row.asset.symbol} · {p.frame}
									</h2>
									<button type="button" onClick={() => select(undefined)}>
										收合
									</button>
								</div>
								<p>
									{program.name} · {selected.row.count} 根 ·{" "}
									{selected.row.status}
								</p>
								{selected.bt?.stats && (
									<div className="scanRule">
										<b>事件式回測 · {num(selected.bt.cash)} 起始資金</b>
										<div className="scanGrid">
											<span>淨報酬 {pct(selected.bt.stats.total)}</span>
											<span>
												最大回撤{" "}
												{selected.bt.stats.drawdown == null
													? "N/A"
													: pct(selected.bt.stats.drawdown)}
											</span>
											<span>完成交易 {selected.bt.stats.trades} 筆</span>
											<span>費用 {num(selected.bt.stats.fees)}</span>
										</div>
										<small>
											可至「績效分析」查看淨值曲線。僅本次掃描區間，初期含暖機。歷史結果不保證未來收益。
										</small>
									</div>
								)}
								{selected.bt && (
									<Evidence key={selected.row.hash} read={selected.bt} />
								)}
								{!selected.bt?.stats && (
									<button
										type="button"
										disabled={busy}
										onClick={() => open(selected.row, true)}
									>
										回測此快照
									</button>
								)}
								<button type="button" onClick={retain}>
									{archive.some(
										(x) =>
											x.key ===
											`scan2:${selected.row.hash}:${selected.data.asof}`,
									)
										? "快照已儲存"
										: "儲存條件與行情快照"}
								</button>
								{selected.row.events?.map((x) => (
									<p key={x.pattern_id}>
										{names[x.kind] ?? x.kind} · 確認 {time(x.confirmed_at)} ·{" "}
										{x.invalidated_at
											? `已失效 ${time(x.invalidated_at)}`
											: x.persistent
												? "有效"
												: "單根事件"}{" "}
										· {x.invalidation_rule}
									</p>
								))}
								<details>
									<summary>版本與條件</summary>
									<small>
										{p.template.key} · {selected.row.asset.source} ·{" "}
										{selected.row.hash} · {time(selected.data.asof)}
									</small>
									<pre>{JSON.stringify(program, null, 2)}</pre>
								</details>
							</section>
						)}
						<details className="scanCard">
							<summary>訊號歷史 · {log.length}</summary>
							<small>同商品、條件及確認時間只提醒一次，保留最近 300 筆。</small>
							{log.map((x) => (
								<p key={x.key}>
									{x.symbol} · {x.frame} · {x.name} · {x.status}
									<br />
									{x.source} · {time(x.at)}
									<br />
									{x.rule}
								</p>
							))}
						</details>
					</div>
				</div>
			</div>
		</>
	);
}
