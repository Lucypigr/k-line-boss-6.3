import type { Program } from "./RuleEditor";
import type { Dataset, Overview, Series } from "./market";
import type { Job, Report } from "./Backtest";
import { market, message } from "./market";

export type Choice = {
	key: string;
	program: Program;
	risk: string;
	version?: number;
	spec?: Report["spec"];
};
type Revision = {
	id: number;
	version: number;
	spec: Report["spec"] & { program: Program };
};
type Plan = {
	hypothesis: string;
	markets: Series[];
	strategies: string[];
	start: string;
	end: string;
	validation: string;
	holdout: string;
	axes: { path: string; values: unknown[] }[];
};
export type Study = {
	id: number;
	plan: Plan;
	status: string;
	reason: string;
	count: number;
	completed: number;
	candidates: number;
};
type Link = {
	experiment: number;
	evidence: number | null;
	error: string | null;
};
type Summary = { id: number; experiment: number; state: string; stage: string };
type Stats = Report["stats"];
export type Evidence = Summary & {
	hash: string;
	error?: string;
	plan: Plan;
	candidate: { spec: Report["spec"]; seq: number };
	result?: {
		validation: Stats;
		train: Stats;
		walk: {
			stable?: number;
			total?: number;
			valid: number;
			curve: number[][];
			reason?: string;
		};
		deflated: { dsr?: number };
		cscv: { pbo?: number };
		neighbors: { share?: number };
		oos?: { stats: Stats };
		final?: { stats: Stats };
		reviews: Record<
			string,
			{ state: string; failed: string[]; missing: string[] }
		>;
	};
};
export type Book = {
	choices: Choice[];
	data: Dataset[];
	jobs: Job[];
	studies: Study[];
	evidence: Summary[];
	links: Link[];
};
export async function api<T>(path: string, body?: unknown): Promise<T> {
	const r = await fetch(`/api/${path}`, {
		method: body ? "POST" : "GET",
		headers: { "Content-Type": "application/json", "X-QuantLab": "research" },
		body: JSON.stringify(body),
	});
	const data = await r.json();
	if (!r.ok)
		throw Error(
			typeof data.detail === "string"
				? message(data.detail)
				: "請檢查商品、日期與資金設定",
		);
	return data;
}
export async function library(): Promise<Book> {
	const [o, l, jobs, studies, evidence, links] = await Promise.all([
		market<Overview>("overview?equities=true"),
		api<{ templates: Choice[]; versions: Revision[] }>("strategies"),
		api<Job[]>("backtests"),
		api<Study[]>("research"),
		api<Summary[]>("evidence"),
		api<Link[]>("guided"),
	]);
	return {
		data: o.datasets,
		choices: [
			...l.templates,
			...l.versions.map((v) => ({
				key: `v${v.id}`,
				program: v.spec.program,
				version: v.version,
				spec: v.spec,
				risk: "已儲存的規則，沿用原交易假設",
			})),
		],
		jobs,
		studies,
		evidence,
		links,
	};
}
export const id = (d: Series) => [d.symbol, d.source, d.frame].join("/");
export const group = (d: Series): "TW" | "CRYPTO" | "US" =>
	/^eq-T(WSE|PEX)/.test(d.source)
		? "TW"
		: d.source.startsWith("eq-")
			? "US"
			: "CRYPTO";
export const amount = (d: Series) => (group(d) === "TW" ? 5000000 : 100000);
export const initialRange = (d: Dataset) => {
	const days =
		({ "1m": 60, "5m": 120, "15m": 180 } as Record<string, number>)[d.frame] ??
		366;
	return {
		start: d.start.slice(0, 10),
		end: new Date(
			Math.min(Date.parse(d.end), Date.parse(d.start) + days * 86400000) - 1,
		)
			.toISOString()
			.slice(0, 10),
	};
};
export const starter: Dataset = {
	symbol: "BTCUSDT",
	source: "binance",
	frame: "1h",
	start: "2024-01-01",
	end: "2025-01-01",
	count: 0,
	bytes: 0,
	version: 0,
	gaps: 0,
};
export const label = (d: Series) =>
	[d.symbol, d.frame, d.source.replace("eq-", "")].join(" · ");
export const short = (x?: number | null) =>
	x == null
		? "未提供"
		: x.toLocaleString("zh-TW", { maximumFractionDigits: 2 });
