export type Series = { symbol: string; frame: string; source: string };
export type Dataset = Series & {
	start: string;
	end: string;
	count: number;
	gaps: number;
	bytes: number;
	version: number;
};
export type Transfer = {
	id: number;
	spec: {
		symbol: string;
		frame: string;
		start: string;
		end: string;
		refresh: boolean;
	};
	progress: number;
	total: number;
	skipped: number;
	status: string;
	error: string | null;
};
export type Overview = {
	watch: string[];
	datasets: Dataset[];
	jobs: Transfer[];
	frames: string[];
};
export type Symbols = {
	items: {
		symbol: string;
		base: string;
		currency: string;
		status: string;
		tick: string;
		lot: string;
	}[];
	total: number;
};
export type QA = Record<string, number>;
export type Manifest = {
	id: number;
	start: string;
	end: string;
	rights: string;
	created: string;
	digest: string;
	raw: string;
	origin: string;
	rows: number;
	qa: {
		file?: QA;
		cross: Record<string, { compared: number; mismatch: number }>;
	} & QA;
};
export type ImportResult = { qa: QA; versions: { unchanged: boolean }[] };
export const fields = ["timestamp", "open", "high", "low", "close", "volume"];
const captions: Record<string, string> = {
	timestamp: "時間錯誤",
	ohlc: "價格異常",
	volume: "成交量異常",
	unfinished: "未收盤",
	input: "讀取",
	accepted: "有效",
	duplicate: "重複",
	conflict: "衝突",
	gaps: "缺漏",
	overlap: "既有相同",
	revised: "修訂",
};
export function describeQuality(q: QA) {
	return Object.entries(q)
		.filter(([, v]) => typeof v === "number")
		.map(([k, v]) => [captions[k] || k, v].join(" "))
		.join(" · ");
}
const problems: Record<string, string> = {
	storage_unavailable: "無法讀取分區，請檢查磁碟或還原備份",
	http_404: "尚無檔案，請核對商品、日期與上市時間",
	http_403: "來源拒絕存取",
	http_451: "此地區無法使用來源",
	http_network: "網路連線失敗",
	rate_limited: "來源限速，請稍後重試",
	checksum: "官方校驗失敗，已停止寫入",
	exchange_info: "無法取得官方清單，可直接輸入交易對",
	busy: "另一項下載正在執行",
	mapping: "請核對欄名，六個欄位不可重複",
	invalid_file: "無法解析檔案，請確認格式",
	oversized: "檔案超過 8 MiB",
	too_many_rows: "單次限 10 萬筆",
	narrow_range: "請縮小查詢期間",
};
export function message(code: string) {
	return problems[code] || code;
}
export async function market<T>(path: string, body?: unknown): Promise<T> {
	const res = await fetch(`/api/market/${path}`, {
		method: body ? "POST" : "GET",
		headers: { "Content-Type": "application/json", "X-QuantLab": "research" },
		body: body ? JSON.stringify(body) : undefined,
		signal: AbortSignal.timeout(120000),
	});
	const data = await res.json();
	if (!res.ok)
		throw Error(
			data.detail?.qa
				? `無有效資料 · ${describeQuality(data.detail.qa)}`
				: typeof data.detail === "string"
					? message(data.detail)
					: "請檢查交易對、日期與來源授權",
		);
	return data;
}
export async function encoded(file: File) {
	if (file.size > 8388608) throw Error(message("oversized"));
	const bytes = new Uint8Array(await file.arrayBuffer());
	let s = "";
	for (let i = 0; i < bytes.length; i += 16384)
		s += String.fromCharCode(...bytes.subarray(i, i + 16384));
	return btoa(s);
}
