import { expect, test } from "@playwright/test";

test("workstation and all centers", async ({ page, isMobile }, info) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const assertWidth = async () =>
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	await page.goto("/");
	await expect(page.getByText("工作站運作正常")).toBeVisible();
	await expect(page.getByText("尚未接入")).toHaveCount(3);
	await assertWidth();
	await page.screenshot({ path: info.outputPath("home.png"), fullPage: true });
	const run = page.getByText("執行儲存檢查");
	if (isMobile) await run.tap();
	else await run.click();
	await expect(page.locator(".job").first()).toContainText("檢查通過");
	await page.reload();
	await expect(page.locator(".job").first()).toContainText("檢查通過");
	await page.getByText("美股").click();
	await expect(page.getByText("美股商品搜尋與行情圖表尚未實作")).toBeVisible();
	for (const name of [
		"市場中心",
		"策略工坊",
		"回測中心",
		"研究中心",
		"市場狀態",
		"投資組合",
		"交易中心",
		"資料與設定",
	]) {
		if (isMobile) await page.getByLabel("開啟選單").tap();
		await page.getByRole("button", { name, exact: true }).click();
		await expect(page.getByRole("heading", { name: /尚未實作/ })).toBeVisible();
		await assertWidth();
	}
	expect(errors).toEqual([]);
});
test("loading, access denied and retry", async ({ page }) => {
	let release = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(
		"**/api/health",
		async (route) => {
			await gate;
			await route.fulfill({ status: 403 });
		},
		{ times: 1 },
	);
	await page.goto("/");
	await expect(page.getByRole("status")).toBeVisible();
	release();
	await expect(page.getByRole("alert")).toContainText("未獲授權");
	await page.getByText("重試").click();
	await expect(page.getByText("工作站運作正常")).toBeVisible();
});
