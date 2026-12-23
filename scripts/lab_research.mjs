// Node 24 uses exactly the browser model. Keep source data and reports in local/.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import {
	defaults,
	names,
	prepare,
	simulate,
	windowOf,
} from "../apps/web/src/cross.ts";
const [path, start, end, config] = process.argv.slice(2);
const bytes = readFileSync(path);
const db = prepare(JSON.parse(bytes));
const sha256 = createHash("sha256").update(bytes).digest("hex");
const p = {
	...defaults,
	start,
	end,
	...(config ? JSON.parse(readFileSync(config)) : {}),
};
windowOf(p);
const out = "local/lab/" + sha256.slice(0, 10) + "-" + Date.now();
mkdirSync(out, { recursive: true });
const summary = [];
function test(group, params, save = false) {
	const plan = { ...p, ...params };
	const entry = {
		group,
		kind: plan.kind,
		start: plan.start,
		end: plan.end,
		n: plan.n,
		hold: plan.hold,
		fee: plan.fee,
		volume: plan.minVolume,
		retain: plan.retain,
	};
	try {
		const r = simulate(db, plan);
		if (Math.abs(r.net - r.gross + r.fees + r.slippage - r.funding) > 1e-5)
			throw Error("帳本不平");
		if (save) writeFileSync(out + "/" + plan.kind + ".json", JSON.stringify(r));
		const { a, b } = windowOf(plan);
		// Ex-post description only. Never used in ranking.
		const btc = db.get("BTCUSDT");
		const move = btc?.get(b - 1)?.[2] / btc?.get(a)?.[1] - 1;
		const regime = !Number.isFinite(move)
			? "N/A"
			: move > 0.05
				? "牛"
				: move < -0.05
					? "熊"
					: "震盪";
		summary.push({
			...entry,
			net: r.net,
			dd: r.dd,
			trades: r.trades,
			fees: r.fees,
			slip: r.slippage,
			funding: r.funding,
			warnings: r.warnings.length,
			move,
			regime,
		});
	} catch (e) {
		summary.push({ ...entry, error: String(e) });
	}
}
for (const kind of Object.keys(names)) test("同期間", { kind }, true);
for (let from = start; from < end; ) {
	const d = new Date(from);
	const to = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
		.toISOString()
		.slice(0, 10);
	for (const kind of Object.keys(names))
		test("逐月", { kind, start: from, end: to < end ? to : end, split: "" });
	from = to;
}
for (const n of [5, 10, 20])
	for (const hold of [12, 24, 48])
		for (const minVolume of [0, 1e7])
			for (const fee of [5, 10])
				test("敏感度", { n, hold, step: hold, minVolume, fee });
test("續持", { retain: true });
writeFileSync(
	out + "/summary.json",
	JSON.stringify({ sha256, p, summary }, null, 2),
);
console.log(out, summary.length, summary.filter((x) => x.error).length);
