import { expect, test } from "@playwright/test";
test("confirmed action replay, search and strategy evidence", async ({
	page,
	isMobile,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const symbol = isMobile ? "PATOUCH" : "PASIM";
	const csv = [
		"timestamp,open,high,low,close,volume",
		...Array.from({ length: 720 }, (_, i) => {
			const p = 100 + 8 * Math.sin(i / 15);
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
	const button = (name: string) =>
		page.getByRole("button", { name, exact: true });
	const nav = async (key: string) => {
		if (isMobile) await page.getByLabel("開啟選單").tap();
		await button(key).click();
	};
	await page.goto("/?mode=pro");
	await nav("技術圖表");
	await page.getByLabel("圖表來源").selectOption("local-trial");
	await page.getByLabel("圖表商品").selectOption(symbol);
	await button("1m").click();
	if (isMobile) await button("價格行為").tap();
	else await button("價格行為").click();
	await expect(page.getByTestId("replay")).toContainText("600 / 600");
	await button("結構").click();
	await expect(button("結構")).toHaveAttribute("aria-pressed", "false");
	await page.getByText("圖層與辨識參數").click();
	await page.getByLabel("左右確認根數").fill("2");
	await button("套用參數").click();
	await page.getByLabel("搜尋型態").fill("SwingHigh");
	const ev = page.locator(".ev");
	await ev.locator(":scope > summary").click();
	await ev.locator("details summary").first().click();
	await expect(ev).toContainText("確認／可用");
	await ev.getByText("回到確認棒").first().click();
	const count = async () =>
		Number((await page.getByTestId("replay").innerText()).split("/")[0]);
	const n = await count();
	await button("前一根").click();
	expect(await count()).toBe(n - 1);
	await button("下一根").click();
	expect(await count()).toBe(n);
	await button("回到最新").click();
	await button("重播").click();
	await expect.poll(count).toBeGreaterThan(35);
	await button("暫停").click();
	await expect(page.getByTestId("plot")).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await nav("策略工坊");
	await page.getByLabel("商品與來源").selectOption(`${symbol}/local-trial`);
	if (isMobile) await page.locator(".shelfToggle").tap();
	await page.getByLabel("策略分類").selectOption("價格行為");
	await expect(page.locator(".preset")).toHaveCount(8);
	await page
		.locator(".preset button")
		.filter({ hasText: "市場結構趨勢追蹤" })
		.click();
	await button("一鍵回測").click();
	await expect(page.getByText("patterns.jsonl.gz")).toBeVisible({
		timeout: 15000,
	});
	expect(errors).toEqual([]);
});
