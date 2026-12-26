import {
	singleRank,
	type Plan,
	type Proof,
	type Native,
	leaves,
	spanFor,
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
async function load(p: Plan, compare: boolean, proof: Proof) {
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
		if (singleRank(p.kind) && !p.tree)
			proof[s] = { "1h": { rows: [], cols: {} } };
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
				if (proof[s] && h >= t && h < Math.min(t + 960, b + 2))
					proof[s]["1h"].rows.push([
						r[0] / 1000,
						+r[1],
						+r[2],
						+r[3],
						+r[4],
						+r[5],
						+r[7],
					]);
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
let answer: (v: { result: Native["cols"]; error?: string }) => void;
async function collect(
	p: Plan,
	syms: string[],
	bundle?: Record<string, Record<string, number[][]>>,
) {
	const proof: Proof = {};
	if (!p.tree) return proof;
	const all = leaves(p.tree);
	if (all.length > 16 || new Set(all.map((x) => x.id)).size !== all.length)
		throw Error("最多 16 條不重號條件");
	let count = 0;
	const frames = [...new Set(all.map((x) => x.frame))];
	let cells = 0;
	for (const frame of frames) {
		const { from, to, sec, rules } = spanFor(p, frame);
		cells += ((syms.length * (to - from)) / sec) * rules.length;
	}
	if (cells > 1000000)
		throw Error("條件證據超出手機容量，請縮小商品數或日期範圍");
	for (const frame of frames) {
		const { from, to, sec, rules } = spanFor(p, frame);
		const n = (to - from) / sec;
		count += syms.length * n;
		if (!Number.isFinite(count) || n > 60000 || count > 350000)
			throw Error("原生週期超出手機預算，請縮短期間或縮小商品池");
		for (const [i, s] of syms.entries()) {
			progress(`條件計算 · ${s} · ${frame} · ${i + 1}/${syms.length}`);
			const rows: number[][] = [];
			if (bundle) {
				for (const r of bundle[s]?.[frame] ?? [])
					if (r[0] >= from && r[0] + sec <= to) rows.push(r);
			} else {
				for (let t = from; t < to; t += 960 * sec) {
					const end = Math.min(to, t + 960 * sec);
					const bars = await request(
						`https://fapi.binance.com/fapi/v1/klines?symbol=${s}&interval=${frame}&startTime=${t * 1000}&endTime=${end * 1000 - 1}&limit=1000`,
					);
					for (const r of bars)
						if (r[0] >= t * 1000 && r[0] < end * 1000)
							rows.push([
								r[0] / 1000,
								+r[1],
								+r[2],
								+r[3],
								+r[4],
								+r[5],
								+r[7],
							]);
				}
			}
			proof[s] ??= {};
			if (!rows.length) continue;
			const reply = await new Promise<Parameters<typeof answer>[0]>(
				(resolve) => {
					answer = resolve;
					postMessage({ features: { frame, rows, rules } });
				},
			);
			if (reply.error) throw Error(reply.error);
			proof[s][frame] = { rows, cols: reply.result };
		}
	}
	return proof;
}
self.onmessage = async ({
	data,
}: {
	data: {
		p: Plan;
		featuresReply?: Parameters<typeof answer>[0];
		file?: File;
		compare: boolean;
	};
}) => {
	try {
		if (data.featuresReply) {
			answer(data.featuresReply);
			return;
		}
		const { p, file, compare } = data;
		windowOf(p);
		const legacy: Proof = {};
		const input = file
			? JSON.parse(await file.text())
			: await load(p, compare, legacy);
		const db = prepare(input.tape ?? input);
		const proof = await collect(
			p,
			[...db.keys()],
			file ? (input.frames ?? {}) : undefined,
		);
		if (!p.tree && singleRank(p.kind) && file) {
			for (const s of db.keys()) {
				const rows = input.frames?.[s]?.["1h"];
				if (rows?.length) legacy[s] = { "1h": { rows, cols: {} } };
			}
		}
		const report = simulate(db, p, p.tree ? proof : legacy);
		const list = [];
		if (compare && !p.tree)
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
