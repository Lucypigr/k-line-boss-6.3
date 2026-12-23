import { expect, test } from "@playwright/test";
test("research wizard, controls, results and export", async ({
	page,
	isMobile,
}) => {
	test.setTimeout(90000);
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const symbol = isMobile ? "EXPMOB" : "EXPDESK";
	let seed = 39,
		p = 300;
	const csv = [
		"timestamp,open,high,low,close,volume",
		...Array.from({ length: 288 * 6 }, (_, i) => {
			seed = (seed * 16807) % 2147483647;
			p += (seed % 7) - 3;
			return `${1704067200 + i * 300},${p},${p + 1},${p - 1},${p},2000`;
		}),
	].join("\n");
	const response = await page.request.post("/api/market/import", {
		headers: { "X-QuantLab": "research" },
		data: {
			source: "lab",
			symbol,
			frame: "5m",
			authorized: true,
			license_note: "CI synthetic fixture",
			fmt: "csv",
			content: Buffer.from(csv).toString("base64"),
		},
	});
	expect(response.ok()).toBeTruthy();
	await page.goto("/?mode=pro");
	const button = (name: string) =>
		page.getByRole("button", { name, exact: true });
	const press = (name: string) =>
		isMobile ? button(name).tap() : button(name).click();
	if (isMobile) await page.getByLabel("開啟選單").tap();
	await press("研究中心");
	await press("新增研究");
	const market = page.getByRole("button", {
		name: new RegExp(`${symbol} · 5m`),
	});
	await expect(market).toBeVisible();
	if ((await market.getAttribute("aria-pressed")) !== "true") {
		const selected = page
			.locator(".rx button[aria-pressed=true]")
			.filter({ hasText: / · (1m|5m|1h|1d|15m|4h)/ });
		while (await selected.count()) await selected.first().click();
		await market.click();
	}
	await page.getByLabel("研究假設").fill(symbol);
	await press("下一步");
	await press("下一步");
	await press("離散 TPE");
	await page.getByLabel("試驗上限").fill("12");
	await press("加入研究佇列");
	await expect(page.locator(".rx h2")).toContainText(symbol);
	await expect(page.locator(".rx strong.rxGood")).toContainText("已完成", {
		timeout: 45000,
	});
	await expect(page.locator(".rxHeat")).toBeVisible();
	await expect(page.getByLabel("報酬風險散點圖")).toBeVisible();
	expect(
		await page
			.getByLabel("報酬風險散點圖")
			.evaluate((el) => el.getBoundingClientRect().height),
	).toBeGreaterThan(120);
	await expect(page.getByRole("button", { name: /^#\d+$/ })).toHaveCount(12);
	const download = page.waitForEvent("download");
	await page.getByRole("link", { name: "CSV", exact: true }).click();
	expect((await download).suggestedFilename()).toMatch(/research-\d+.csv/);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await press("修改為新版本");
	await expect(page.getByLabel("研究假設")).toHaveValue(symbol);
	expect(errors).toEqual([]);
});
