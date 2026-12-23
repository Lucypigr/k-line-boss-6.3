import { Settings, Evidence, type Overlay } from "./Action";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	ChartSpline,
	SlidersHorizontal,
	Plus,
	Minus,
	Scan,
	Eye,
	EyeOff,
	Trash2,
	Save,
	CalendarDays,
	Database,
	RefreshCw,
	Search,
	X,
	Settings2,
	TriangleAlert,
	LockKeyhole,
} from "lucide-react";
import type { IChartApi } from "lightweight-charts";
import { market, type Dataset, type Overview } from "./market";
import {
	type Config,
	type View,
	type Line,
	type Meta,
	type Registry,
	frames,
	fmt,
	initial,
	merge,
	palette,
	query,
	restore,
	storage,
	timestamp,
} from "./chartApi";
import Plot, { tint } from "./Plot";
import "./chart.css";

function available(items: Dataset[], c: Config, frame: string) {
	return items.some(
		(d) =>
			d.symbol === c.symbol &&
			d.source === c.source &&
			frames.indexOf(d.frame) <= frames.indexOf(frame),
	);
}
function setup(focus?: Dataset) {
	const saved = restore();
	return focus
		? {
				...saved,
				symbol: focus.symbol,
				frame: focus.frame,
				source: focus.source,
				start: "",
				end: "",
			}
		: saved;
}
const labels: Record<string, string> = {
	n: "週期",
	fast: "快線",
	slow: "慢線",
	signal: "訊號",
	mult: "倍數",
	span: "長週期",
	shift: "位移",
	k: "K 平滑",
	d: "D 平滑",
	step: "加速步長",
	cap: "加速上限",
	window: "觀察期",
	bb: "布林倍數",
	kc: "通道倍數",
};
function Editor({
	line,
	m,
	save,
	close,
	frame,
}: {
	line: Line;
	m: Meta;
	save: (l: Line) => void;
	close: () => void;
	frame: string;
}) {
	const [draft, set] = useState(line);
	const form = useRef<HTMLFormElement>(null);
	useEffect(() => {
		form.current?.scrollIntoView({ block: "nearest" });
	}, []);
	const [error, fail] = useState("");
	return (
		<form
			className="studyEdit"
			ref={form}
			onSubmit={(e) => {
				e.preventDefault();
				const p = draft.params;
				if (p.fast >= p.slow || p.slow >= p.span || p.step > p.cap) {
					fail("請檢查快慢線順序或加速上限");
					return;
				}
				save(draft);
				close();
			}}
		>
			<p>{m.formula}</p>
			<p>
				輸入 {m.inputs.join(" · ")} ｜ {m.unit}
			</p>
			<div className="parameters">
				{Object.entries(m.params).map(([name, rule]) => (
					<label key={name}>
						{labels[name] || name}
						<input
							type="number"
							required
							min={rule.min}
							max={rule.max}
							step={rule.integer ? 1 : "any"}
							value={
								Number.isNaN(draft.params[name])
									? ""
									: (draft.params[name] ?? rule.default)
							}
							onChange={(e) =>
								set({
									...draft,
									params: { ...draft.params, [name]: e.target.valueAsNumber },
								})
							}
						/>
					</label>
				))}
				<label>
					時間框架
					<select
						value={draft.frame || ""}
						onChange={(e) =>
							set({ ...draft, frame: e.target.value || undefined })
						}
					>
						<option value="">跟隨圖表</option>
						{frames.slice(frames.indexOf(frame) + 1).map((f) => (
							<option key={f}>{f}</option>
						))}
					</select>
				</label>
				<label>
					線條顏色
					<input
						type="color"
						value={draft.color}
						onChange={(e) => set({ ...draft, color: e.target.value })}
					/>
				</label>
			</div>
			{error && <p className="bad">{error}</p>}
			<div className="tools">
				<button type="submit" className="accent">
					套用參數
				</button>
				<button type="button" onClick={close}>
					取消
				</button>
			</div>
		</form>
	);
}
export default function Charts({
	onInstrument,
	bounds,
	focus,
	manage,
}: {
	focus?: Dataset;
	onInstrument?: (x: Dataset, a: string, b: string) => void;
	bounds?: { start: string; end: string };
	manage: () => void;
}) {
	const [c, config] = useState<Config>(() => ({ ...setup(focus), ...bounds }));
	const [items, catalog] = useState<Dataset[]>(),
		[registry, register] = useState<Registry>();
	const [error, fail] = useState(""),
		[info, note] = useState(""),
		[rev, refresh] = useState(0);
	const [full, show] = useState<View>(),
		[loading, load] = useState(false),
		[cursor, hover] = useState(-1);
	useEffect(() => {
		const match =
			items?.find(
				(x) =>
					x.symbol === c.symbol && x.source === c.source && x.frame === c.frame,
			) ?? items?.find((x) => x.symbol === c.symbol && x.source === c.source);
		if (match && onInstrument)
			onInstrument({ ...match, frame: c.frame }, c.start, c.end);
	}, [items, c.symbol, c.source, c.frame, c.start, c.end, onInstrument]);
	const [search, find] = useState(""),
		[library, open] = useState(false),
		[dates, toggle] = useState(false),
		[editing, edit] = useState<number>();
	const [params, apply] = useState<Record<string, number> | null>(null);
	const [layers, selectLayers] = useState([
		"轉折",
		"結構",
		"區域",
		"突破",
		"通道",
		"楔形",
	]);
	const [pattern, queryPattern] = useState("");
	const [head, seek] = useState(0);
	const [playing, play] = useState(false);
	const total = full?.bars.length ?? 0;
	const count = head ? Math.min(head, total) : total;
	const jump = (i: number) => {
		play(false);
		hover(-1);
		seek(Math.max(1, Math.min(total, i)));
	};
	useEffect(() => {
		if (!playing || !total) return;
		if (count >= total) {
			play(false);
			return;
		}
		const timer = setTimeout(() => {
			hover(-1);
			seek(count + 1);
		}, 550);
		return () => clearTimeout(timer);
	}, [playing, count, total]);
	const view = useMemo(
		() =>
			full && head
				? {
						...full,
						bars: full.bars.slice(0, count),
						more: false,
						action: full.action?.slice(0, count),
						studies: full.studies.map((s) => ({
							...s,
							values: s.values.slice(0, count),
							confirmed_at: s.confirmed_at.slice(0, count),
						})),
					}
				: full,
		[full, count, head],
	);
	const overlay = useMemo<Overlay | undefined>(
		() =>
			params && registry && view?.action?.length
				? {
						rows: view.action,
						groups: registry.patterns,
						layers,
						search: pattern,
					}
				: undefined,
		[view, params, registry, layers, pattern],
	);
	const control = useRef<IChartApi | null>(null);
	const inFlight = useRef<AbortController | null>(null);
	const payload = useMemo(
		() =>
			JSON.stringify({
				action: params,
				symbol: c.symbol,
				source: c.source,
				frame: c.frame,
				benchmark: c.benchmark,
				start: c.start || null,
				end: c.end || null,
				studies: c.lines.map(({ key, params, frame }) => ({
					key,
					params,
					frame,
				})),
				limit: 600,
			}),
		[c, params],
	);
	useEffect(() => {
		let valid = true;
		Promise.all([
			market<Overview>("overview?equities=true"),
			fetch("/api/chart/registry").then((r) => r.json() as Promise<Registry>),
		])
			.then(([overview, meta]) => {
				if (!valid) return;
				const data = overview.datasets;
				register(meta);
				catalog(data);
				config((old) => {
					const first =
						data.find(
							(d) => d.symbol === old.symbol && d.source === old.source,
						) || data[0];
					if (!first) return old;
					const next = {
						...old,
						lines: old.lines.filter((l) =>
							meta.indicators.some((m) => m.key === l.key),
						),
						source: first.source,
						symbol: first.symbol,
					};
					if (
						!available(data, next, next.frame) ||
						old.symbol !== first.symbol ||
						old.source !== first.source
					)
						next.frame = first.frame;
					next.lines = next.lines.map((l) =>
						l.frame && frames.indexOf(l.frame) < frames.indexOf(next.frame)
							? { ...l, frame: undefined }
							: l,
					);
					if (
						next.benchmark === next.symbol ||
						!data.some(
							(d) => d.symbol === next.benchmark && d.source === next.source,
						)
					)
						next.benchmark =
							data.find(
								(d) => d.source === next.source && d.symbol !== next.symbol,
							)?.symbol || "";
					return next;
				});
			})
			.catch(() => fail("讀取資料目錄失敗"));
		return () => {
			valid = false;
		};
	}, []);
	const request = useCallback(
		async (previous?: View) => {
			if (!items?.length) return;
			const abort = new AbortController();
			inFlight.current?.abort();
			inFlight.current = abort;
			load(true);
			fail("");
			if (!previous) {
				show(undefined);
				seek(0);
				play(false);
				hover(-1);
			}
			try {
				const part = await query(payload, abort.signal, previous);
				if (!abort.signal.aborted) {
					show(previous ? merge(part, previous) : part);
					hover(-1);
				}
			} catch (e) {
				if (!abort.signal.aborted)
					fail(e instanceof Error ? e.message : "載入失敗");
			} finally {
				if (!abort.signal.aborted) load(false);
			}
		},
		[items, payload],
	);
	useEffect(() => {
		if (rev >= 0) void request();
		return () => inFlight.current?.abort();
	}, [request, rev]);
	const more = useCallback(() => {
		if (!loading && view?.more) void request(view);
	}, [view, loading, request]);
	function patch(changes: Partial<Config>) {
		config((prev) => ({ ...prev, ...changes }));
		note("");
	}
	function instrument(d: Dataset) {
		const next = { ...c, symbol: d.symbol, source: d.source };
		const frame = available(items || [], next, c.frame) ? c.frame : d.frame;
		patch({
			symbol: d.symbol,
			source: d.source,
			benchmark:
				items?.find((x) => x.source === d.source && x.symbol !== d.symbol)
					?.symbol || "",
			frame,
			start: bounds ? d.start.slice(0, 10) : "",
			end: bounds
				? new Date(
						Math.min(Date.parse(d.end), Date.parse(d.start) + 366 * 86400000) -
							1,
					)
						.toISOString()
						.slice(0, 10)
				: "",
			lines: c.lines.map((l) =>
				l.frame && frames.indexOf(l.frame) < frames.indexOf(frame)
					? { ...l, frame: undefined }
					: l,
			),
		});
		edit(undefined);
	}
	function update(l: Line) {
		patch({ lines: c.lines.map((x) => (x.id === l.id ? l : x)) });
	}
	function add(m: Meta) {
		const params = Object.fromEntries(
			Object.entries(m.params).map(([k, r]) => [k, r.default]),
		);
		const id = Math.max(0, ...c.lines.map((l) => l.id)) + 1;
		patch({
			lines: [
				...c.lines,
				{
					id,
					key: m.key,
					params,
					hidden: false,
					color: palette[c.lines.length % palette.length],
				},
			],
		});
		open(false);
		find("");
		edit(id);
	}
	function zoom(scale: number) {
		const axis = control.current?.timeScale(),
			r = axis?.getVisibleLogicalRange();
		if (!r || !axis) return;
		const width = Math.min(
			Math.max(10, (r.to - r.from) * scale),
			Math.max(20, view?.bars.length || 0),
		);
		axis.setVisibleLogicalRange({ from: r.to - width, to: r.to });
	}
	const sources = [...new Set(items?.map((d) => d.source))];
	const symbols = [
		...new Set(
			items?.filter((d) => d.source === c.source).map((d) => d.symbol),
		),
	];
	const index =
		view && cursor >= 0 && cursor < view.bars.length
			? cursor
			: (view?.bars.length || 0) - 1;
	const bar = view?.bars[index];
	const meta = registry?.indicators;
	const ready = !!view && !!bar && !!meta;
	const benchmark = c.lines.some((l) =>
		["Correlation", "Beta"].includes(l.key),
	);
	const matches = meta?.filter((m) =>
		[m.name, m.key, m.category]
			.join(" ")
			.toLowerCase()
			.includes(search.toLowerCase()),
	);
	return (
		<div className="analysis">
			<div className="tools chartTitle">
				<h1>技術圖表</h1>
				<button
					type="button"
					aria-pressed={!!params}
					onClick={() => apply(params ? null : {})}
				>
					價格行為
				</button>
				<button type="button" onClick={manage}>
					<Database />
					市場資料
				</button>
				<button
					type="button"
					className="accent"
					onClick={() => {
						try {
							localStorage.setItem(storage, JSON.stringify(c));
							note("已儲存至此瀏覽器");
						} catch {
							note("瀏覽器無法儲存配置");
						}
					}}
				>
					<Save />
					儲存配置
				</button>
			</div>
			{info && <p role="status">{info}</p>}
			{!items?.length ? (
				<div className="box empty">
					<ChartSpline />
					{error ||
						(items
							? "尚無已下載的行情，請先到市場中心下載或匯入。"
							: "載入資料目錄…")}
					<button type="button" onClick={manage}>
						前往市場中心
					</button>
				</div>
			) : (
				<>
					{c.source.startsWith("eq-") && (
						<p>
							日線 · 依事件向前調整研究價，原始價格撮合。公司行為可能不完整。
						</p>
					)}
					<div className="tools toolbar">
						<select
							aria-label="圖表商品"
							className="pair"
							value={c.symbol}
							onChange={(e) => {
								const item = items.find(
									(d) => d.symbol === e.target.value && d.source === c.source,
								);
								if (item) instrument(item);
							}}
						>
							{symbols.map((s) => (
								<option key={s}>{s}</option>
							))}
						</select>
						<select
							aria-label="圖表來源"
							value={c.source}
							onChange={(e) => {
								const d = items.find((x) => x.source === e.target.value);
								if (d) instrument(d);
							}}
						>
							{sources.map((s) => (
								<option key={s} value={s}>
									{s === "binance" ? "Binance 現貨" : s}
								</option>
							))}
						</select>
						<div className="intervals">
							{frames.map((f) => (
								<button
									type="button"
									disabled={!available(items, c, f)}
									key={f}
									aria-pressed={c.frame === f}
									onClick={() => {
										edit(undefined);
										patch({
											frame: f,
											lines: c.lines.map((l) =>
												l.frame && frames.indexOf(l.frame) <= frames.indexOf(f)
													? { ...l, frame: undefined }
													: l,
											),
										});
									}}
								>
									{f}
								</button>
							))}
						</div>
						<button
							type="button"
							aria-pressed={dates}
							onClick={() => toggle(!dates)}
						>
							<CalendarDays />
							日期
						</button>
						<select
							aria-label="圖表時區"
							value={c.zone}
							onChange={(e) =>
								patch({ zone: e.target.value as Config["zone"] })
							}
						>
							<option value="UTC">UTC</option>
							<option value="Asia/Taipei">台北 +8</option>
						</select>
						<button type="button" onClick={() => open(true)}>
							<SlidersHorizontal />
							新增指標
						</button>
					</div>
					{dates && (
						<div className="tools dateBar">
							<label>
								起日 UTC
								<input
									type="date"
									value={c.start}
									onChange={(e) => patch({ start: e.target.value })}
								/>
							</label>
							<label>
								迄日 UTC
								<input
									type="date"
									value={c.end}
									onChange={(e) => patch({ end: e.target.value })}
								/>
							</label>
							<button
								type="button"
								onClick={() => patch({ start: "", end: "" })}
							>
								全部期間
							</button>
						</div>
					)}
					{params && registry && (
						<section className="pa">
							<div className="tools">
								<strong>市場結構</strong>
								{[...new Set(Object.values(registry.patterns))].map((g) => (
									<button
										key={g}
										type="button"
										aria-pressed={layers.includes(g)}
										onClick={() =>
											selectLayers(
												layers.includes(g)
													? layers.filter((x) => x !== g)
													: [...layers, g],
											)
										}
									>
										{g}
									</button>
								))}
								<input
									type="search"
									aria-label="搜尋型態"
									placeholder="搜尋型態 · HH / 假突破"
									value={pattern}
									onChange={(e) => queryPattern(e.target.value)}
								/>
							</div>
							<div className="tools">
								<button
									type="button"
									disabled={!total}
									onClick={() => {
										if (count >= total)
											jump(Math.min(35, Math.max(1, total - 1)));
										play(!playing);
									}}
								>
									{playing ? "暫停" : "重播"}
								</button>
								<button
									type="button"
									disabled={count <= 1}
									onClick={() => jump(count - 1)}
								>
									前一根
								</button>
								<input
									type="range"
									aria-label="重播位置"
									min="1"
									max={total || 1}
									value={count || 1}
									onChange={(e) => jump(Number(e.target.value))}
								/>
								<button
									type="button"
									disabled={count >= total}
									onClick={() => jump(count + 1)}
								>
									下一根
								</button>
								<button
									type="button"
									onClick={() => {
										play(false);
										seek(0);
										hover(-1);
									}}
								>
									回到最新
								</button>
								<small data-testid="replay">
									{count} / {total} ·{" "}
									{view?.bars.length
										? timestamp(view.bars[count - 1].available_at, c.zone)
										: ""}{" "}
									· 收盤確認
								</small>
							</div>
							<Settings meta={registry.action} params={params} apply={apply} />
						</section>
					)}
					<div className="chartGrid">
						<div className="surface">
							{error && (
								<p className="bad" role="alert">
									<TriangleAlert />
									{error}
									<button type="button" onClick={() => refresh((n) => n + 1)}>
										重試
									</button>
								</p>
							)}
							{ready ? (
								<>
									<div className="ticker">
										<div>
											<b>{fmt(bar.close)}</b>
											<small>
												{timestamp(bar.time, c.zone)} · {c.frame}
											</small>
										</div>
										<div className="tools">
											<button
												type="button"
												aria-label="縮小"
												onClick={() => zoom(1.35)}
											>
												<Minus />
											</button>
											<button
												type="button"
												aria-label="放大"
												onClick={() => zoom(0.72)}
											>
												<Plus />
											</button>
											<button
												type="button"
												aria-label="顯示全部已載入"
												onClick={() =>
													control.current?.timeScale().fitContent()
												}
											>
												<Scan />
											</button>
										</div>
									</div>
									<div
										className={
											bar.close >= bar.open ? "quotes rise" : "quotes fall"
										}
									>
										{(["open", "high", "low", "close", "volume"] as const).map(
											(k, i) => (
												<span key={k}>
													{["開", "高", "低", "收", "量"][i]}{" "}
													<b data-testid={k}>{fmt(bar[k])}</b>
												</span>
											),
										)}
									</div>
									<Plot
										overlay={overlay}
										data={view}
										lines={c.lines}
										meta={meta}
										zone={c.zone}
										hover={hover}
										older={more}
										control={control}
									/>
									{overlay && (
										<Evidence overlay={overlay} seek={jump} zone={c.zone} />
									)}
									<div className="tools statusline">
										<button
											type="button"
											disabled={!view.more || loading}
											onClick={more}
										>
											{loading
												? "載入中…"
												: view.more
													? "載入更早資料"
													: "已至起點"}
										</button>
										<small data-testid="coverage">
											{view.bars.length} / {view.count} 根
										</small>
										<small>缺漏 {view.missing}</small>
										<small>未收盤 {view.unfinished} 根已排除</small>
										{view.rejected_unfinished > 0 && (
											<small>
												來源另排除 {view.rejected_unfinished} 根未收盤資料
											</small>
										)}
										<button
											type="button"
											aria-label="重載圖表"
											onClick={() => refresh((n) => n + 1)}
										>
											<RefreshCw />
										</button>
									</div>
									<p className="range">
										{view.stale ? "歷史資料 · 非即時" : "已收盤"}　
										{timestamp(view.first, c.zone)} —{" "}
										{timestamp(view.last, c.zone)}　
										{view.base === c.frame
											? "原始週期"
											: `由 ${view.base} 聚合`}
									</p>
								</>
							) : loading ? (
								<div className="empty" role="status">
									計算已確認的行情與指標…
								</div>
							) : null}
						</div>
						<section className="studyShelf">
							<div className="tools">
								<h2>
									<ChartSpline />
									技術指標
								</h2>
								<button
									type="button"
									aria-label="開啟指標庫"
									onClick={() => open(true)}
								>
									<Plus />
								</button>
							</div>
							{benchmark && (
								<label>
									比較基準
									<select
										aria-label="比較基準"
										value={c.benchmark}
										onChange={(e) => patch({ benchmark: e.target.value })}
									>
										<option value="">選擇商品</option>
										{symbols
											.filter((s) => s !== c.symbol)
											.map((s) => (
												<option key={s}>{s}</option>
											))}
									</select>
								</label>
							)}
							{c.lines.map((line, i) => {
								const m = meta?.find((x) => x.key === line.key);
								if (!m) return null;
								const result =
									view?.studies[i]?.key === line.key
										? view.studies[i]
										: undefined;
								const values = result?.values[index];
								const confirmed = result?.confirmed_at[index];
								return (
									<div className="studyRow" key={line.id}>
										<div className="tools">
											<b style={{ color: line.color }}>
												{line.key} {Object.values(line.params).join(" · ")}
											</b>
											<button
												type="button"
												aria-label={`設定 ${line.key}`}
												onClick={() =>
													edit(editing === line.id ? undefined : line.id)
												}
											>
												<Settings2 />
											</button>
											<button
												type="button"
												aria-label={`${line.hidden ? "顯示" : "隱藏"} ${line.key}`}
												onClick={() =>
													update({ ...line, hidden: !line.hidden })
												}
											>
												{line.hidden ? <EyeOff /> : <Eye />}
											</button>
											<button
												type="button"
												aria-label={`移除 ${line.key}`}
												onClick={() =>
													patch({
														lines: c.lines.filter((x) => x.id !== line.id),
													})
												}
											>
												<Trash2 />
											</button>
										</div>
										<p>
											{m.name} · {line.frame || c.frame}
										</p>
										{values?.map((v, j) => (
											<div className="reading" key={m.outputs[j]}>
												<small>
													{m.outputs[j] === "value" ? m.unit : m.outputs[j]}
												</small>
												<b style={{ color: tint(line, j) }}>{fmt(v)}</b>
											</div>
										))}
										{values?.some((x) => x === null) && (
											<p>資料不足或公式未定義</p>
										)}
										<small>
											暖機 {result?.warmup ?? m.warmup} 根{" "}
											{confirmed
												? ` · 確認 ${timestamp(confirmed, c.zone).slice(5)}`
												: ""}
										</small>
										{editing === line.id && (
											<Editor
												line={line}
												frame={c.frame}
												m={m}
												save={update}
												close={() => edit(undefined)}
											/>
										)}
									</div>
								);
							})}
							{!c.lines.length && <p>從指標庫新增主圖疊線或副圖。</p>}
							<button
								type="button"
								onClick={() => patch({ lines: initial.lines })}
							>
								恢復預設指標
							</button>
						</section>
					</div>
					<div className="credit">
						TradingView Lightweight Charts™ · Copyright (с) 2025{" "}
						<a
							href="https://www.tradingview.com/"
							rel="noreferrer"
							target="_blank"
						>
							TradingView, Inc.
						</a>
					</div>
					{library && (
						<div className="libraryCover">
							<div role="dialog" aria-label="指標庫" className="library">
								<div className="tools">
									<h2>
										<Search />
										指標庫 · {meta?.length}
									</h2>
									<button
										type="button"
										aria-label="關閉指標庫"
										onClick={() => open(false)}
									>
										<X />
									</button>
								</div>
								<input
									type="search"
									aria-label="搜尋指標"
									value={search}
									placeholder="搜尋名稱、縮寫或分類"
									onChange={(e) => find(e.target.value)}
								/>
								{c.lines.length >= 16 && (
									<p>單一配置最多 16 項，請先移除指標。</p>
								)}
								{matches?.map((m) => (
									<button
										type="button"
										disabled={c.lines.length >= 16}
										className="option"
										key={m.key}
										onClick={() => add(m)}
									>
										<div>
											<b>
												{m.key} · {m.name}
											</b>
											<p>
												{m.category} · {m.overlay ? "主圖" : "副圖"} · 暖機{" "}
												{m.warmup} 根
											</p>
											<small>{m.formula}</small>
										</div>
										<Plus />
									</button>
								))}
								{Object.entries(registry?.unavailable || {}).map(
									([key, value]) => (
										<p key={key}>
											<LockKeyhole />
											{key} · {value}
										</p>
									),
								)}
							</div>
						</div>
					)}
				</>
			)}
		</div>
	);
}
