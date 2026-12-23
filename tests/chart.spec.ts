import { expect, test, type Page } from "@playwright/test";

async function load(page: Page, phone: boolean) {
	await page.goto("/?mode=pro");
	if (phone) await page.getByLabel("開啟選單").tap();
	await page.getByRole("button", { name: "技術圖表" }).click();
	await expect(page.getByTestId("plot")).toBeVisible();
}
test("interactive OHLCV, older page, crosshair and gestures", async ({
	page,
	isMobile,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const symbol = isMobile ? "MOBILEPAIR" : "DESKTOPPAIR";
	const csv = [
		"timestamp,open,high,low,close,volume",
		...Array.from(
			{ length: 900 },
			(_, i) => `${1704067200 + i * 60},10,16,7,${9 + (i % 6)},${i + 5}`,
		),
	].join("\n");
	const r = await page.request.post("/api/market/import", {
		headers: { "X-QuantLab": "research" },
		data: {
			symbol,
			frame: "1m",
			source: "synthetic",
			license_note: "CI synthetic fixture",
			authorized: true,
			fmt: "csv",
			content: Buffer.from(csv).toString("base64"),
		},
	});
	expect(r.ok()).toBeTruthy();
	await load(page, isMobile);
	await page.getByLabel("圖表來源").selectOption("local-synthetic");
	await page.getByLabel("圖表商品").selectOption(symbol);
	await page.getByRole("button", { name: "1m", exact: true }).click();
	await expect(page.getByTestId("coverage")).toContainText("600 / 900");
	await expect(page.getByTestId("close")).toHaveText("14");
	await expect(page.getByTestId("volume")).toHaveText("904");
	const plot = page.getByTestId("plot");
	const box = await plot.boundingBox();
	if (!box) throw Error("Missing chart");
	await plot.scrollIntoViewIfNeeded();
	const b = (await plot.boundingBox()) || box;
	const x = Math.round(b.x + b.width * 0.42),
		y = Math.round(b.y + 95);
	const initial = Number(await plot.getAttribute("data-visible"));
	if (isMobile) {
		const touch = await page.context().newCDPSession(page);
		const send = (
			type: "touchStart" | "touchMove" | "touchEnd",
			xs: number[],
		) =>
			touch.send("Input.dispatchTouchEvent", {
				type,
				touchPoints: xs.map((x, id) => ({ x, y, id })),
			});
		await send("touchStart", [x - 26, x + 26]);
		for (let dx = 30; dx <= 68; dx += 6)
			await send("touchMove", [x - dx, x + dx]);
		await send("touchEnd", []);
		await expect
			.poll(async () => Number(await plot.getAttribute("data-visible")))
			.toBeLessThan(initial);
		const before = await plot.getAttribute("data-left");
		await send("touchStart", [x]);
		for (let i = 1; i <= 8; i++) await send("touchMove", [x + i * 11]);
		await send("touchEnd", []);
		await expect.poll(() => plot.getAttribute("data-left")).not.toBe(before);
	} else {
		await page.mouse.move(x, y);
		await expect(page.getByTestId("volume")).not.toHaveText("904");
		await page.mouse.wheel(0, -120);
		await expect
			.poll(async () => Number(await plot.getAttribute("data-visible")))
			.toBeLessThan(initial);
		const before = await plot.getAttribute("data-left");
		await page.mouse.down();
		await page.mouse.move(x + 95, y, { steps: 8 });
		await page.mouse.up();
		await expect.poll(() => plot.getAttribute("data-left")).not.toBe(before);
	}
	await page.getByText("載入更早資料").click();
	await expect(page.getByTestId("coverage")).toContainText("900 / 900");
	await page.getByRole("button", { name: "5m", exact: true }).click();
	await expect(page.getByTestId("coverage")).toContainText("180 / 180");
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	expect(errors).toEqual([]);
});

test("indicator selection, MTF settings and persisted layout", async ({
	page,
	isMobile,
}) => {
	const csv = [
		"timestamp,open,high,low,close,volume",
		...Array.from(
			{ length: 300 },
			(_, i) => `${1704067200 + i * 60},10,16,7,${9 + (i % 6)},${i + 5}`,
		),
	].join("\n");
	const symbol = isMobile ? "MOBEDIT" : "DESKEDIT";
	const r = await page.request.post("/api/market/import", {
		headers: { "X-QuantLab": "research" },
		data: {
			symbol,
			frame: "1m",
			source: "edit",
			license_note: "CI synthetic fixture",
			authorized: true,
			fmt: "csv",
			content: Buffer.from(csv).toString("base64"),
		},
	});
	expect(r.ok()).toBeTruthy();
	await load(page, isMobile);
	await page.getByLabel("圖表來源").selectOption("local-edit");
	await page.getByLabel("圖表商品").selectOption(symbol);
	await page.getByRole("button", { name: "1m", exact: true }).click();
	await expect(page.getByTestId("coverage")).toContainText("300 / 300");
	await page.getByText("新增指標").click();
	await page.getByLabel("搜尋指標").fill("MACD");
	await page.locator(".option").filter({ hasText: "MACD" }).click();
	await page.getByLabel("快線").fill("7");
	await page.getByLabel("時間框架").selectOption("5m");
	await page.getByLabel("線條顏色").fill("#d3088b");
	await page.getByRole("button", { name: "套用參數" }).click();
	await expect(page.getByText("MACD 7 · 26 · 9")).toHaveCSS(
		"color",
		"rgb(211, 8, 139)",
	);
	await expect(page.getByText(/指數平滑異同移動平均 · 5m/)).toBeVisible();
	await page.getByLabel("隱藏 EMA").click();
	await page.getByLabel("移除 SMA").click();
	await page.getByText("儲存配置").click();
	await load(page, isMobile);
	await expect(page.getByLabel("顯示 EMA")).toBeVisible();
	await expect(page.getByLabel("設定 SMA")).toHaveCount(0);
	await expect(page.getByText("MACD 7 · 26 · 9")).toBeVisible();
	await expect(page.getByText("histogram")).toBeVisible();
	await page.getByLabel("顯示 EMA").click();
	await page.getByLabel("設定 MACD").click();
	await page.getByLabel("慢線").fill("90");
	await page.getByText("套用參數").click();
	await expect(page.getByText("資料不足或公式未定義")).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
});
