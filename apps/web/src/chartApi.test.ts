import { expect, it, vi, afterEach } from "vitest";
import { fmt, restore, initial, timestamp } from "./chartApi";
afterEach(() => {
	vi.unstubAllGlobals();
});
it("keeps midnight display in the selected zone without changing market time", () => {
	expect(timestamp(1704128400, "UTC")).toBe("2024-01-01 17:00");
	expect(timestamp(1704128400, "Asia/Taipei")).toBe("2024-01-02 01:00");
});
it("does not display a missing sample as zero", () => {
	expect(fmt(null)).toBe("N/A");
	expect(fmt(0)).toBe("0");
});
it("recovers a corrupt chart layout without touching market data", () => {
	vi.stubGlobal("localStorage", { getItem: () => "{invalid" });
	expect(restore()).toEqual(initial);
});
