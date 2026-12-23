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

test("mobile builder, native clocks, evidence and archived candles survive reload", async ({
	page,
	isMobile,
}) => {
	test.setTimeout(90000);
	const end = Date.UTC(2025, 3, 1, 12);
	await page.clock.setFixedTime(end);
	let calls = 0;
	await page.route("**/api/scanner/quotes/**", async (route) => {
		const u = new URL(route.request().url());
		if (u.pathname.endsWith("time"))
			return route.fulfill({ json: { serverTime: end } });
		if (u.pathname.endsWith("24hr"))
			return route.fulfill({
				json: [{ symbol: "DEMOUSDT", count: 200, quoteVolume: "1550" }],
			});
		const start = Number(u.searchParams.get("startTime")),
			stop = Number(u.searchParams.get("endTime")) + 1;
		calls++;
		const data = [];
		for (let t = start; t < stop; t += 900000) {
			const c = t < end - 16 * 900000 ? 100 : 110;
			data.push([
				t,
				...(t === end - 900000
					? [107, 113, 106, 112]
					: t === end - 1800000
						? [110, 111, 107, 108]
						: [c, c + 1, c - 1, c]),
				5,
			]);
		}
		return route.fulfill({ json: data });
	});
	const root = page.locator(".scanRoot");
	const act = async (name: string) => {
		const b = page.getByRole("button", { name, exact: true }).first();
		if (isMobile) await b.tap();
		else await b.click();
	};
	await page.goto("/");
	await act("市場掃描器");
	await root.getByLabel("指標或策略").selectOption("preset14");
	await expect(root.getByLabel("掃描週期")).toHaveValue("15m");
	await root.getByText("編輯條件與參數").click();
	await act("OR 任一");
	await act("下移");
	await expect(root.getByLabel("條件週期").first()).toHaveValue("15m");
	await root.getByLabel("訊號有效期").first().selectOption("recent");
	await root.getByLabel("有效根數 N").fill("2");
	await act("新增條件");
	await act("MACD");
	await expect(root.getByLabel("條件週期")).toHaveCount(3);
	await root.getByLabel("移除條件").first().click();
	await root.getByLabel("指標或策略").selectOption("preset15");
	await expect(root.getByLabel("條件週期")).toHaveCount(4);
	await root.getByText("編輯條件與參數").click();
	await act("開始掃描");
	await expect(root.locator(".scanRow")).toContainText("新觸發", {
		timeout: 15000,
	});
	await act("K 線與證據");
	await expect(root.locator(".scProof canvas").first()).toBeAttached();
	await expect(root.locator(".scLegend")).toContainText("100.6");
	await expect(root.locator(".scLegend")).toContainText("100.2");
	await root.locator(".scTabs").first().locator("button").nth(1).click();
	await expect(root.locator(".scProof")).toContainText("看漲吞噬");
	await root.locator(".scTabs").first().locator("button").nth(2).click();
	await expect(root.locator(".scLegend")).toContainText("DIF");
	await expect(root.locator(".scLegend")).toContainText("柱差");
	await act("儲存條件與行情快照");
	await expect(root.getByText("快照已儲存")).toBeVisible();
	const before = calls;
	await page.reload();
	await act("市場掃描器");
	await root.getByText(/我的掃描 ·/).click();
	await root.getByText(/已儲存行情快照 ·/).click();
	await root.getByRole("button", { name: /DEMOUSDT · 15m/ }).click();
	await expect(root.locator(".scProof canvas").first()).toBeAttached();
	await expect(root.getByText(/歷史快照 · 新觸發/)).toBeVisible();
	expect(calls).toBe(before);
	expect(
		await root.evaluate((x) => x.scrollWidth <= x.clientWidth),
	).toBeTruthy();
});

test("compose from the first screen without opening advanced settings", async ({
	page,
	isMobile,
}) => {
	await page.goto("/");
	const root = page.locator(".scanRoot");
	const press = async (name: string) => {
		const b = page.getByRole("button", { name, exact: true }).first();
		if (isMobile) await b.tap();
		else await b.click();
	};
	await press("市場掃描器");
	await root.getByLabel("指標或策略").selectOption({ label: "突破壓力線" });
	await expect(root.locator(".scEdit")).not.toHaveAttribute("open", "");
	await expect(root.getByRole("button", { name: "新增條件" })).toBeVisible();
	await press("OR 任一");
	await press("新增條件");
	await root.getByLabel("選擇 K 線型態").selectOption("多頭孕線");
	const summary = root.locator(".scanRule").first();
	await expect(summary).toContainText("壓力");
	await expect(summary).toContainText("OR");
	await expect(summary).toContainText("多頭孕線");
	await press("AND 全部");
	await press("新增條件");
	await press("上穿趨勢線");
	await expect(summary).toContainText("AND");
	await expect(summary).toContainText("趨勢線");
	await expect(root.locator(".scEdit")).not.toHaveAttribute("open", "");
	expect(await root.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	);
});

test("radar to proximity, industry members, performance and private risk gate", async ({
	page,
	isMobile,
}) => {
	test.setTimeout(80000);
	const end = Date.UTC(2026, 1, 5, 15);
	await page.clock.setFixedTime(end);
	await page.route("**/api/scanner/quotes/**", async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname.endsWith("time"))
			return route.fulfill({ json: { serverTime: end } });
		if (url.pathname.endsWith("24hr"))
			return route.fulfill({
				json: [{ symbol: "BTCUSDT", quoteVolume: "11111", count: 300 }],
			});
		return route.fulfill({
			json: Array.from({ length: 300 }, (_, i) => [
				end + (i - 300) * 3600000,
				"100",
				"100.5",
				"99",
				i === 299 ? "100.4" : "100",
				i === 299 ? "200" : "100",
			]),
		});
	});
	await page.goto("/");
	await page.getByRole("button", { name: "市場掃描器", exact: true }).click();
	const root = page.locator(".scanRoot");
	const hit = async (name: string) => {
		const b = root.getByRole("button", { name, exact: true }).first();
		if (isMobile) await b.tap();
		else await b.click();
	};
	await root.getByLabel("指標或策略").selectOption({ label: "突破壓力線" });
	await hit("策略觀察");
	await hit("儲存目前觀察");
	await hit("市場雷達");
	await hit("開始掃描");
	await expect(root.locator(".scanRow").first()).toContainText("接近觸發", {
		timeout: 15000,
	});
	await expect(root.locator(".rb")).toContainText("100.00%");
	await root.getByText(/族群強弱/).click();
	await root.locator(".rbGroup").first().click();
	await root.getByText("目前值、目標與失效條件").click();
	await expect(root.locator(".rbCheck")).toContainText("100.5");
	await hit("一鍵回測");
	await expect(root.getByText(/事件式回測 ·/)).toBeVisible();
	await hit("績效分析");
	await expect(root.getByLabel("策略淨值走勢")).toBeVisible();
	await expect
		.poll(
			async () => (await root.getByLabel("策略淨值走勢").boundingBox())?.width,
		)
		.toBeGreaterThan(230);
	await page.reload();
	await page.getByRole("button", { name: "市場掃描器", exact: true }).click();
	await hit("績效分析");
	await expect(root.getByText(/BTCUSDT · 1h/).first()).toBeVisible();
	await hit("交易管理");
	await hit("開啟私人交易中心");
	await expect(page.getByText("RESEARCH · 未連接")).toBeVisible();
	await expect(page.getByLabel("每日虧損上限")).toBeVisible();
});