export const percent = (x?: number | null) =>
	x == null ? "尚無資料" : `${short(x * 100)}%`;
export const status: Record<string, string> = {
	queued: "排隊中",
	running: "執行中",
	cancelling: "停止中",
	done: "已完成",
	cancelled: "已取消",
	failed: "失敗",
	paused: "已暫停",
};
export const idle = async () => new Promise((done) => setTimeout(done, 850));
export type Target = {
	kind: "backtests" | "research" | "evidence";
	id: number;
};
export type Outcome = {
	target: Target;
	run?: Report;
	study?: Study;
	proof?: Evidence;
	reason?: string;
};
export async function readResult(
	target: Target,
	progress: (msg: string) => void,
): Promise<Outcome | null> {
	const j = target.id;
	if (target.kind === "backtests") {
		const job = (await api<Job[]>("backtests")).find((x) => x.id === j);
		if (!job) throw Error("找不到這筆回測");
		if (job.status === "done")
			return { target, run: await api<Report>(`backtests/${j}/report.json`) };
		if (["failed", "cancelled"].includes(job.status))
			throw Error(job.error || "回測已取消");
		progress(`模擬成交與計算成本 · ${job.progress}%`);
		return null;
	}
	let study: Study | undefined;
	let e = j;
	if (target.kind === "research") {
		const [jobs, links] = await Promise.all([
			api<Study[]>("research"),
			api<Link[]>("guided"),
		]);
		study = jobs.find((x) => x.id === j);
		if (!study) throw Error("找不到研究");
		if (["queued", "running", "cancelling"].includes(study.status)) {
			progress(`搜尋參數與事件式複核 · 已完成 ${study.completed} 組`);
			return null;
		}
		if (study.status !== "done")
			return { target, study, reason: study.reason || status[study.status] };
		const link = links.find((x) => x.experiment === j);
		if (!link || link.error)
			return {
				target,
				study,
				reason:
					link?.error ||
					"此研究未連結自動驗證，請到專業模式檢視試驗與驗證紀錄。",
			};
		if (!link.evidence) {
			progress("凍結候選與統計條件");
			return null;
		}
		e = link.evidence;
	}
	const proof = await api<Evidence>(`evidence/${e}`);
	if (
		proof.stage.startsWith("running-") ||
		(study && proof.stage === "frozen")
	) {
		progress("時序驗證、風險與穩健性分析中");
		return null;
	}
	return {
		target,
		study,
		proof,
		reason: proof.error || (!proof.result ? "尚未執行統計檢查" : undefined),
	};
}
export function summarize(out: Outcome) {
	const { run, proof, study } = out;
	const result = proof?.result;
	const stats = run?.stats ?? result?.validation;
	const spec = run?.spec ?? proof?.candidate.spec;
	const review = result?.reviews[proof?.stage ?? "study"];
	return {
		format: "quantlab-summary-1",
		symbol: spec?.symbol ?? study?.plan.markets[0].symbol,
		frame: spec?.frame ?? study?.plan.markets[0].frame,
		name: spec?.program?.name ?? spec?.strategy ?? study?.plan.hypothesis,
		basis: run ? "全期事件式回測" : "初步驗證",
		start: proof?.plan.validation ?? spec?.start,
		end: proof
			? new Date(Date.parse(proof.plan.holdout) - 86400000)
					.toISOString()
					.slice(0, 10)
			: spec?.end,
		state:
			review?.state ??
			(run ? "僅回測，尚未驗證" : (proof?.state ?? "證據不足")),
		total: stats?.total,
		dd: stats?.drawdown,
		trades: stats?.trades,
		cost: stats
			? (stats.fees ?? 0) + (stats.slippage ?? 0) + (stats.spread ?? 0)
			: null,
		oos: result?.oos?.stats.total,
		final: result?.final?.stats.total,
		stable: result?.walk.stable,
		robust: result?.neighbors.share,
		pbo: result?.cscv.pbo,
		dsr: result?.deflated.dsr,
		notes: [
			...(review?.failed ?? []),
			...(review?.missing ?? []),
			...(out.reason ? [out.reason] : []),
		],
		hash: run?.hash ?? proof?.hash,
	};
}
export function download(out: Outcome) {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(
		new Blob([JSON.stringify(summarize(out), null, 2)], {
			type: "application/json",
		}),
	);
	link.download = `QuantLab-${out.target.kind}-${out.target.id}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
