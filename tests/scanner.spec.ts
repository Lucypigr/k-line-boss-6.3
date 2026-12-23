import { test, expect } from "@playwright/test";
test("scan fixed closed quotes, edit, rerun, review, retain, cancel", async ({
	page,
	isMobile,
}) => {
	test.setTimeout(60000);
	const t = Date.UTC(2026, 1, 5, 14, 15),
		end = Math.floor(t / 3600000) * 3600000;
	await page.clock.setFixedTime(t);
	let downloads = 0,
		limit = false;
	await page.route("**/api/scanner/quotes/**", async (route) => {
		const url = new URL(route.request().url());
		const headers = { "Access-Control-Allow-Origin": "*" };
		if (url.pathname.endsWith("time"))
			return route.fulfill({ headers, json: { serverTime: t } });
		if (url.pathname.endsWith("24hr"))
			return route.fulfill({
				headers,
				json: [{ symbol: "MOCKUSDT", quoteVolume: "24309", count: 120 }],
			});
		downloads++;
		if (limit) return route.fulfill({ headers, status: 429, json: {} });
		return route.fulfill({
			headers,
			json: Array.from({ length: 300 }, (_, i) => [
				end + (i - 300) * 3600000,
				String(i + 1),
				String(i + 2),
				String(i + 1),
				String(i + 2),
				"150",
			]),
		});
	});
	const button = (name: string) =>
		page.getByRole("button", { name, exact: true }).first();
	const press = async (name: string) =>
		isMobile ? button(name).tap() : button(name).click();
	await page.goto("/");
	await press("市場掃描器");
	const root = page.locator(".scanRoot");
	await root.getByLabel("指標或策略").selectOption("EMA");
	await root.getByText("編輯條件與參數").click();
	await root.getByLabel("左側 n", { exact: true }).first().fill("7");
	await root.getByText("編輯條件與參數").click();
	await press("開始掃描");
	const row = root.locator(".scanRow").first();
	await expect(row).toContainText("持續成立");
	await expect(row).toContainText("EMA(n=7)");
	await expect(root.locator(".scanNotice")).toBeVisible();
	await press("自選 MOCKUSDT");
	await expect(button("自選 MOCKUSDT")).toHaveAttribute("aria-pressed", "true");
	await press("一鍵回測");
	await expect(root.getByText(/事件式回測 ·/)).toBeInViewport();
	await expect(root.locator("canvas").first()).toBeAttached();
	await press("重新掃描");
	await expect(row).toContainText("持續成立");
	await expect(root.locator(".scanNotice")).toHaveCount(0);
	expect(downloads).toBe(1);
	await root.getByText(/我的掃描 ·/).click();
	await press("儲存條件");
	await page.reload();
	await press("市場掃描器");
	await root.getByText("我的掃描 · 1").click();
	await press("EMA 雙均線 · 1h");
	await expect(root.locator(".scanRule").first()).toContainText("EMA");
	expect(
		await root.evaluate((x) => x.scrollWidth <= x.clientWidth),
	).toBeTruthy();
	limit = true;
	await root.getByLabel("掃描週期").selectOption("4h");
	await press("開始掃描");
	await expect(root.getByText(/服務繁忙/)).toBeVisible();
	await press("取消掃描");
	await expect(root.getByText(/已取消/)).toBeVisible();
	expect((await (await page.request.get("/api/trading")).json()).active).toBe(
		false,
	);
});
