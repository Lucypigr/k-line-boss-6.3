export type Term = { key: string; out: string; params: Record<string, number> };
export type Leaf = {
	id: number;
	frame: string;
	left: Term;
	right?: Term;
	op: string;
	level: number;
	mode: string;
	bars: number;
};
export type Group = { logic: "AND" | "OR"; children: (Leaf | Group)[] };
export type Native = {
	rows: number[][];
	cols: Record<string, (number | null)[]>;
};
export type Proof = Record<string, Record<string, Native>>;
export const seconds: Record<string, number> = {
	"1m": 60,
	"5m": 300,
	"15m": 900,
	"30m": 1800,
	"1h": 3600,
	"4h": 14400,
	"1d": 86400,
};
export function leaves(g: Group, depth = 0): Leaf[] {
	if (depth > 4 || !g.children.length || !["AND", "OR"].includes(g.logic))
		throw Error("請補齊群組，最多五層");
	return g.children.flatMap((x) =>
		"children" in x ? leaves(x, depth + 1) : [x],
	);
}
export function atBar(d: Native | undefined, r: Leaf, h: number) {
	const sec = seconds[r.frame],
		open = (Math.floor((h * 3600) / sec) - 1) * sec;
	let lo = 0,
		hi = d?.rows.length ?? 0;
	if (!d) return -1;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (d.rows[mid][0] < open) lo = mid + 1;
		else hi = mid;
	}
	return d.rows[lo]?.[0] === open ? lo : -1;
}
export function verdict(
	x: Group | Leaf,
	d: Proof[string] | undefined,
	h: number,
): boolean | null {
	if ("children" in x) {
		const votes = x.children.map((y) => verdict(y, d, h));
		const pass = x.logic === "OR";
		return votes.includes(pass) ? pass : votes.includes(null) ? null : !pass;
	}
	const f = d?.[x.frame],
		v = f?.cols[x.id + ":met"]?.[atBar(f, x, h)];
	if (v == null) return null;
	return (
		v === 1 && (x.mode !== "latest" || (h * 3600) % seconds[x.frame] === 0)
	);
}
export function spanFor(p: Plan, frame: string) {
	const { a, b } = windowOf(p),
		sec = seconds[frame];
	const rules = leaves(p.tree!).filter((x) => x.frame === frame);
	if (
		rules.some(
			(x) =>
				!Number.isFinite(x.level) ||
				!Number.isInteger(x.bars) ||
				x.bars < 1 ||
				x.bars > 500,
		)
	)
		throw Error("請確認條件門檻與根數（1–500）");
	const warm = Math.max(
		160,
		...rules.map(
			(r) =>
				r.bars +
				5 *
					Math.max(
						...Object.values(r.left.params),
						...Object.values(r.right?.params ?? {}),
						1,
					),
		),
	);
	let from = (Math.floor((a * 3600) / sec) - Math.ceil(warm)) * sec;
	if (b * 3600 > Date.UTC(2025, 9, 1) / 1000)
		from = Math.max(from, Date.UTC(2026, 0, 1) / 1000);
	return { from, to: Math.floor((b * 3600) / sec) * sec, sec, rules };
}
// Whole UTC hours. A bar keyed by t is observable in full only at t + 1.
export type Bar = [
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number | null,
	number | null,
	number | null,
];
export type Tape = Record<string, Bar[]>;
export const names = {
	fade: "做空漲幅榜",
	dip: "做多跌幅榜",
	follow: "做多漲幅榜",
	weak: "做空跌幅榜",
	reverse: "多跌空漲 · 反轉",
	momentum: "多漲空跌 · 動能",
	weekM: "每週動能",
	weekR: "每週反轉",
	monthM: "每月動能",
	monthR: "每月反轉",
	carry: "正費率 · 現貨多／永續空",
	dca: "定期定額 · 現貨",
	hold: "買入持有 · 現貨",
	random: "隨機等權 · 永續",
};
export type Kind = keyof typeof names;
export const hour = 3600000;
export const date = (t: number) =>
	new Date((t + 8) * hour).toISOString().slice(0, 13).replace("T", " ") + ":00";
