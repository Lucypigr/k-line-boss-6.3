import { expect, test } from "vitest";
import {
	defaults,
	simulate,
	prepare,
	windowOf,
	type Bar,
	names,
} from "./cross";
const plan = {
	...defaults,
	n: 1,
	end: "2026-03-03",
	fee: 0,
	slip: 0,
	spotFee: 0,
	capital: 1000,
};
const t = windowOf(plan).a;
function bars(price = 100): Bar[] {
	return Array.from({ length: 74 }, (_, i) => {
		const h = t + i - 24,
			v = i < 24 ? price : 100;
		return [
			h,
			v,
			100,
			10000,
			100,
			101,
			99,
			100,
			h % 8 ? null : 0.001,
			h % 8 ? null : 8,
			100,
		];
	});
}
const run = (a = bars(90), b = bars(110), p = plan) =>
	simulate(prepare({ AUSDT: a, BUSDT: b }), p);
test("prior closes rank before next hour, future movements do not change selection", () => {
	const a = bars(90);
	a[24][2] = 1;
	a[25][1] = 120;
	const r = run(a);
	expect(r.log[0]).toMatchObject({
		time: "2026-03-01 09:00",
		s: "AUSDT",
		price: 120,
	});
	expect(r.decisions[0]).toEqual(run().decisions[0]);
	expect(r.decisions[0].time).toBe("2026-03-01 08:00");
});
test("short receives three payments before closing, spot receives none", () => {
	const r = run(undefined, undefined, { ...plan, end: "2026-03-02" });
	expect(r.cash).toBe(1003);
	expect(r.funding).toBe(3);
	expect(run(undefined, undefined, { ...plan, kind: "hold" }).cash).toBe(1000);
});
test("return attribution, margin, both legs and cash reconcile in every preset", () => {
	for (const kind of Object.keys(names) as (keyof typeof names)[]) {
		const r = run(undefined, undefined, {
			...plan,
			kind,
			fee: 5,
			spotFee: 10,
			slip: 4,
		});
		expect(r.trades).toBeGreaterThan(0);
		expect(r.net).toBeCloseTo(r.gross - r.slippage - r.fees + r.funding, 7);
		expect(r.net).toBeCloseTo(
			r.contribution.reduce((n, x) => n + x[1], 0),
			7,
		);
		expect(r.net).toBeCloseTo(
			r.log.reduce((n, x) => n + x.pnl, 0),
			7,
		);
		expect(r.log.reduce((n, x) => n + x.margin, 0)).toBeCloseTo(0);
		expect(Object.keys(r.months)).toEqual(["2026-03"]);
		expect(r.months["2026-03"]).toBeCloseTo(r.net / 1000);
	}
});
test("retain skips turnover and minimum filters reject orders", () => {
	expect(run(undefined, undefined, { ...plan, retain: true }).trades).toBe(1);
	expect(run().trades).toBe(2);
	expect(() => run(undefined, undefined, { ...plan, min: 2000 })).toThrow(
		/無完整交易/,
	);
});
test("per-side fees and lot rounding", () => {
	const r = run(undefined, undefined, {
		...plan,
		fee: 10,
		lot: 1,
		end: "2026-03-02",
	});
	expect(r.log[0].q).toBe(-9);
	expect(r.fees).toBeCloseTo(1.8);
	expect(r.net).toBeCloseTo(0.9);
});
test("confirmed settlement exits and bars with no prior history excluded", () => {
	const r = run(bars(90).slice(0, 28), bars(110), {
		...plan,
		rules: {
			AUSDT: [
				{ from: t - 30, lot: 1, min: 5, tick: 1 },
				{ from: t + 4, lot: 1, min: 5, tick: 1, settle: 90 },
			],
		},
	});
	expect(r.log[1]).toMatchObject({ event: "下架", pnl: 100 });
	expect(r.decisions[1].ranking).toHaveLength(1);
	expect(run(bars(90).slice(1)).log[0].s).toBe("BUSDT");
});
test("missing mark or funding stops valuation, duplicate data rejected", () => {
	const a = bars(90);
	a[32][8] = null;
	expect(() => run(a)).toThrow(/資金費率/);
	a.splice(30, 1);
	expect(() => run(a)).toThrow(/缺漏/);
	expect(() => run([...a, a[0]])).toThrow(/重複/);
});
test("adverse high triggers liquidation without a close signal", () => {
	const a = bars(90);
	a[27][5] = 200;
	const r = run(a);
	expect(r.liquidations).toBe(1);
	expect(r.cash).toBe(0);
});
test("frozen periods and future candles blocked", () => {
	expect(() => windowOf({ ...plan, start: "2026-01-01" })).toThrow(/封存/);
	expect(() => windowOf({ ...plan, end: "2099-01-01" })).toThrow();
});
test("strict rules never backdate a new filter or include unspecified symbols", () => {
	const p = {
		...plan,
		strict: true,
		rules: { BUSDT: [{ from: t + 1, tick: 1, lot: 1, min: 1 }] },
	};
	const r = run(undefined, undefined, p);
	expect(r.decisions[0].ranking).toHaveLength(0);
	expect(r.log[0].s).toBe("BUSDT");
	expect(r.trades).toBe(1);
});
test("four hour funding gap does not silently become zero", () => {
	const a = bars(90);
	a[24][9] = 4;
	expect(() => run(a)).toThrow(/資金費率/);
});
test("continuation cash, month boundary and observation split reconcile", () => {
	const r = run(undefined, undefined, { ...plan, split: "2026-03-02" });
	expect(r.oos).toBeCloseTo(r.cash / 1003 - 1);
	expect(r.curve).toHaveLength(3);
});
const slot = {
	...plan,
	end: "2026-03-02",
	perSlot: true,
	protect: true,
	retry: true,
};
test("ten simultaneous shorts reserve five percent per name without leverage", () => {
	const db = prepare(
		Object.fromEntries(
			Array.from({ length: 10 }, (_, i) => ["S" + i + "USDT", bars()]),
		),
	);
	const openings = simulate(db, { ...slot, n: 10 }).log.filter(
		(x) => x.event === "建倉",
	);
	expect(openings).toHaveLength(10);
	expect(openings.every((x) => x.margin === 50 && x.q === -0.5)).toBe(true);
	expect(() => simulate(db, { ...slot, n: 21 })).toThrow(/每倉比例/);
});
test("stop wins a tie and only reopens after the next confirmed signal", () => {
	const a = bars(90);
	a[25][5] = 103;
	a[25][6] = 94;
	const r = run(a, bars(), slot);
	expect(r.log[1]).toMatchObject({ event: "停損", price: 102, pnl: -1 });
	expect(r.log[2]).toMatchObject({
		event: "建倉",
		time: "2026-03-01 11:00",
		signal: "2026-03-01 10:00",
	});
	expect(r.reentries).toBe(1);
	expect(run(a, bars(), { ...slot, retry: false }).trades).toBe(1);
});
test("short takes twice the stop distance and does not re-enter after profit", () => {
	const a = bars(90);
	a[25][6] = 95;
	const r = run(a, bars(), slot);
	expect(r.log[1]).toMatchObject({ event: "停利", price: 96, pnl: 2 });
	expect(r.trades).toBe(1);
});
test("gap through stop, long protection and cash reconcile", () => {
	const a = bars(90);
	a[26][4] = 105;
	a[26][5] = 106;
	expect(run(a, bars(), slot).log[1]).toMatchObject({
		event: "停損",
		price: 105,
	});
	const r = run(a, bars(), { ...slot, kind: "follow" });
	expect(r.log[1]).toMatchObject({ event: "停利", price: 105 });
	expect(r.cash).toBeCloseTo(1002.5);
});
test("RSI filters inside the selected ranks without concentrating unused funds", () => {
	const a = bars(90),
		b = bars(110);
	for (let i = 0; i < 24; i++) {
		a[i][2] = 80 + i;
		b[i][2] = 130 - i;
	}
	const r = run(a, b, { ...slot, n: 2, entry: "above" });
	expect(r.log[0]).toMatchObject({ s: "AUSDT", rsi: 100, margin: 50 });
	expect(r.log.some((x) => x.s === "BUSDT")).toBe(false);
	expect(r.missed).toBeGreaterThan(0);
});
test("Wilder seed includes only closed bars, flat prices do not pass", () => {
	const a = bars(90);
	a[21][2] = 100;
	a[22][2] = 104;
	a[23][2] = 103;
	a[24][2] = 20;
	const r = run(a, bars(), {
		...slot,
		entry: "above",
		period: 2,
		threshold: 60,
	});
	expect(r.log[0].rsi).toBeCloseTo((100 * 2) / 3);
	expect(() => run(bars(), bars(), { ...slot, entry: "above" })).toThrow(
		/資料不足/,
	);
});

