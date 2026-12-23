import type { Program } from "./RuleEditor";
import type { Meta } from "./chartApi";
export const seconds: Record<string, number> = {
	"1m": 60,
	"5m": 300,
	"15m": 900,
	"1h": 3600,
	"4h": 14400,
	"1d": 86400,
};
export type Bar = [number, string, string, string, string, string];
export type Market = "CRYPTO" | "TW" | "US";
export type Asset = {
	symbol: string;
	market: Market;
	source: string;
	name?: string;
	version?: number;
	asset?: string;
	industry?: string;
	industrySource?: string;
	star?: boolean;
	volume?: number;
};
export type Setting = {
	cash: number;
	program: Program;
	frame: string;
	source: string;
	reference?: string;
};
export type Template = { key: string; program: Program; settings?: Setting };
export type Catalog = {
	meta: Meta[];
	strategies: Template[];
	versions?: { id: number; spec: Setting }[];
	stocks?: Asset[];
	watch?: string[];
};
export type RequestData = Asset & {
	frame: string;
	asof: number;
	program: Program;
	rows: Bar[];
	settings: Partial<Setting>;
	scan: true;
	referenceRows?: Bar[];
	backtest?: boolean;
	proof?: boolean;
};
export type Performance = {
	trades: number;
	net: number;
	winRate: number | null;
	drawdown: number | null;
	payoff: number | null;
	equity: number[];
};
export type Reading = {
	pulse?: string | null;
	volumeChange?: number | null;
	proximity?: number | null;
	equity?: number[];

	panels: Panel[];
	status: string;
	reason?: string;
	confirmed: number;
	trigger: number;
	updated: number;
	price: number;
	change: number;
	value: number | null;
	matched: boolean;
	hash: string;
	start: number;
	end: number;
	count: number;
	hits: number[];
	turnover: number;
	bars?: Bar[];
	cash: number;
	checks: {
		frame: string;
		rule: string;
		left: number | null;
		right: number | null;
		met: boolean | null;
		target: number | null;
		gap: number | null;
		unit: string;
		op: string;
		high: number | null;
		duration: number;
		timing: string;
	}[];
	events: {
		pattern_id: string;
		interval: number;
		metrics: Record<string, number>;
		persistent: boolean;
		kind: string;
		formed_at: number;
		confirmed_at: number;
		invalidated_at?: number;
		invalidation_rule: string;
		evidence_points: { time: number; price: number }[];
	}[];
	stats?: Omit<Performance, "equity"> & { total: number; fees: number };
};
const cacheName = "QuantLab.scan.1";
let db: Promise<IDBDatabase> | undefined;
export async function storage<T>(
	key: string,
	value?: T,
): Promise<T | undefined> {
	db ??= new Promise<IDBDatabase>((resolve, reject) => {
		const r = indexedDB.open(cacheName, 1);
		r.onupgradeneeded = () => r.result.createObjectStore("cache");
		r.onsuccess = () => resolve(r.result);
		r.onerror = () => reject(Error("無法開啟行情快取"));
	});
	const conn = await db;
	return new Promise((resolve, reject) => {
		const tx = conn.transaction(
				"cache",
				value === undefined ? "readonly" : "readwrite",
			),
			s = tx.objectStore("cache");
		const req = value === undefined ? s.get(key) : s.put(value, key);
		tx.oncomplete = () => resolve(value === undefined ? req.result : value);
		tx.onabort = () => reject(Error("裝置空間不足，請清理網站資料"));
	});
}
export async function csv(text: string, market: Market) {
	const lines = text
		.replace(/^\uFEFF/, "")
		.trim()
		.split(/\r?\n/);
	const header = lines.shift()?.toLowerCase(),
		expected = "symbol,date,open,high,low,close,volume,asset";
	if (header !== expected && header !== expected + ",industry,source")
		throw Error("請使用指定 CSV 欄位");
	const groups = new Map<
		string,
		{ asset: string; industry?: string; industrySource?: string; rows: Bar[] }
	>();
	for (const line of lines) {
		const [symbol, date, o, h, l, c, v, asset, ...extra] = line
			.split(",")
			.map((x) => x.trim());
		const [industry, industrySource] = extra;
		if (
			header !== expected &&
			(extra.length !== 2 ||
				!industry ||
				industry.length > 32 ||
				!/^https:\/\/[^\s]{3,180}$/.test(industrySource))
		)
			throw Error("請提供產業及 https 來源網址");
		const t = Date.parse(date) / 1000;
		if (
			!/^[A-Z0-9.-]{1,20}$/.test(symbol) ||
			!/^202[456]-\d\d-\d\d$/.test(date) ||
			!Number.isFinite(t) ||
			new Date(t * 1000).toISOString().slice(0, 10) !== date ||
			!["stock", "ETF"].includes(asset) ||
			(header === expected && extra.length > 0) ||
			[o, h, l, c, v].some((x) => !x || !Number.isFinite(+x)) ||
			+v < 0 ||
			+l <= 0 ||
			+l > Math.min(+o, +c) ||
			+h < Math.max(+o, +c)
		)
			throw Error("CSV 日期、商品或價格異常");
		const group = groups.get(symbol) ?? {
			asset,
			industry,
			industrySource,
			rows: [] as Bar[],
		};
		if (
			group.industry !== industry ||
			group.industrySource !== industrySource ||
			group.asset !== asset ||
			group.rows.length >= 5000
		)
			throw Error("商品類別混用或超過容量");
		group.rows.push([t, o, h, l, c, v]);
		groups.set(symbol, group);
	}
	if (!groups.size) throw Error("無日線");
	const key = `imports:${market}`,
		list = (await storage<Asset[]>(key)) ?? [];
	for (const [symbol, g] of groups) {
		const id = `${market}:${symbol}`;
		const rows = new Map(
			((await storage<Bar[]>(id)) ?? []).map((b) => [b[0], b]),
		);
		if (
			new Set(g.rows.map((b) => b[0])).size !== g.rows.length ||
			list.some((x) => x.symbol === symbol && x.asset !== g.asset)
		)
			throw Error("重複日期或股票類別變動");
		for (const b of g.rows) rows.set(b[0], b);
		await storage(
			id,
			[...rows.values()].sort((a, b) => a[0] - b[0]),
		);
		const found = list.find((x) => x.symbol === symbol);
		const updated = {
			symbol,
			market,
			asset: g.asset,
			industry: g.industry,
			industrySource: g.industrySource,
			source: "eq-file",
		};
		if (found) Object.assign(found, updated);
		else list.push(updated);
	}
	await storage(key, list);
	return groups.size;
}
let next = 0;
export async function publicData(
	path: string,
	signal: AbortSignal,
	note: (m: string) => void,
	web: boolean,
) {
	for (let i = 0; i < 3; i++) {
		const start = Math.max(next, Date.now());
		next = start + 350;
		if (start - Date.now() > 65000) throw Error("交易所限流，請稍後再試");
		await new Promise<void>((resolve, reject) => {
			const cancel = () => {
				clearTimeout(id);
				reject(Error("已取消"));
			};
			const id = setTimeout(
				() => {
					signal.removeEventListener("abort", cancel);
					resolve();
				},
				Math.max(0, start - Date.now()),
			);
			signal.addEventListener("abort", cancel, { once: true });
			if (signal.aborted) cancel();
		});
		let r: Response;
		try {
			r = await fetch(
				(web
					? "https://data-api.binance.vision/api/v3/"
					: "/api/scanner/quotes/") + path,
				{
					signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
					cache: "no-store",
					credentials: "omit",
				},
			);
		} catch {
			signal.throwIfAborted();
			if (i === 2) throw Error("行情連線失敗，請檢查網路或區域限制");
			next = Date.now() + 1500 * (i + 1);
			continue;
		}
		if (r.ok) return r.json();
		if (r.status === 418 || r.status === 429 || r.status >= 500) {
			const delay = Math.max(
				Number(r.headers.get("Retry-After")) || 0,
				r.status === 418 ? 120 : r.status === 429 ? 60 : 2 ** (i + 1),
			);
			next = Math.max(next, Date.now() + delay * 1000);
			note(`服務繁忙 · 等待 ${delay} 秒`);
			continue;
		}
		throw Error(`行情無法取得 HTTP ${r.status}`);
	}
	throw Error("超出限額或服務暫時無法使用");
}
export async function universe(
	market: Market,
	catalog: Catalog,
	quote: string,
	signal: AbortSignal,
	note: (m: string) => void,
	web: boolean,
): Promise<Asset[]> {
	if (market !== "CRYPTO")
		return [
			...(catalog.stocks ?? []).filter((x) => x.market === market),
			...((await storage<Asset[]>(`imports:${market}`)) ?? []),
		];
	const rows: { symbol: string; quoteVolume: string; count: number }[] =
		await publicData("ticker/24hr?type=MINI", signal, note, web);
	return rows
		.filter(
			(r) =>
				r.count > 0 &&
				+r.quoteVolume > 0 &&
				r.symbol.endsWith(quote) &&
				/^[A-Z0-9]{3,40}$/.test(r.symbol),
		)
		.map((r) => ({
			market,
			symbol: r.symbol,
			source: "binance",
			volume: +r.quoteVolume,
		}))
		.sort((a, b) => b.volume - a.volume);
}
export async function candles(
	a: Asset,
	frame: string,
	n: number,
	asof: number,
	signal: AbortSignal,
	note: (m: string) => void,
	web: boolean,
) {
	if (a.version) return [];
	if (a.market !== "CRYPTO")
		return (await storage<Bar[]>(`${a.market}:${a.symbol}`)) ?? [];
	const key = `spot:${a.symbol}:${frame}`,
		step = seconds[frame],
		end = Math.floor(asof / step) * step;
	let rows = ((await storage<Bar[]>(key)) ?? []).filter(
		(x) => x[0] >= end - step * n && x[0] < end,
	);
	if (rows.length && rows[0][0] !== end - step * n) rows = [];
	for (
		let t = (rows.at(-1)?.[0] ?? end - step * (n + 1)) + step;
		t < end;
		t += 1000 * step
	) {
		const stop = Math.min(end, t + 1000 * step);
		const data: Bar[] = await publicData(
			"klines?" +
				new URLSearchParams({
					symbol: a.symbol,
					interval: frame,
					startTime: String(t * 1000),
					endTime: String(stop * 1000 - 1),
					limit: "1000",
				}),
			signal,
			note,
			web,
		);
		for (const [ms, o, h, l, c, v] of data) {
			if (ms / 1000 >= stop || ms / 1000 < t || ms % (step * 1000))
				throw Error("時間戳不符");
			rows.push([ms / 1000, o, h, l, c, v]);
		}
	}
	if (rows.length && rows.every((b, i) => !i || b[0] - rows[i - 1][0] === step))
		await storage(key, rows);
	return rows;
}
export class Analyzer {
	worker?: Worker;
	close() {
		this.worker?.terminate();
		this.worker = undefined;
	}
	async run(
		data: RequestData,
		web: boolean,
		signal: AbortSignal,
	): Promise<Reading> {
		signal.throwIfAborted();
		if (!web) {
			const r = await fetch("/api/scanner", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-QuantLab": "research",
				},
				body: JSON.stringify(data),
				signal,
			});
			if (!r.ok) throw Error("工作站無法計算，請確認資料版本");
			return r.json();
		}
		this.worker ??= new Worker("./compute.js");
		const worker = this.worker;
		return new Promise((resolve, reject) => {
			const fail = (msg: string) => {
				cleanup();
				this.close();
				reject(Error(msg));
			};
			const cancel = () => fail("已取消");
			const timer = setTimeout(
				() => fail("載入或計算逾時，請確認網路"),
				120000,
			);
			function cleanup() {
				clearTimeout(timer);
				signal.removeEventListener("abort", cancel);
			}
			signal.addEventListener("abort", cancel, { once: true });
			worker.onmessage = ({ data: x }) => {
				if (x.error) return fail(x.error);
				cleanup();
				resolve(x.result);
			};
			worker.onerror = () => fail("瀏覽器運算引擎載入失敗");
			worker.postMessage(data);
		});
	}
}
export type Panel = {
	kind?: string;
	candle?: string;
	decision?: number;
	frame: string;
	bars: number[][];
	lines: {
		key: string;
		name: string;
		col: string;
		overlay: boolean;
		values: (number | null)[];
	}[];
	marks: number[];
	size: number;
	at: number | null;
	latest: number | null;
	prior: (number | null)[] | null;
	pair: (number | null)[] | null;
	op: string;
	threshold: number | null;
	high: number | null;
};
