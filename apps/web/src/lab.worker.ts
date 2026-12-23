import {
	type Plan,
	type Tape,
	prepare,
	simulate,
	names,
	hour,
	warmup,
	windowOf,
} from "./cross";
const progress = (status: string) => postMessage({ status });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function request(url: string) {
	const cache =
		typeof caches === "undefined"
			? null
			: await caches.open("lab-public-hour-v1").catch(() => null);
	const hit = await cache?.match(url);
	if (hit) return hit.json();
	for (let i = 0; i < 3; i++) {
		await wait(275);
		const r = await fetch(url, {
			credentials: "omit",
			signal: AbortSignal.timeout(25000),
		});
		if (r.ok) {
			const data = await r.json();
			if (data.length)
				await cache?.put(url, Response.json(data)).catch(() => null);
			return data;
		}
		if (r.status === 429 || r.status === 418)
			throw Error("交易所限流，請稍後續跑");
		if (r.status === 400) return [];
		if (r.status < 500) throw Error("行情端點 HTTP " + r.status);
		await wait(1000 * (i + 1));
	}
	throw Error("行情服務逾時");
}
async function load(p: Plan, compare: boolean) {
	const { a, b } = windowOf(p);
	const syms = [
		...new Set(
			p.symbols
				.trim()
				.toUpperCase()
				.split(/[\s,，]+/)
				.map((s) => (s.endsWith("USDT") ? s : s + "USDT")),
		),
	];
	if (!syms.length || !syms.every((s) => /^[A-Z0-9]{1,30}USDT$/.test(s)))
		throw Error("請輸入 USDT 商品代號");
	if (syms.length * (b + 2 - a + warmup(p)) > 350000)
		throw Error("超過手機預算，請分期或使用離線工具");
	const data: Tape = {};
	const spot = compare || ["hold", "dca", "carry"].includes(p.kind);
	type Row = [number, string, string, string, string, string, number, string];
	type Rate = { fundingTime: number; fundingRate: string };
	for (const [i, s] of syms.entries()) {
		const rows: Tape[string] = [];
		data[s] = rows;
		for (let t = a - warmup(p); t <= b + 1; t += 960) {
			progress(
				`下載 ${i + 1} / ${syms.length} · ${s} · ${new Date(t * hour).toISOString().slice(0, 10)}`,
			);
			const q =
				"?symbol=" +
				s +
				"&startTime=" +
				t * hour +
				"&endTime=" +
				(Math.min(t + 960, b + 2) * hour - 1) +
				"&limit=1000";
			const api = "https://fapi.binance.com/fapi/v1/";
			const bars: Row[] = await request(api + "klines" + q + "&interval=1h");
			if (!bars.length) continue;
			const marks: Row[] = await request(
				api + "markPriceKlines" + q + "&interval=1h",
			);
			const rates: Rate[] = await request(api + "fundingRate" + q);
			const cash: Row[] = spot
				? await request(
						"https://data-api.binance.vision/api/v3/klines" +
							q +
							"&interval=1h",
					)
				: [];
			const m = new Map(marks.map((r) => [r[0], r])),
				c = new Map(cash.map((r) => [r[0], +r[1]]));
			const f = new Map(
				rates.map((r) => [Math.floor(r.fundingTime / hour), +r.fundingRate]),
			);
			let last = NaN;
			for (const r of bars) {
				const h = r[0] / hour,
					v = m.get(r[0]);
				if (v && h >= t && h < Math.min(t + 960, b + 2))
					rows.push([
						h,
						+r[1],
						+r[4],
						+r[7],
						+v[1],
						+v[2],
						+v[3],
						+v[4],
						f.get(h) ?? null,
						f.has(h) ? ([1, 2, 4, 8].includes(h - last) ? h - last : 8) : null,
						c.get(r[0]) ?? null,
					]);
				if (f.has(h)) last = h;
			}
		}
	}
	return data;
}
self.onmessage = async ({
	data,
}: {
	data: { p: Plan; file?: File; compare: boolean };
}) => {
	try {
		const { p, file, compare } = data;
		windowOf(p);
		const tape: Tape = file
			? JSON.parse(await file.text())
			: await load(p, compare);
		const db = prepare(tape);
		const report = simulate(db, p);
		const list = [];
		if (compare)
			for (const kind of Object.keys(names) as Plan["kind"][]) {
				progress("比較 · " + names[kind]);
				try {
					const r = kind === p.kind ? report : simulate(db, { ...p, kind });
					list.push({ kind, net: r.net, dd: r.dd, trades: r.trades });
				} catch (e) {
					list.push({ kind, error: String(e) });
				}
			}
		postMessage({
			report,
			list,
			source: file?.name ?? "Binance 公開 API",
			coverage: [...db].map(([s, m]) => [s, m.size]),
		});
	} catch (e) {
		postMessage({
			error: String(e) + "。請核對日期、來源或改匯入本機行情包。",
		});
	}
};
