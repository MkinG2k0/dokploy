/** Pure local demonstration: deliberately cannot invoke any service/API. */
export function getDemoLogs(): string[] {
	return [
		"[DEMO] Preparing workspace",
		"[DEMO] Checking repository configuration",
		"[DEMO] Building image (simulated)",
		"[DEMO] Deployment complete — no server or container was created",
	];
}