export const indicatorLabels = {
	rsi: "RSI 相對強弱",
	sma: "收盤偏離 SMA (%)",
	ema: "收盤偏離 EMA (%)",
	roc: "ROC 漲跌幅 (%)",
	volume: "成交額比前期均值 (倍)",
	macd: "MACD 柱 (12,26,9)",
	band: "布林帶位置 (%B × 100)",
};
export type Filter = {
	id: number;
	key: keyof typeof indicatorLabels;
	period: number;
	above: boolean;
	level: number;
};
export const defaults = {
	kind: "fade" as Kind,
	start: "2026-03-01",
	end: "2026-04-01",
	clock: 8,
	capital: 10000,
	n: 10,
	percent: 100,
	perSlot: false,
	slotPct: 5,
	entry: "all",
	tree: null as Group | null,
	preRank: false,
	filters: [] as Filter[],
	logic: "AND",
	stopUnit: "pct",
	takeUnit: "R",
	stopU: 10,
	takeU: 20,
	takePct: 4,
	period: 14,
	threshold: 70,
	protect: false,
	stop: 2,
	reward: 2,
	retry: false,
	look: 24,
	hold: 24,
	step: 24,
	fee: 5,
	spotFee: 10,
	slip: 2,
	maintenance: 0.5,
	minVolume: 0,
	retain: false,
	strict: false,
	weight: "equal",
	seed: 42,
	short: true,
	split: "",
	tick: 0.000001,
	lot: 0.000001,
	min: 5,
	symbols:
		"BTC ETH BNB SOL XRP ADA DOGE LINK LTC BCH DOT TRX AVAX UNI ETC NEAR AAVE ATOM FIL SUI ARB OP APT INJ ICP HBAR XLM ALGO RENDER TON WLD SEI POL CRV FET RUNE PENDLE LDO JUP ENA TAO ZEC",
	// Optional point-in-time contract filters and confirmed settlement, never inferred from gaps.
	rules: {} as Record<
		string,
		{
			from: number;
			tick: number;
			lot: number;
			min: number;
			minQty?: number;
			settle?: number;
		}[]
	>,
};
export type Plan = typeof defaults;
export function singleRank(kind: Kind) {
	return ["fade", "follow", "dip", "weak"].includes(kind);
}
export function warmup(p: Plan) {
	if (!singleRank(p.kind)) return p.look;
	return Math.max(
		p.look,
		p.entry === "all" ? 0 : 5 * p.period + 1,
		...p.filters.map((c) =>
			c.key === "macd"
				? 180
				: c.key === "rsi" || c.key === "ema"
					? 5 * c.period + 1
					: c.period + 1,
		),
	);
}
function measure(c: Filter, rows: Map<number, Bar>, signal: number) {
	const n = c.period;
	const size =
		c.key === "macd"
			? 180
			: c.key === "ema"
				? 5 * n
				: c.key === "roc" || c.key === "volume"
					? n + 1
					: n;
	const values: number[] = [];
	for (let i = signal - size; i < signal; i++) {
		const bar = rows.get(i);
		if (!bar) return null;
		values.push(bar[c.key === "volume" ? 3 : 2]);
	}
	const close = values[values.length - 1];
	const mean = values.slice(0, n).reduce((a, b) => a + b, 0) / n;
	if (c.key === "volume") return mean ? close / mean : null;
	if (c.key === "roc") return (close / values[0] - 1) * 100;
	if (c.key === "sma") return (close / mean - 1) * 100;
	if (c.key === "band") {
		const sd = Math.sqrt(values.reduce((s, x) => s + (x - mean) ** 2, 0) / n);
		return sd ? 50 + (25 * (close - mean)) / sd : null;
	}
	function ema(a: number[], period: number) {
		const out = [a.slice(0, period).reduce((x, y) => x + y, 0) / period];
		for (let i = period; i < a.length; i++)
			out.push(
				out[out.length - 1] + (2 / (period + 1)) * (a[i] - out[out.length - 1]),
			);
		return out;
	}
	if (c.key === "ema") return (close / Number(ema(values, n).at(-1)) - 1) * 100;
	const fast = ema(values, 12),
		diff = ema(values, 26).map((x, i) => fast[i + 14] - x);
	return Number(diff.at(-1)) - Number(ema(diff, 9).at(-1));
}
export function brackets(p: Plan, price: number, q: number) {
	const side = Math.sign(q),
		qty = Math.abs(q);
	const loss = p.stopUnit === "u" ? p.stopU / qty : (price * p.stop) / 100;
	const profit =
		p.takeUnit === "u"
			? p.takeU / qty
			: p.takeUnit === "pct"
				? (price * p.takePct) / 100
				: loss * p.reward;
	return { stop: price - side * loss, take: price + side * profit };
}
// Seed with a fixed start so REST and longer imported histories give the same signals.
function oscillator(rows: Map<number, Bar>, start: number, n: number) {
	let prev = 0,
		gain = 0,
		loss = 0,
		count = 0,
		last = -Infinity;
	return (signal: number) => {
		for (let j = Math.max(last + 1, start); j < signal; j++) {
			const price = rows.get(j)?.[2];
			last = j;
			if (!price) {
				prev = gain = loss = count = 0;
				continue;
			}
			if (prev) {
				const d = price - prev;
				count++;
				const keep = count <= n ? 1 : (n - 1) / n;
				gain = gain * keep + Math.max(0, d);
				loss = loss * keep + Math.max(0, -d);
			}
			prev = price;
		}
		return count < n || gain + loss === 0 ? null : (100 * gain) / (gain + loss);
	};
}
export function windowOf(p: Plan) {
	if (
		!Array.isArray(p.filters) ||
		p.filters.length > 8 ||
		!["AND", "OR"].includes(p.logic) ||
		p.filters.some(
			(c) =>
				!c ||
				!Object.hasOwn(indicatorLabels, c.key) ||
				!Number.isInteger(c.period) ||
				c.period < 2 ||
				c.period > 500 ||
				!Number.isFinite(c.level) ||
				typeof c.above !== "boolean" ||
				(c.key === "rsi" && (c.level < 0 || c.level > 100)),
		)
	)
		throw Error("最多 8 條附加入場條件，期數限 2–500，請確認指標與門檻");
	const from = (s: string) => Date.parse(s + "T00:00Z") / hour + p.clock - 8;
	const a = from(p.start),
		b = from(p.end),
		cut = p.split ? from(p.split) : b;
	if (
		![a, b, cut].every(Number.isInteger) ||
		a >= b ||
		cut <= a ||
		cut > b ||
		(b + 2) * hour > Date.now()
	)
		throw Error("日期或分段無效，結束日需有已收盤的成交資料");
	for (const v of [p.n, p.hold, p.look, p.step, p.seed])
		if (!Number.isInteger(v) || v < 1 || v > 87600)
			throw Error("數量、時數、種子需為正整數");
	if (
		a - warmup(p) < Date.UTC(2026, 0, 1) / hour &&
		b + 2 > Date.UTC(2025, 9, 1) / hour
	)
		throw Error("跨入 M07 封存期間，請更改日期");
	if (
		!Number.isInteger(p.clock) ||
		p.clock < 0 ||
		p.clock > 23 ||
		!(p.kind in names) ||
		![p.capital, p.percent, p.tick, p.lot, p.maintenance].every(
			(x) => Number.isFinite(x) && x > 0,
		) ||
		p.percent > 100 ||
		p.maintenance >= 100 ||
		![p.fee, p.slip, p.spotFee, p.min, p.minVolume].every(
			(x) => Number.isFinite(x) && x >= 0,
		) ||
		Math.max(p.fee, p.spotFee, p.slip) >= 10000
	)
		throw Error("請檢查時間、比例、資金及成本");
	if (singleRank(p.kind)) {
		if (p.perSlot && (!(p.slotPct > 0) || p.slotPct * p.n > 100 + 1e-9))
			throw Error("每倉比例 × 商品數須在 0 到 100% 內");
		if (
			!["all", "above", "below"].includes(p.entry) ||
			(p.entry !== "all" &&
				(!Number.isInteger(p.period) ||
					p.period < 2 ||
					p.period > 500 ||
					!(p.threshold >= 0 && p.threshold <= 100)))
		)
			throw Error("RSI 期數限 2–500，門檻限 0–100");
		if (p.protect) {
			const stop = p.stopUnit === "u" ? p.stopU : p.stop;
			const take =
				p.takeUnit === "R"
					? p.reward
					: p.takeUnit === "u"
						? p.takeU
						: p.takePct;
			if (
				!["pct", "u"].includes(p.stopUnit) ||
				!["pct", "u", "R"].includes(p.takeUnit) ||
				![stop, take].every((x) => Number.isFinite(x) && x > 0) ||
				(p.stopUnit === "pct" && p.stop >= 100) ||
				(p.takeUnit === "pct" && p.takePct >= 100) ||
				(p.takeUnit === "R" && p.stopUnit === "pct" && p.stop * p.reward >= 100)
			)
				throw Error("停損與停利須為正值，百分比須小於 100%");
		}
	}
	for (const rows of Object.values(p.rules)) {
		for (const r of rows)
			if (
				!Number.isInteger(r.from) ||
				![r.tick, r.lot, r.settle ?? 1].every(
					(v) => Number.isFinite(v) && v > 0,
				) ||
				![r.min, r.minQty ?? 0].every((v) => Number.isFinite(v) && v >= 0)
			)
				throw Error("交易規格無效");
	}
	return { a, b, cut };
}
export function prepare(data: Tape) {
	const db = new Map<string, Map<number, Bar>>();
	for (const [s, rows] of Object.entries(data)) {
		if (!/^[A-Z0-9]{1,30}USDT$/.test(s)) throw Error("商品代號錯誤");
		const m = new Map<number, Bar>();
		for (const r of rows) {
			const [t, o, c, v, mark, h, l, last, f, i, spot] = r;
			if (
				!Number.isInteger(t) ||
				m.has(t) ||
				r.length !== 11 ||
				![o, c, mark, h, l, last].every((x) => Number.isFinite(x) && x > 0) ||
				!Number.isFinite(v) ||
				v < 0 ||
				h < Math.max(mark, last) ||
				l > Math.min(mark, last) ||
				(spot !== null && !(Number.isFinite(spot) && spot > 0)) ||
				(f !== null &&
					(!Number.isFinite(f) || !i || !Number.isInteger(i) || i < 1 || i > 8))
			)
				throw Error(s + " 行情格式、重複或價格異常");
			m.set(t, r);
		}
		db.set(s, m);
	}
	return db;
}
type Position = {
	s: string;
	q: number;
	price: number;
	cost: number;
	margin: number;
	spot: number;
	opened: number;
	origin: number;
	funding: number;
	slip: number;
};
export function simulate(
	db: ReturnType<typeof prepare>,
	p: Plan,
	proof: Proof = {},
) {
	const { a, b, cut } = windowOf(p),
		k = p.kind,
		cashOnly = k === "hold" || k === "dca",
		hedge = k === "carry";
	const dual = [
		"reverse",
		"momentum",
		"weekM",
		"weekR",
		"monthM",
		"monthR",
	].includes(k);
	const slots = p.n * (dual ? 2 : 1);
	const book = new Set<Position>();
	const ranked = singleRank(k),
		fixed = ranked && p.perSlot,
		filtered =
			ranked && (!!p.tree || p.entry !== "all" || p.filters.length > 0),
		protectedTrade = ranked && p.protect;
	const checksLog: {
		s: string;
		h: number;
		met: boolean | null;
		values?: (number | null)[];
	}[] = [];
	if (p.tree && (!ranked || leaves(p.tree).length > 16))
		throw Error("限單邊排行榜，最多 16 條");
	const check = (s: string, h: number) => {
		const met = verdict(p.tree!, proof[s], h);
		checksLog.push({ s, h, met });
		if (met === null) insufficient++;
		else if (!met) missed++;
		return met;
	};
	const fraction = fixed ? p.slotPct * slots : p.percent;
	const oscillators = new Map(
		[...db].map(([s, rows]) => [
			s,
			oscillator(rows, a - Math.max(p.look, 5 * p.period + 1), p.period),
		]),
	);
	const extra = new Map(
		[...db].map(([s, rows]) => [
			s,
			p.filters.map((c) =>
				c.key === "rsi"
					? oscillator(rows, a - Math.max(p.look, 5 * c.period + 1), c.period)
					: (signal: number) => measure(c, rows, signal),
			),
		]),
	);
	const stopped = new Map<string, number>(),
		entered = new Set<string>();
	let missed = 0,
		insufficient = 0,
		reentries = 0;
	function bracket(
		x: Position,
		t: number,
		mark: number,
		favorable: number,
		gap = false,
	) {
		if (!protectedTrade) return false;
		const side = Math.sign(x.q),
			{ stop, take } = brackets(p, x.price, x.q);
		const hit = (mark - stop) * side <= 0;
		if (!hit && (favorable - take) * side < 0) return false;
		// An opening gap must not be filled at the old stop. Same-bar ties favor the stop.
		const price = gap ? mark : hit ? stop : take;
		exit(x, t, hit ? "停損" : "停利", price, 0);
		if (hit) stopped.set(x.s, t);
		return true;
	}
	const log: {
		time: string;
		s: string;
		event: string;
		rsi?: number | null;
		values?: (number | null)[];
		stop?: number;
		take?: number;
		signal?: string;
		q: number;
		price: number;
		spot: number;
		fee: number;
		funding: number;
		pnl: number;
		margin: number;
		slippage: number;
	}[] = [];
	const decisions: {
		time: string;
		execution: string;
		ranking: { s: string; score: number; volume: number; side: number }[];
	}[] = [];
	const curve: { time: string; value: number }[] = [],
		warnings = new Set<string>();
	const contribution = new Map<string, number>();
	let cash = p.capital,
		peak = cash,
		dd = 0,
		gross = 0,
		fees = 0,
		funding = 0,
		liquidations = 0,
		wins = 0,
		trades = 0,
		slippage = 0;
	const rule = (s: string, t: number) =>
		p.rules[s]?.filter((x) => x.from <= t).sort((x, y) => y.from - x.from)[0];
	function rank(t: number) {
		const ranks = [];
		let seed = p.seed + t;
		for (const s of [...db.keys()].sort()) {
			const m = db.get(s)!,
				first = m.get(t - p.look);
			if (
				!first ||
				rule(s, t)?.settle !== undefined ||
				((p.strict || p.rules[s]) && !rule(s, t))
			)
				continue;
			let volume = 0,
				rate: number | null = null;
			for (let j = t - p.look; j < t; j++) {
				const r = m.get(j);
				if (!r) {
					volume = -1;
					break;
				}
				volume += r[3];
				if (r[8] !== null) rate = r[8];
			}
			if (
				volume < p.minVolume ||
				!m.get(t - 1)?.[3] ||
				((cashOnly || hedge) && !m.get(t - 1)?.[10])
			)
				continue;
			if (hedge && (!rate || rate <= 0)) continue;
			seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
			const score = cashOnly
				? 0
				: hedge
					? Number(rate)
					: k === "random"
						? seed / 4294967296
						: m.get(t - 1)![2] / first[1] - 1;
			ranks.push({ s, score, volume, side: 0 });
		}
		ranks.sort((x, y) => y.score - x.score || x.s.localeCompare(y.s));
		const reverse = ["reverse", "weekR", "monthR"].includes(k);
		if (p.tree && p.preRank) {
			const eligible = ranks.filter((x) => check(x.s, t));
			const bottom = k === "weak" || k === "dip";
			for (const x of bottom ? eligible.slice(-p.n) : eligible.slice(0, p.n))
				x.side = k === "fade" || k === "weak" ? -1 : 1;
		} else if (ranks.length >= slots) {
			ranks.forEach((x, i) => {
				if (dual)
					x.side =
						(i < p.n ? 1 : i >= ranks.length - p.n ? -1 : 0) *
						(reverse ? -1 : 1);
				else if (k === "weak" || k === "dip") {
					if (i >= ranks.length - p.n) x.side = k === "weak" ? -1 : 1;
				} else if (i < p.n)
					x.side =
						k === "fade" || hedge || (k === "random" && p.short) ? -1 : 1;
			});
		} else
			warnings.add(date(t) + " 可排名商品不足 " + ranks.length + " / " + slots);
		decisions.push({ time: date(t), execution: date(t + 1), ranking: ranks });
		return ranks.filter((x) => x.side);
	}
	function fill(price: number, side: number, tick: number) {
		const rounded = side > 0 ? Math.ceil : Math.floor;
		const v =
			rounded((price * (1 + (side * p.slip) / 10000)) / tick - side * 1e-9) *
			tick;
		if (v <= 0) throw Error("價格精度過粗");
		return v;
	}
	function exit(
		x: Position,
		t: number,
		event: string,
		raw: number,
		spotRaw: number,
	) {
		const tick = rule(x.s, t)?.tick ?? p.tick;
		const price = cashOnly
			? 0
			: event === "下架"
				? raw
				: fill(raw, -Math.sign(x.q), tick);
		const spot = x.spot ? fill(spotRaw, -1, p.tick) : 0;
		const qty = Math.abs(x.q),
			fee = (qty * ((cashOnly ? 0 : price * p.fee) + spot * p.spotFee)) / 10000;
		const slip = qty * (Math.abs(raw - price) + Math.abs(spotRaw - spot));
		const futurePnL = x.q * (price - x.price);
		const profit =
			(event === "強平" ? Math.max(-x.margin, futurePnL) : futurePnL) +
			qty * (spot - x.spot);
		cash += x.margin + qty * x.spot + profit - fee;
		gross += profit + slip + x.slip;
		fees += fee;
		slippage += slip;
		const net = profit + x.funding - fee - x.cost;
		contribution.set(x.s, (contribution.get(x.s) ?? 0) + net);
		trades++;
		if (net > 0) wins++;
		log.push({
			time: date(t),
			s: x.s,
			...(ranked && proof[x.s] ? { signal: date(x.origin) } : {}),
			event,
			q: -x.q,
			price,
			spot,
			fee,
			funding: 0,
			pnl: profit - fee,
			margin: -x.margin,
			slippage: slip,
		});
		book.delete(x);
	}
	function rowAtNextSpot(s: string, t: number) {
		const price = db.get(s)?.get(t)?.[10];
		if (!price) throw Error("強平後缺現貨退出價");
		return price;
	}
	const schedule: number[] = [];
	for (let j = a; j < b; ) {
		schedule.push(j + 1);
		if (k === "hold") break;
		if (k.startsWith("month")) {
			const d = new Date((j + 8) * hour);
			j =
				Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, p.clock - 8) /
				hour;
		} else j += k.startsWith("week") ? 168 : p.step;
	}
	const periods = new Set(schedule);
	if (
		p.hold > p.step &&
		!cashOnly &&
		!k.startsWith("week") &&
		!k.startsWith("month")
	)
		warnings.add("再平衡早於持有上限，非續持部位會先平倉");
	let next: ReturnType<typeof rank> = [];
	const daily = [p.capital],
		months: Record<string, number> = {},
		monthlyStart = p.capital;
	let month = date(a).slice(0, 7),
		base = monthlyStart,
		splitValue = p.capital;
	for (let t = a; t <= b + 1; t++) {
		// At the hour boundary only the opening mark, settlement and previous bars are known.
		const rebalance = periods.has(t);
		const liquidates = (x: Position, mark: number) =>
			x.margin + x.q * (mark - x.price) <=
			(Math.abs(x.q) * mark * p.maintenance) / 100;
		const due = (s: string) => {
			if (t % 8 === 0) return true;
			for (let j = 1; j <= 8; j++) {
				const last = db.get(s)?.get(t - j)?.[9];
				if (last) return j >= last;
			}
			return false;
		};
		const row = (s: string) => {
			const r = db.get(s)?.get(t);
			if (!r || ((cashOnly || hedge) && !r[10]))
				throw Error(date(t) + " " + s + " 持倉行情缺漏，停止估值");
			return r;
		};
		if (rebalance) {
			entered.clear();
			stopped.clear();
		}
		const nextSymbols = new Map(next.map((x) => [x.s, x.side]));
		for (const x of book) {
			const settle = rule(x.s, t)?.settle;
			if (settle !== undefined && !cashOnly) {
				exit(x, t, "下架", settle, hedge ? row(x.s)[10]! : 0);
				continue;
			}
			const r = row(x.s);
			if (!cashOnly && r[8] !== null) {
				const amount = -x.q * r[4] * r[8];
				x.funding += amount;
				funding += amount;
				cash += amount;
				log.push({
					time: date(t),
					s: x.s,
					...(ranked && proof[x.s] ? { signal: date(x.origin) } : {}),
					event: "資金費",
					q: x.q,
					price: r[4],
					spot: 0,
					fee: 0,
					funding: amount,
					pnl: amount,
					margin: 0,
					slippage: 0,
				});
			} else if (!cashOnly && due(x.s))
				throw Error(date(t) + " " + x.s + " 缺資金費率");
			if (!cashOnly && liquidates(x, r[4])) {
				liquidations++;
				exit(x, t, "強平", r[4], hedge ? r[10]! : 0);
				continue;
			}
			if (bracket(x, t, r[4], r[4], true)) continue;
			const expired =
				!cashOnly &&
				!k.startsWith("week") &&
				!k.startsWith("month") &&
				t - x.opened >= p.hold;
			const keep = p.retain && nextSymbols.get(x.s) === Math.sign(x.q);
			if (
				t === b + 1 ||
				(!cashOnly && rebalance && !keep) ||
				(expired && !rebalance)
			)
				exit(
					x,
					t,
					t === b + 1 ? "結束" : "平倉",
					cashOnly ? 0 : r[1],
					x.spot ? r[10]! : 0,
				);
			else if (rebalance && keep) x.opened = t;
		}
		function value() {
			let v = cash;
			for (const x of book) {
				const r = row(x.s);
				v +=
					x.margin +
					x.q * ((cashOnly ? 0 : r[4]) - x.price) +
					Math.abs(x.q) * (x.spot ? r[10]! : 0);
			}
			return v;
		}
		const nav = value();
		if (t === cut + 1) splitValue = nav;
		if (
			(rebalance || ((filtered || (protectedTrade && p.retry)) && t < b + 1)) &&
			nav > 0
		) {
			const weights = next.map((x, idx) =>
				k === "random" || p.weight === "equal"
					? 1
					: p.weight === "volume"
						? x.volume
						: 1 / (1 + (x.side === next[0].side ? idx : next.length - 1 - idx)),
			);
			const sum = weights.reduce((x, y) => x + y, 0);
			const available = Math.max(
				0,
				Math.min(cash, (nav * fraction) / 100 - (nav - cash)),
			);
			const target =
				((nav * fraction) / 100) *
				(p.tree && p.preRank ? next.length / slots : 1);
			const budgets = next.map((x, i) =>
				!cashOnly && [...book].some((y) => y.s === x.s)
					? 0
					: fixed
						? (nav * p.slotPct) / 100
						: k === "dca"
							? (p.capital * p.percent) / 100 / schedule.length / p.n
							: (target * weights[i]) / sum,
			);
			const signals = next.map(({ s }, i) => {
				if (!budgets[i]) return null;
				const at = stopped.get(s);
				if (
					(at !== undefined && (!p.retry || t <= at)) ||
					(at === undefined && entered.has(s) && !rebalance)
				) {
					budgets[i] = 0;
					return null;
				}
				if (!filtered) {
					if (ranked && proof[s]) checksLog.push({ s, h: t - 1, met: true });
					return null;
				}
				if (p.tree) {
					if (!(p.preRank && rebalance) && !check(s, t - 1)) budgets[i] = 0;
					return null;
				}
				const primary = p.entry !== "all";
				const first = primary ? oscillators.get(s)!(t - 1) : null;
				const values = extra.get(s)!.map((f) => f(t - 1));
				const checks = values.map((v, j) =>
					v === null
						? null
						: p.filters[j].above
							? v >= p.filters[j].level
							: v <= p.filters[j].level,
				);
				if (primary)
					checks.unshift(
						first === null
							? null
							: p.entry === "above"
								? first >= p.threshold
								: first <= p.threshold,
					);
				const pass =
					p.logic === "AND"
						? checks.every((v) => v === true)
						: checks.some((v) => v === true);
				if (proof[s])
					checksLog.push({
						s,
						h: t - 1,
						met: pass
							? true
							: checks.includes(null) &&
									!(p.logic === "AND" && checks.includes(false))
								? null
								: false,
						values: primary ? [first, ...values] : values,
					});
				if (!pass) {
					if (
						checks.includes(null) &&
						!(p.logic === "AND" && checks.includes(false))
					)
						insufficient++;
					else missed++;
					budgets[i] = 0;
				}
				const rsi = { first, values };
				return rsi;
			});
			const scale = Math.min(
				1,
				available / (budgets.reduce((x, y) => x + y, 0) || 1),
			);
			for (const [i, { s, side }] of next.entries()) {
				if (!budgets[i]) continue;
				const spec = rule(s, t) ?? p;
				if (rule(s, t)?.settle !== undefined) continue;
				const r = row(s);
				const price = cashOnly ? 0 : fill(r[1], side, spec.tick),
					spot = hedge || cashOnly ? fill(r[10]!, 1, p.tick) : 0;
				const unitFee = (price * p.fee + spot * p.spotFee) / 10000;
				const qty =
					Math.floor(
						(budgets[i] * scale) / (price + spot + unitFee) / spec.lot,
					) * spec.lot;
				if (
					!qty ||
					qty < (rule(s, t)?.minQty ?? 0) ||
					(price && qty * price < spec.min) ||
					(spot && qty * spot < p.min)
				) {
					warnings.add(s + " 低於最小委託");
					continue;
				}
				const cost = qty * unitFee,
					margin = qty * price,
					q = qty * side;
				const slip =
					qty *
					((price ? Math.abs(price - r[1]) : 0) +
						(spot ? Math.abs(spot - r[10]!) : 0));
				const levels = protectedTrade ? brackets(p, price, q) : undefined;
				if (
					levels &&
					(!(levels.stop > 0 && levels.take > 0) ||
						!Number.isFinite(levels.stop + levels.take) ||
						Math.abs(levels.stop - price) >= price)
				) {
					warnings.add(s + " 保護金額超出單倉可模擬範圍");
					continue;
				}
				book.add({
					s,
					q,
					price,
					cost,
					margin,
					spot,
					opened: t,
					origin: t - 1,
					funding: 0,
					slip,
				});
				if (stopped.delete(s)) reentries++;
				entered.add(s);
				cash -= cost + margin + qty * spot;
				fees += cost;
				slippage += slip;
				log.push({
					time: date(t),
					s,
					event: "建倉",
					...(ranked
						? {
								signal: date(t - 1),
								rsi: signals[i]?.first,
								values: signals[i]?.values,
								...levels,
							}
						: {}),
					q,
					price,
					spot,
					fee: cost,
					funding: 0,
					pnl: -cost,
					margin,
					slippage: slip,
				});
			}
		}
		const equity = value();
		if (!cashOnly)
			for (const x of book) {
				const r = row(x.s),
					worst = x.q > 0 ? r[6] : r[5];
				if (liquidates(x, worst)) {
					liquidations++;
					// The hour extreme becomes known only at its close.
					exit(x, t + 1, "強平", worst, hedge ? rowAtNextSpot(x.s, t + 1) : 0);
				} else bracket(x, t + 1, worst, x.q > 0 ? r[5] : r[6]);
			}
		peak = Math.max(peak, equity);
		dd = Math.max(dd, 1 - equity / peak);
		if (t === a || t === b + 1 || (t > a + 1 && (t - a - 1) % 24 === 0)) {
			curve.push({ time: date(t), value: equity });
			if (t > a) daily.push(equity);
		}
		if (t >= a + 1) {
			const key = date(t - 1 - p.clock).slice(0, 7);
			if (key !== month && t !== b + 1) {
				months[month] = nav / base - 1;
				base = nav;
				month = key;
			}
		}
		if (periods.has(t + 1)) next = rank(t);
	}
	if (!trades && !p.tree)
		throw Error(
			"無完整交易，請檢查商品數、暖機、費率或資金門檻。" +
				(filtered
					? `入場未達 ${missed} 次，資料不足 ${insufficient} 次。`
					: "") +
				[...warnings].slice(0, 2).join(" "),
		);
	months[month] = cash / base - 1;
	const returns = daily
		.slice(1)
		.map((v, i) => (daily[i] > 0 ? v / daily[i] - 1 : NaN));
	const mean = returns.reduce((x, y) => x + y, 0) / returns.length;
	const sd = Math.sqrt(
		returns.reduce((x, y) => x + (y - mean) ** 2, 0) / (returns.length - 1),
	);
	return {
		p,
		missed,
		checksLog,
		proof,
		insufficient,
		reentries,
		curve,
		months,
		decisions,
		log,
		warnings: [...warnings],
		contribution: [...contribution].sort((x, y) => y[1] - x[1]),
		gross,
		cash,
		net: cash - p.capital,
		fees,
		funding,
		slippage,
		liquidations,
		trades,
		win: trades ? wins / trades : NaN,
		dd,
		sharpe: sd > 0 ? (mean / sd) * Math.sqrt(365) : null,
		oos: cut < b ? cash / splitValue - 1 : null,
	};
}
export type Result = ReturnType<typeof simulate>;
