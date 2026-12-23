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
