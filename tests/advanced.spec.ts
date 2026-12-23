import { expect, test } from "@playwright/test";
test("regimes, pairs and finite factor universe", async ({
	page,
	isMobile,
}) => {
	const symbol = isMobile ? "MOBSTATE" : "DESKSTATE";
	for (const suffix of ["A", "B", "C"]) {
		const csv = [
			"timestamp,open,high,low,close,volume",
			...Array.from({ length: 100 }, (_, i) => {
				const x = 100 + i * 0.1 + Math.sin(i / (suffix.charCodeAt(0) - 61)) * 4;
				return [1704067200 + 86400 * i, x, x + 1, x - 1, x, 100 + i].join(",");
			}),
		].join("\n");
		const r = await page.request.post("/api/market/import", {
			headers: { "X-QuantLab": "research" },
			data: {
				symbol: symbol + suffix,
				frame: "1d",
				source: "reg",
				authorized: true,
				license_note: "CI synthetic fixture",
				fmt: "csv",
				content: Buffer.from(csv).toString("base64"),
			},
		});
		expect(r.ok()).toBeTruthy();
	}
	await page.goto("/?mode=pro");
	if (isMobile) await page.getByLabel("開啟選單").tap();
	await page.getByRole("button", { name: "市場狀態", exact: true }).click();
	await page
		.getByLabel("主要商品")
		.selectOption({ label: `${symbol}A · local-reg · 1d` });
	for (const k of ["B", "C"])
		await page.getByRole("checkbox", { name: symbol + k }).check();
	await page.getByText(/模型與策略/).click();
	await page.getByLabel("連續確認").fill("3");
	await page.getByRole("button", { name: "分析市場狀態" }).click();
	const chart = page.getByLabel("市場狀態 K 線");
	await expect(chart).toBeVisible();
	if (isMobile) await chart.tap();
	else await chart.hover();
	await expect(page.getByText(/100 共同時點/)).toBeVisible();
	await expect(page.getByText("因子排名與有效性")).toBeVisible();
	await expect(page.getByText(/委託簿失衡/)).toContainText("未啟用");
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
});
