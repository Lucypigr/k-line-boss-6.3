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
	await page.goto("/?mode=pro");
	await expect(page.getByText("工作站運作正常")).toBeVisible();
	await expect(page.getByText("股票與 ETF 日線")).toHaveCount(2);
	await assertWidth();
	await page.screenshot({ path: info.outputPath("home.png"), fullPage: true });
	const run = page.getByText("執行儲存檢查");
	if (isMobile) await run.tap();
	else await run.click();
	await expect(page.locator(".job").first()).toContainText("檢查通過");
	await page.reload();
	await expect(page.locator(".job").first()).toContainText("檢查通過");
	await page.getByText("美股").click();
	await expect(page.getByText("美股日線資料庫")).toBeVisible();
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
		await expect(
			page.getByRole("heading", {
				name:
					name === "市場中心"
						? /美股日線資料庫/
						: [
									"回測中心",
									"策略工坊",
									"研究中心",
									"市場狀態",
									"交易中心",
								].includes(name)
							? new RegExp(`^${name}$`)
							: /尚未實作/,
			}),
		).toBeVisible();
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
	await page.goto("/?mode=pro");
	await expect(page.getByRole("status")).toBeVisible();
	release();
	await expect(page.getByRole("alert")).toContainText("未獲授權");
	await page.getByText("重試").click();
	await expect(page.getByText("工作站運作正常")).toBeVisible();
});

test("market center: watch, authorized fixture, report, export", async ({
	page,
	isMobile,
}, info) => {
	const name = isMobile ? "TESTMOBILE" : "TESTDESKTOP";
	await page.goto("/?mode=pro");
	await page.getByText("現貨歷史資料", { exact: true }).click();
	const field = page.getByLabel("交易對", { exact: true });
	await field.fill(name);
	const watch = page.getByRole("button", { name: "加入自選" });
	if (isMobile) await watch.tap();
	else await watch.click();
	await expect(page.getByRole("button", { name: "移除自選" })).toBeVisible();
	await page.reload();
	await page.getByText("現貨歷史資料", { exact: true }).click();
	await page.getByRole("button", { name, exact: true }).click();
	await expect(field).toHaveValue(name);
	await page.getByLabel("搜尋商品").fill(name);
	await expect(page.locator(".symbolList")).toContainText(name);
	await page.getByText("匯入 CSV / Parquet").click();
	await page.getByLabel("選擇資料檔").setInputFiles({
		name: "fixture.csv",
		mimeType: "text/csv",
		buffer: Buffer.from(
			"time,open,high,low,close,volume\n1704067200,1,3,1,2,5\n1704067320,2,3,1,2,4\n",
		),
	});
	await page.getByLabel("來源代號").fill("fixture");
	await page.getByLabel("授權依據").fill("synthetic test fixture");
	await page.getByLabel("timestamp").fill("time");
	await page.getByRole("checkbox", { name: /我有權/ }).check();
	await page.getByRole("button", { name: "確認匯入" }).click();
	await expect(
		page.getByRole("heading", { name: `品質報告 · ${name} 1m` }),
	).toBeVisible();
	await expect(page.getByText(/2 筆 · 缺漏 1/)).toBeVisible();
	await expect(page.locator("tbody tr")).toHaveCount(2);
	await page
		.locator("summary")
		.filter({ hasText: /2024-01-01/ })
		.click();
	await expect(page.getByText(/Raw SHA-256/)).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	const download = page.waitForEvent("download");
	await page.getByText("匯出 CSV").click();
	expect((await download).suggestedFilename()).toContain(name);
	await page.screenshot({
		path: info.outputPath("fixture.png"),
		fullPage: true,
	});
});
