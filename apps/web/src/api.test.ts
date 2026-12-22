import { afterEach, expect, it, vi } from "vitest";
import { request, snapshot } from "./api";

afterEach(() => {
	vi.unstubAllGlobals();
});
it("rejects live capability even when health is green", async () => {
	vi.stubGlobal("fetch", async () =>
		Response.json({ status: "ok", mode: "RESEARCH", paper: false, live: true }),
	);
	await expect(snapshot()).rejects.toThrow("停止操作");
});
it("does not expose server error content", async () => {
	vi.stubGlobal("fetch", async () => new Response("private", { status: 503 }));
	await expect(request("jobs")).rejects.toThrow("服務暫時無法使用。");
});