test("AND needs both tests. OR admits one. No intrabar signal.", () => {
	const a = bars(90);
	for (let i = 0; i < 24; i++) a[i][2] = 80 + i;
	const p = {
		...slot,
		entry: "above",
		filters: [
			{ id: 1, key: "volume" as const, period: 3, above: true, level: 2 },
		],
	};
	a[24][3] = 50000;
	const or = run(a, bars(), { ...p, logic: "OR" });
	expect(or.log[0]).toMatchObject({
		time: "2026-03-01 09:00",
		values: [1],
		rsi: 100,
	});
	const and = run(a, bars(), p);
	expect(and.log[0]).toMatchObject({ time: "2026-03-01 10:00", values: [5] });
});
test("one missing indicator cannot satisfy AND but does not veto valid OR", () => {
	const filters = [
		{ id: 1, key: "rsi" as const, period: 5, level: 40, above: true },
		{ id: 2, key: "sma" as const, period: 5, level: 0, above: true },
	];
	expect(() => run(bars(), bars(), { ...slot, filters })).toThrow(/資料不足/);
	expect(
		run(bars(), bars(), { ...slot, filters, logic: "OR" }).log[0].values,
	).toEqual([null, 0]);
});
test("both protective amounts follow actual quantity, not account capital", () => {
	const a = bars(90);
	a[25][5] = 124;
	const p = {
		...slot,
		retry: false,
		stopUnit: "u",
		takeUnit: "u",
		stopU: 10,
		takeU: 20,
	};
	const r = run(a, bars(), p);
	expect(r.log[0]).toMatchObject({ q: -0.5, stop: 120, take: 60 });
	expect(r.log[1]).toMatchObject({ event: "停損", pnl: -10 });
	const bigger = run(a, bars(), { ...p, slotPct: 10 });
	expect(bigger.log[0]).toMatchObject({ q: -1, stop: 110, take: 80 });
	expect(bigger.log[1].pnl).toBeCloseTo(-10);
});
test("mixed percentages, U and R work for long and short and reject invalid rules", () => {
	const p = { ...slot, stopUnit: "u", takeUnit: "pct", takePct: 6 };
	expect(run(bars(90), bars(), { ...p, kind: "follow" }).log[0]).toMatchObject({
		stop: 80,
		take: 106,
	});
	expect(run(bars(90), bars(), { ...p, takeUnit: "R" }).log[0]).toMatchObject({
		stop: 120,
		take: 60,
	});
	expect(
		run(bars(90), bars(), { ...p, stopUnit: "pct", takeUnit: "u" }).log[0],
	).toMatchObject({ stop: 102, take: 60 });
	expect(() => windowOf({ ...p, stopU: 0 })).toThrow();
	expect(() => windowOf({ ...p, logic: "XOR" })).toThrow();
});

