import { it, expect } from "vitest";
import { aggregate, groupOf, type RadarRow } from "./RadarBoard";
function sample(
	symbol: string,
	change: number,
	status = "未符合",
	confirmed = 20,
): RadarRow {
	return {
		asset: { symbol, market: "CRYPTO", source: "binance" },
		change,
		status,
		confirmed,
		id: symbol,
		volumeChange: change * 2,
	};
}
it("ranks equal weight sectors and ignores stale, duplicate and excluded rows", () => {
	const { active, ranked, all } = aggregate([
		sample("ETHUSDT", 0.2),
		sample("SOLUSDT", -0.1),
		sample("BTCUSDT", -0.04),
		sample("ETHUSDT", 0.9, "未符合", 10),
		sample("ADAUSDT", 0.6, "過期"),
		sample("XRPUSDT", 0.9, "已排除"),
	]);
	expect(active.length).toBe(3);
	expect(all.ratio).toBeCloseTo(1 / 3);
	expect(ranked[0].name).toBe("智能合約平台");
	expect(ranked[0].change).toBeCloseTo(0.05);
	expect(ranked[0].volume).toBeCloseTo(0.1);
	expect(ranked[1].name).toBe("比特幣");
});
it("keeps attributed sectors independent of ticker defaults and missing breadth empty", () => {
	expect(
		groupOf({
			symbol: "TEST",
			market: "US",
			source: "eq-file",
			industry: "驗證",
			industrySource: "https://example.org",
		}),
	).toEqual(["驗證", "https://example.org"]);
	expect(aggregate([]).all.ratio).toBeNull();
});
