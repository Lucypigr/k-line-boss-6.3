export const labels = {
	queued: "排隊中",
	running: "執行中",
	done: "檢查通過",
	failed: "檢查失敗",
};
export type Job = {
	id: number;
	created: string;
	status: keyof typeof labels;
	error: string | null;
};
export type Market = "TW" | "US" | "CRYPTO";
export type Catalog = {
	markets: { id: Market; active: boolean }[];
	storage: string[];
	live: false;
	paper: false;
	mode: "RESEARCH";
};
export async function request<T>(path: string, method = "GET"): Promise<T> {
	const response = await fetch(`/api/${path}`, {
		method,
		headers: { "X-QuantLab": "research" },
		signal: AbortSignal.timeout(8000),
	});
	if (!response.ok)
		throw Error(
			[401, 403].includes(response.status)
				? "未獲授權，請確認安全連線。"
				: response.status === 409
					? "已有檢查正在執行。"
					: "服務暫時無法使用。",
		);
	return response.json();
}
export async function snapshot() {
	const [health, catalog, jobs] = await Promise.all([
		request<{ version: string; status: string }>("health"),
		request<Catalog>("capabilities"),
		request<Job[]>("jobs"),
	]);
	if (
		health.status !== "ok" ||
		catalog.live !== false ||
		catalog.paper !== false ||
		catalog.mode !== "RESEARCH"
	)
		throw Error("工作站狀態不符，已停止操作。");
	return { health, catalog, jobs };
}