test("linear closes give known SMA, EMA, ROC, Bollinger and MACD readings", () => {
	const a = bars(90);
	const prefix: Bar[] = Array.from({ length: 156 }, (_, j) => [
		t - 180 + j,
		1,
		1 + j,
		10,
		1,
		1,
		1,
		1,
		null,
		null,
		null,
	]);
	for (let j = 0; j < 24; j++) a[j][2] = 157 + j;
	const filters = (["sma", "ema", "roc", "band", "macd", "rsi"] as const).map(
		(key, id) => ({
			id,
			key,
			period: 3,
			level: key === "macd" ? -1 : 0,
			above: true,
		}),
	);
	const r = run([...prefix, ...a], bars(110), { ...slot, filters });
	const values = r.log[0].values;
	expect(values?.[0]).toBeCloseTo(100 / 179);
	expect(values?.[1]).toBeCloseTo(100 / 179);
	expect(values?.[2]).toBeCloseTo(300 / 177);
	expect(values?.[3]).toBeCloseTo(50 + 25 / Math.sqrt(2 / 3));
	expect(values?.[4]).toBeCloseTo(0);
	expect(values?.[5]).toBe(100);
});

test("native close, stale and unknown votes, rank-order refill", async () => {
	const { verdict } = await import("./cross");
	const left = { key: "RSI", out: "value", params: { n: 14 } };
	const rule = {
		id: 1,
		left,
		level: 50,
		frame: "4h",
		mode: "state",
		bars: 1,
		op: "ge",
	};
	const frame = {
		"4h": { rows: [[(t - 4) * 3600], [t * 3600]], cols: { "1:met": [1, 0] } },
	};
	expect(verdict(rule, frame, t - 1)).toBeNull();
	expect(verdict(rule, frame, t + 3)).toBe(true);
	expect(verdict({ ...rule, mode: "latest" }, frame, t + 3)).toBe(false);
	expect(verdict(rule, frame, t + 4)).toBe(false);
	const tree = { logic: "AND" as const, children: [rule] };
	const db = prepare({ AUSDT: bars(), BUSDT: bars() });
	const proof = { BUSDT: frame };
	const first = simulate(db, { ...plan, tree }, proof);
	expect(first.trades).toBe(0);
	expect(first.insufficient).toBeGreaterThan(0);
	const refill = simulate(db, { ...plan, tree, preRank: true }, proof);
	expect(refill.trades).toBe(1);
	expect(refill.log[0].s).toBe("BUSDT");
	expect(refill.log[0].signal).toBe(refill.decisions[0].time);
	expect(
		verdict({ logic: "OR", children: [rule, { ...rule, id: 2 }] }, frame, t),
	).toBe(true);
	expect(
		verdict({ logic: "AND", children: [rule, { ...rule, id: 2 }] }, frame, t),
	).toBeNull();
});
