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
	await root.locator("input[type=file]").setInputFiles({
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
	await root.getByRole("button", { name: "＋ 新增指標條件" }).click();
	await root.getByLabel("入場條件組合").selectOption("OR");
	await root.getByLabel("入場條件組合").selectOption("AND");
	await root.getByLabel("指標 1", { exact: true }).selectOption("volume");
	await root.getByLabel("條件門檻").fill("1");
	await root.getByLabel("停損單位").selectOption("u");
	await root.getByLabel("停利單位").selectOption("u");
	await expect(root.getByLabel("每倉停損 U")).toHaveValue("10");
	await expect(root.getByLabel("每倉停利 U")).toHaveValue("20");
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
	await root.locator("input[type=file]").setInputFiles({
		name: "fixture.json",
		mimeType: "application/json",
		buffer: Buffer.from(JSON.stringify(db)),
	});
	await root.getByText("開始回測").click();
	await expect(root.locator(".labReport")).toContainText("同輪再進場");
	await root.getByText(/交易帳本/).click();
	await expect(root.locator(".labTrade").first()).toContainText("停損價");
	await expect(root.locator(".labTrade").first()).toContainText(
		"成交額比前期均值",
	);
	expect(
		await root.evaluate((x) => x.scrollWidth <= x.clientWidth),
	).toBeTruthy();
});

test("native multi-frame evidence, saved copy and missing candles", async ({
	page,
	isMobile,
}) => {
	await page.goto("/#lab");
	const root = page.locator(".labRoot");
	const click = async (name: string) => {
		const button = root.getByRole("button", { name, exact: true }).first();
		if (isMobile) await button.tap();
		else await button.click();
	};
	await click("前 10 全開");
	await root.getByLabel("每側商品數").fill("1");
	await root.getByLabel("條件範本").selectOption({ index: 1 });
	await root.getByText(/我的實驗策略/).click();
	await root.getByPlaceholder("輸入策略名稱").fill("測試");
	await click("另存新版本");
	await click("返回簡易入場");
	await click("複製編輯");
	await expect(root.locator(".fxCard")).toHaveCount(2);
	await root.getByText("商品範圍與離線匯入").click();
	const file = root.locator("input[type=file]");
	const t = Date.UTC(2026, 2, 1) / 1000;
	const tape = {
		TESTUSDT: Array.from({ length: 780 }, (_, i) => [
			t / 3600 - 24 + i,
			100,
			100,
			500,
			100,
			101,
			99,
			100,
			0,
			1,
			100,
		]),
	};
	const upload = async (obj: unknown) =>
		file.setInputFiles({
			name: "test.json",
			mimeType: "application/json",
			buffer: Buffer.from(JSON.stringify(obj)),
		});
	await upload(tape);
	await click("開始回測");
	await expect(root.locator(".fxEvidence")).toContainText("缺少 4h");
	const bars = (sec: number) =>
		Array.from({ length: Math.floor((744 * 3600) / sec) + 180 }, (_, i) => [
			t + (i - 180) * sec,
			100,
			103,
			97,
			100 + Math.sin(i),
			5,
			500,
		]);
	await upload({
		tape,
		frames: { TESTUSDT: { "4h": bars(14400), "15m": bars(900) } },
	});
	await click("開始回測");
	const ev = root.locator(".fxEvidence");
	await expect(ev.locator("svg")).toBeVisible();
	await ev.locator("button[data-on]").last().click();
	await expect(ev).toContainText("看跌吞噬");
	await expect(ev).toContainText("資料不足 0");
	expect(
		await root.evaluate((x) => x.scrollWidth <= x.clientWidth),
	).toBeTruthy();
});
