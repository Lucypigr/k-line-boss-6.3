import { expect, test } from "@playwright/test";
test("台股搜尋、自選、日線與現股回測", async ({ page, isMobile }) => {
	const symbol = isMobile ? "9982" : "9981";
	const headers = { "X-QuantLab": "research" };
	const data = { symbol, venue: "TWSE", name: `測試股${symbol}` };
	expect(
		(
			await page.request.post("/api/equity/TW/register", { headers, data })
		).ok(),
	).toBeTruthy();
	await page.goto("/?mode=pro");
	await page.getByText("台股", { exact: true }).click();
	await page.getByLabel("搜尋股票").fill(data.name);
	const star = page.getByLabel(`收藏 ${symbol}`);
	if (isMobile) await star.tap();
	else await star.click();
	await expect(star).toHaveAttribute("aria-pressed", "true");
	await page.getByText("匯入授權 CSV 或 Parquet").click();
	await page.locator("input[type=file]").setInputFiles({
		name: "daily.csv",
		mimeType: "text/csv",
		buffer: Buffer.from(
			"date,open,high,low,close,volume\n" +
				["02", "03", "06", "07", "08", "09", "10"]
					.map((d) => `114/01/${d},100,105,98,101,1000000`)
					.join("\n"),
		),
	});
	await page.locator("[name=license]").fill("CI synthetic fixture");
	await page.locator("[name=rights]").check();
	await page.getByText("匯入日線", { exact: true }).click();
	await expect(
		page.locator(".eqItem").filter({ hasText: symbol }),
	).toContainText("7 根 · 缺 0");
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBeTruthy();
	await page
		.locator(".eqItem")
		.filter({ hasText: symbol })
		.getByText("圖表", { exact: true })
		.click();
	await expect(page.getByTestId("plot")).toBeVisible();
	if (isMobile) await page.getByLabel("開啟選單").tap();
	await page.getByRole("button", { name: "回測中心", exact: true }).click();
	await page.getByLabel("商品與來源").selectOption(`${symbol}/eq-TWSE-file`);
	await page.getByLabel("驗證策略").selectOption("Hold");
	await page.getByRole("button", { name: "執行回測" }).click();
	await expect(page.locator(".btScroll tbody tr").first()).toContainText("買", {
		timeout: 15000,
	});
});
