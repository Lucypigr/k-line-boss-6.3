import { expect, test } from "@playwright/test";
test("guided search, isolation, archive and portable report", async ({
	page,
	isMobile,
}) => {
	test.setTimeout(90000);
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const symbol = isMobile ? "GUIDEMOB" : "GUIDEDESK";
	let seed = 39,
		p = 700;
	const csv = [
		"timestamp,open,high,low,close,volume",
		...Array.from({ length: 288 * 11 }, (_, i) => {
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
	const press = async (name: string) => {
		const b = page.getByRole("button", { name, exact: true });
		if (isMobile) await b.tap();
		else await b.click();
	};
	const fits = async () =>
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	await page.goto("/");
	await page.getByLabel("商品與週期").selectOption(`${symbol}/local-lab/5m`);
	await fits();
	await press("選擇策略");
	await page.getByLabel("迄日").fill("2024-01-04");
	await press("一鍵研究");
	await expect(page.getByRole("alert")).toContainText("至少需要");
	await page.getByLabel("迄日").fill("2024-01-11");
	await press("一鍵研究");
	await expect(page.getByRole("heading", { name: "研究結果" })).toBeVisible({
		timeout: 55000,
	});
	await expect(page.locator(".review")).toContainText("未解鎖");
	await fits();
	const history = await (await page.request.get("/api/evidence")).json();
	const details = await (
		await page.request.get(`/api/evidence/${history[0].id}`)
	).json();
	expect(details.stage).toBe("study");
	expect(details.audit.map((x: { action: string }) => x.action)).toEqual([
		"freeze",
		"unlock-study",
		"study",
	]);
	await press("儲存策略");
	await expect(page.getByText(/已儲存至/)).toBeVisible();
	const download = page.waitForEvent("download");
	await press("匯出手機報告");
	const file = await (await download).path();
	await page.reload();
	await press("我的策略");
	await expect(page.locator(".list91").first()).toContainText(symbol);
	await page.locator(".list91").first().click();
	await press("只做回測");
	await expect(page.getByRole("heading", { name: "回測結果" })).toBeVisible({
		timeout: 15000,
	});
	await press("交易管理");
	await expect(page.getByText("RESEARCH · 未連接")).toBeVisible();
	await expect(page.locator(".spot option[value^=LIVE]:disabled")).toHaveCount(
		2,
	);
	await press("專業模式");
	await expect(page.getByText("工作站運作正常")).toBeVisible();
	await page.reload();
	await press("簡易模式");
	await expect(page.getByRole("heading", { name: "市場分析" })).toBeVisible();
	await page.goto("/m09-1/");
	await page.locator("#file").setInputFiles(file);
	await expect(page.locator("#title")).toContainText(symbol);
	await expect(page.locator("#metrics")).toContainText("淨報酬率");
	await fits();
	await page.locator("#file").setInputFiles({
		name: "bad.json",
		mimeType: "application/json",
		buffer: Buffer.from("{}"),
	});
	await expect(page.getByRole("alert")).toContainText("無法讀取");
	await expect(page.locator("#result")).toBeHidden();
	expect(errors).toEqual([]);
});
