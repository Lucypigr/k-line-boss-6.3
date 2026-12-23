import { expect, test } from "@playwright/test";
test("pre-register, inspect evidence and unlock once", async ({
	page,
	isMobile,
}) => {
	test.setTimeout(90000);
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const symbol = isMobile ? "EVMOB" : "EVDESK";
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
	const headers = { "X-QuantLab": "research" };
	const launch = await page.request.post("/api/research", {
		headers,
		data: {
			hypothesis: symbol,
			markets: [{ symbol, frame: "5m", source: "local-lab" }],
			strategies: ["EMA"],
			start: "2024-01-01",
			validation: "2024-01-05",
			holdout: "2024-01-08",
			end: "2024-01-11",
			axes: [{ path: "EMA.left.n", values: [4, 7, 10] }],
		},
	});
	expect(launch.ok()).toBeTruthy();
	const { id } = await launch.json();
	await expect
		.poll(
			async () =>
				(await (await page.request.get(`/api/research/${id}`)).json()).status,
			{ timeout: 40000 },
		)
		.toBe("done");
	await page.goto("/?mode=pro");
	const press = (name: string) => {
		const b = page.getByRole("button", { name, exact: true });
		return isMobile ? b.tap() : b.click();
	};
	if (isMobile) await page.getByLabel("開啟選單").tap();
	await press("研究中心");
	// Exercise delayed history details after guided research has created evidence.
	await page.route(
		/\/api\/evidence\/\d+$/,
		async (route) => {
			const response = await route.fetch();
			await new Promise((resolve) => setTimeout(resolve, 550));
			await route.fulfill({ response });
		},
		{ times: 1 },
	);
	await press("統計驗證");
	await expect(
		page.getByLabel("證據紀錄").locator("option").first(),
	).toBeAttached();
	await expect(
		page.getByText("衍生版本").or(page.getByLabel("來源研究")),
	).toBeVisible();
	await press("新增驗證");
	await page.getByLabel("來源研究").selectOption(String(id));
	await page
		.getByLabel("窗口方式")
		.selectOption(isMobile ? "rolling" : "anchored");
	for (const [label, val] of [
		["訓練天數", "2"],
		["測試天數", "1"],
		["清除天數", "0"],
		["隔離天數", "1"],
		["模擬次數", "100"],
	])
		await page.getByLabel(label).fill(val);
	await page.getByLabel("最終保留起日").fill("2024-01-10");
	await press("凍結候選與規則");
	await press("執行開發期分析");
	await expect(page.getByLabel("不重疊窗口淨值")).toBeVisible({
		timeout: 20000,
	});
	expect(
		await page
			.getByLabel("不重疊窗口淨值")
			.evaluate((el) => el.getBoundingClientRect().height),
	).toBeGreaterThan(110);
	for (const stage of ["解鎖樣本外", "解鎖最終保留"]) {
		const button = page.getByRole("button", { name: stage, exact: true });
		await expect(button).toBeDisabled({ timeout: 18000 });
		await page.getByRole("checkbox").check();
		await press(stage);
	}
	await expect(page.getByLabel("最終保留淨值")).toBeVisible({ timeout: 18000 });
	await expect(page.locator(".evBadge")).toHaveText(/證據不足|已淘汰/);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	const download = page.waitForEvent("download");
	await page.getByRole("link", { name: "JSON", exact: true }).click();
	expect((await download).suggestedFilename()).toMatch(/evidence-\d+.json/);
	await press("衍生版本");
	await expect(page.getByLabel("驗證假設")).toHaveValue(symbol);
	expect(errors).toEqual([]);
});
