import { test, expect } from "@playwright/test";
test("lab offline research through normal entry and export", async ({
	page,
	isMobile,
}) => {
	await page.goto("/");
	const entry = page
		.getByRole("button", { name: "特殊策略實驗室", exact: true })
		.first();
	if (isMobile) await entry.tap();
	else await entry.click();
	const root = page.locator(".labRoot");
	await root.getByLabel("每側商品數").fill("1");
	await root.getByText("商品範圍與離線匯入").click();
	const file = root.locator("input[type=file]");
	await file.setInputFiles({
		name: "bad.json",
		mimeType: "application/json",
		buffer: Buffer.from("invalid"),
	});
	await root.getByText("開始回測").click();
	await expect(root.getByRole("status")).toContainText("Error");
	const t = Date.UTC(2026, 2, 1) / 3600000;
	const bars = Array.from({ length: 770 }, (_, i) => [
		t - 24 + i,
		100,
		100,
		10,
		100,
		101,
		99,
		100,
		0,
		1,
		100,
	]);
	await file.setInputFiles({
		name: "fixture.json",
		mimeType: "application/json",
		buffer: Buffer.from(JSON.stringify({ AUSDT: bars, BUSDT: bars })),
	});
	await root.getByText("開始回測").click();
	await expect(root.locator(".labReport")).toContainText("淨收益");
	await expect(root.locator("h2 [data-up]")).toHaveCSS(
		"writing-mode",
		"horizontal-tb",
	);
	expect(
		(await root.locator("h2 [data-up]").boundingBox())?.width,
	).toBeGreaterThan(70);
	await root.getByText(/排名證據/).click();
	await expect(root.getByLabel("排名日期")).toBeVisible();
	await root.getByText(/交易帳本/).click();
	await expect(root.locator(".labTrade").first()).toContainText("建倉");
	expect(
		await root.evaluate((x) => x.scrollWidth <= x.clientWidth),
	).toBeTruthy();
	const download = page.waitForEvent("download");
	await root.getByText("下載完整報告 JSON").click();
	expect((await download).suggestedFilename()).toContain("fade");
});
test("choose a per-slot RSI short and inspect a real worker fill on synthetic bars", async ({
	page,
	isMobile,
}) => {
	await page.goto("/");
	await page
		.getByRole("button", { name: "特殊策略實驗室", exact: true })
		.first()
		.click();
	const root = page.locator(".labRoot");
	const preset = root.getByRole("button", { name: "只空 RSI 超買" });
	if (isMobile) await preset.tap();
	else await preset.click();
	await expect(root.getByLabel("每倉比例 %")).toHaveValue("5");
	await expect(root.getByLabel("RSI 門檻")).toHaveValue("70");
	await root.getByText("商品範圍與離線匯入").click();
	const t = Date.UTC(2026, 2, 1) / 3600000;
	const bars = Array.from({ length: 820 }, (_, i) => [
		t - 72 + i,
		100,
		100 + i / 100,
		10,
		100,
		103,
		99,
		100,
		0,
		1,
		100,
	]);
	const db = Object.fromEntries(
		Array.from({ length: 10 }, (_, i) => ["FIX" + i + "USDT", bars]),
	);
	await root
		.locator("input[type=file]")
		.setInputFiles({
			name: "fixture.json",
			mimeType: "application/json",
			buffer: Buffer.from(JSON.stringify(db)),
		});
	await root.getByText("開始回測").click();
	await expect(root.locator(".labReport")).toContainText("同輪再進場");
	await root.getByText(/交易帳本/).click();
	await expect(root.locator(".labTrade").first()).toContainText("RSI 100");
	expect(
		await root.evaluate((x) => x.scrollWidth <= x.clientWidth),
	).toBeTruthy();
});

test("combine two entry checks and use U protection in the browser worker", async ({
	page,
	isMobile,
}) => {
	await page.goto("/");
	await page
		.getByRole("button", { name: "特殊策略實驗室", exact: true })
		.first()
		.click();
	const root = page.locator(".labRoot");
	const preset = root.getByRole("button", { name: "只空 RSI 超買" });
	if (isMobile) await preset.tap();
	else await preset.click();
	await expect(root.getByLabel("每倉比例 %")).toHaveValue("5");
	await expect(root.getByLabel("RSI 門檻")).toHaveValue("70");
	await root.getByRole("button",{name:"＋ 新增指標條件"}).click()
 await root.getByLabel("入場條件組合").selectOption("OR")
 await root.getByLabel("入場條件組合").selectOption("AND")
 await root.getByLabel("指標 1",{exact:true}).selectOption("volume")
 await root.getByLabel("條件門檻").fill("1")
 await root.getByLabel("停損單位").selectOption("u")
 await root.getByLabel("停利單位").selectOption("u")
 await expect(root.getByLabel("每倉停損 U")).toHaveValue("10")
 await expect(root.getByLabel("每倉停利 U")).toHaveValue("20")
 await root.getByText("商品範圍與離線匯入").click();
	const t = Date.UTC(2026, 2, 1) / 3600000;
	const bars = Array.from({ length: 820 }, (_, i) => [
		t - 72 + i,
		100,
		100 + i / 100,
		10,
		100,
		103,
		99,
		100,
		0,
		1,
		100,
	]);
	const db = Object.fromEntries(
		Array.from({ length: 10 }, (_, i) => ["FIX" + i + "USDT", bars]),
	);
	await root
		.locator("input[type=file]")
		.setInputFiles({
			name: "fixture.json",
			mimeType: "application/json",
			buffer: Buffer.from(JSON.stringify(db)),
		});
	await root.getByText("開始回測").click();
	await expect(root.locator(".labReport")).toContainText("同輪再進場");
	await root.getByText(/交易帳本/).click();
	await expect(root.locator(".labTrade").first()).toContainText("停損價");await expect(root.locator(".labTrade").first()).toContainText("成交額比前期均值");
	expect(
		await root.evaluate((x) => x.scrollWidth <= x.clientWidth),
	).toBeTruthy();
});
