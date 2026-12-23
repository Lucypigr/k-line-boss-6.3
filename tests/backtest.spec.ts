import { expect, test } from "@playwright/test";
test("research run, report, ledger CSV and historical replay", async ({
	page,
	isMobile,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const symbol = isMobile ? "TOUCHTEST" : "SIMTEST";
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
	await page.getByRole("button", { name: "回測中心", exact: true }).click();
	await page.getByLabel("商品與來源").selectOption(`${symbol}/local-trial`);
	await page.getByLabel("快線").fill("5");
	await page.getByText("成交模型與成本").click();
	await page.getByLabel("滑價 bp").fill("3");
	const submit = page.getByRole("button", { name: "執行回測" });
	if (isMobile) await submit.tap();
	else await submit.click();
	await expect(page.getByTestId("plot")).toBeVisible({ timeout: 20000 });
	await expect(page.getByText("績效與費用")).toBeVisible();
	await expect(page.locator(".btScroll tbody tr").first()).toContainText("買");
	const download = page.waitForEvent("download");
	await page.getByText("ledger.csv").click();
	expect((await download).suggestedFilename()).toBe("ledger.csv");
	const first = await page.locator(".btStats").first().textContent();
	const old = await page.getByText(/依原版本重跑/).innerText();
	await page.getByText(/依原版本重跑/).click();
	await expect(page.getByText(/依原版本重跑/)).not.toHaveText(old);
	await expect(page.locator(".btStats").first()).toHaveText(first ?? "");
	await page.reload();
	if (isMobile) await page.getByLabel("開啟選單").tap();
	await page.getByRole("button", { name: "回測中心", exact: true }).click();
	await expect(page.getByTestId("plot")).toBeVisible();
	await page.getByRole("button", { name: "資金帳本", exact: true }).click();
	await expect(page.locator(".btScroll tbody tr").first()).toContainText(
		"10,000",
	);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	expect(errors).toEqual([]);
});
