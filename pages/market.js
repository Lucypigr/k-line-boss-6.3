export const frames = {
	"1m": 60,
	"5m": 300,
	"15m": 900,
	"1h": 3600,
	"4h": 14400,
	"1d": 86400,
};
export async function history(
	{ symbol, frame, start, end },
	file,
	signal,
	set,
) {
	const a = Date.parse(start),
		b = Date.parse(end) + 86400000,
		step = frames[frame] * 1000;
	if (
		!/^[A-Z0-9]{3,40}$/.test(symbol) ||
		!Number.isFinite(a + b) ||
		a >= b ||
		b > Date.now()
	)
		throw Error("請輸入現貨交易對與已結束的 UTC 日期。");
	if ((b - a) / step > 12000)
		throw Error("網頁版單次上限 12,000 根，請縮短日期或改用較長週期。");
	let raw = [];
	if (file) {
		if (file.size > 6000000) throw Error("CSV 上限 6 MB。");
		const lines = (await file.text()).trim().split(/\r?\n/);
		if (
			lines.shift().trim().toLowerCase() !==
			"timestamp,open,high,low,close,volume"
		)
			throw Error("請檢查 CSV 標題與欄位順序。");
		raw = lines
			.map((line) => line.trim().split(","))
			.map(([t, ...v]) => [Number(t) * (t.length === 10 ? 1000 : 1), ...v])
			.filter((x) => x[0] >= a && x[0] < b);
	} else {
		for (let t = a; t < b; t += 1000 * step) {
			set("取得 Binance 已收盤行情 · " + raw.length + " 根");
			const q = new URLSearchParams({
				symbol,
				interval: frame,
				startTime: t,
				endTime: Math.min(t + 1000 * step, b) - 1,
				limit: 1000,
			});
			const r = await fetch(
				"https://data-api.binance.vision/api/v3/klines?" + q,
				{ signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]) },
			);
			if (!r.ok)
				throw Error(
					"Binance 回應 " + r.status + "，請確認商品或改用授權 CSV。",
				);
			const rows = await r.json();
			raw.push(...rows.map((row) => row.slice(0, 6)));
			if (t + 1000 * step < b)
				await new Promise((resolve) => setTimeout(resolve, 400));
		}
	}
	if (
		raw.length !== (b - a) / step ||
		raw.some(
			([t, ...v], i) =>
				t !== a + i * step ||
				v.length !== 5 ||
				v.some((x) => !x.trim() || !Number.isFinite(+x)) ||
				Math.min(...v.slice(0, 4)) <= 0 ||
				+v[4] < 0 ||
				+v[1] < Math.max(+v[0], +v[3]) ||
				+v[2] > Math.min(+v[0], +v[3]),
		)
	)
		throw Error("行情不完整或有異常。請檢查期間、UTC 順序與週期，未補值。");
	return raw;
}
