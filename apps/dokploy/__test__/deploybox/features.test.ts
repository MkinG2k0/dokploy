import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { TinkoffPayment } from "../../../../packages/server/src/billing/payment";
import { PLANS } from "../../../../packages/server/src/billing/plans";
import { renewalOrderId } from "../../../../packages/server/src/billing/renewal-id";
import { localizeLiteral } from "../../src/i18n/provider";
import { getDemoLogs } from "../../src/components/dashboard/onboarding/deploybox-demo";
const config = {
	terminalKey: "test-terminal",
	password: "test-password",
	baseUrl: "https://example.invalid",
	successUrl: "https://example.invalid/settings/billing",
	failUrl: "https://example.invalid/settings/billing",
	notificationUrl: "https://example.invalid/api/webhooks/tinkoff",
};
function token(body: Record<string, string>) {
	const sorted = { ...body, Password: config.password };
	return createHash("sha256")
		.update(
			Object.keys(sorted)
				.sort((a, b) => a.localeCompare(b))
				.map((k) => sorted[k as keyof typeof sorted])
				.join(""),
		)
		.digest("hex");
}
describe("DeployBox migration features", () => {
	it("retains plan prices in integer kopeks and server quotas", () => {
		expect(PLANS.free.features.availableServer).toBe(1);
		expect(PLANS.pro.price).toBe(39900);
		expect(PLANS.pro.features.availableServer).toBe(10);
		expect(PLANS.agency.price).toBe(99900);
		expect(PLANS.agency.features.availableServer).toBe(50);
	});
	it("signs and verifies T-Bank webhooks, rejects invalid terminal or signature", () => {
		const bank = new TinkoffPayment(config);
		const body = {
			TerminalKey: config.terminalKey,
			Amount: "39900",
			PaymentId: "1234",
			Status: "CONFIRMED",
		};
		expect(
			bank.verifyWebhook({
				...body,
				Token: token(body),
				Data: { ignored: true },
			}),
		).toBe(true);
		expect(bank.verifyWebhook({ ...body, Token: "0".repeat(64) })).toBe(false);
		const wrong = { ...body, TerminalKey: "wrong" };
		expect(bank.verifyWebhook({ ...wrong, Token: token(wrong) })).toBe(false);
		expect(
			new TinkoffPayment({ ...config, password: "" }).verifyWebhook({
				...body,
				Token: token(body),
			}),
		).toBe(false);
	});
	it("sends integer kopeks to mocked payment gateway and never contacts bank in test", async () => {
		const bank = new TinkoffPayment(config);
		const fetch = vi.fn(async (_url: unknown, init: RequestInit) => {
			const body = JSON.parse(String(init.body));
			expect(body.Amount).toBe(39900);
			expect(body.OrderId).toBe("test-order");
			return new Response(
				JSON.stringify({
					Success: true,
					ErrorCode: "0",
					PaymentId: "1",
					PaymentURL: "https://example.invalid/pay",
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		});
		vi.stubGlobal("fetch", fetch);
		try {
			const result = await bank.init({
				amount: 39900,
				orderId: "test-order",
				description: "Test",
				userId: "fixture",
			});
			expect(result.paymentId).toBe("1");
			expect(fetch).toHaveBeenCalledTimes(1);
		} finally {
			vi.unstubAllGlobals();
		}
	});
	it("reserves deterministic renewal IDs per period", () => {
		const a = renewalOrderId("sub", new Date("2026-01-01"));
		expect(a).toBe(renewalOrderId("sub", new Date("2026-01-01")));
		expect(a).not.toBe(renewalOrderId("sub", new Date("2026-02-01")));
		expect(a.length).toBeLessThanOrEqual(36);
	});
	it("switches common translations and falls back for new upstream text", () => {
		expect(localizeLiteral("ru", "Projects")).toBe("Проекты");
		expect(localizeLiteral("en", "Projects")).toBe("Projects");
		expect(localizeLiteral("ru", "Unknown new upstream label")).toBe(
			"Unknown new upstream label",
		);
	});
	it("demo is explicitly simulated and has no API dependency", () => {
		const logs = getDemoLogs();
		expect(logs.every((x) => x.startsWith("[DEMO]"))).toBe(true);
		expect(logs.at(-1)).toContain("no server or container");
		logs.push("tampered");
		expect(getDemoLogs()).toHaveLength(4);
	});
});
