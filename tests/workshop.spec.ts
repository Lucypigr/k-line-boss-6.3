import { expect, test } from "@playwright/test";
test("workshop groups, revisions, JSON and matched comparison", async ({
	page,
	isMobile,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const symbol = isMobile ? "RULETOUCH" : "RULESIM";
	const csv = [
		"timestamp,open,high,low,close,volume",
		...Array.from({ length: 720 }, (_, i) => {
			const p = 100 + Math.round(8 * Math.sin(i / 15));
			return `${1704067200 + 60 * i},${p},${p + 1},${p - 1},${p},2000`;
		}),
	].join("\n");
	expect(
		(
			await page.request.post("/api/market/import", {
				headers: { "X-QuantLab": "research" },
				data: {
					source: "trial",
					symbol,
					frame: "1m",
					authorized: true,
					license_note: "CI synthetic fixture",
					fmt: "csv",
					content: Buffer.from(csv).toString("base64"),
				},
			})
		).ok(),
	).toBeTruthy();
	await page.goto("/?mode=pro");
	if (isMobile) await page.getByLabel("開啟選單").tap();
	await page.getByRole("button", { name: "策略工坊", exact: true }).click();
	await page.getByLabel("商品與來源").selectOption(`${symbol}/local-trial`);
	const button = (name: string) =>
		page.getByRole("button", { name, exact: true });
	const name = page.getByLabel("策略名稱");
	await name.fill(symbol);
	await button("進階組合").click();
	const entry = page.locator(".entry");
	await entry.locator("summary").first().click();
	await entry.getByText("建立群組").click();
	await entry.getByText("新增條件").click();
	await button("儲存策略").click();
	const versions = page.getByLabel("歷史版本");
	await expect(versions).toBeVisible();
	const orig = await versions.inputValue();
	await name.fill(`${symbol}修改`);
	await button("儲存新版本").click();
	await expect(versions.locator("option")).toHaveCount(2);
	await versions.selectOption(orig);
	await expect(name).toHaveValue(symbol);
	const download = page.waitForEvent("download");
	await button("匯出 JSON").click();
	const file = await (await download).path();
	await name.fill("test");
	await page.locator(".ws input[type=file]").setInputFiles(file);
	await expect(name).toHaveValue(symbol);
	if (isMobile) await button("一鍵回測").tap();
	else await button("一鍵回測").click();
	await expect(page.getByTestId("plot")).toBeVisible();
	await page.getByText(/加入比較 0/).click();
	if (isMobile) await page.locator(".shelfToggle").tap();
	await page.getByLabel("搜尋策略").fill("MACD");
	await page.locator(".preset button").filter({ hasText: "MACD 趨勢" }).click();
	await page.getByText(/加入比較 1/).click();
	await button("執行比較").click();
	await expect(page.locator(".compare tbody tr")).toHaveCount(2);
	await expect(page.locator(".compare")).toContainText(symbol);
	await expect(page.locator(".compare")).toContainText("MACD");
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	expect(errors).toEqual([]);
});
