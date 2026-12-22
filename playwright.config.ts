import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
export default defineConfig({
	testDir: "tests",
	workers: 1,
	use: {
		baseURL: "http://127.0.0.1:8766",
		launchOptions: { executablePath: process.env.CHROMIUM },
	},
	webServer: {
		command: "python -m uvicorn apps.api.main:app --port 8766",
		env: { QUANTLAB_HOME: mkdtempSync(join(tmpdir(), "ql-e2e-")) },
		url: "http://127.0.0.1:8766/api/health",
	},
	projects: [
		{ name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
		{
			name: "mobile",
			use: {
				viewport: { width: 390, height: 844 },
				hasTouch: true,
				isMobile: true,
			},
		},
	],
});
