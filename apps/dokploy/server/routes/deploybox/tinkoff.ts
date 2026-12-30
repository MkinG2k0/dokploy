import type { IncomingMessage, ServerResponse } from "node:http";
import { db } from "@dokploy/server/db";
import { payment, subscription, user } from "@dokploy/server/db/schema";
import { payment as bank } from "@dokploy/server/billing/payment";
import { PLANS } from "@dokploy/server/billing/plans";
import { addSubscriptionPeriodEnd } from "@dokploy/server/billing/subscription-period";
import { isDeployBoxBilling } from "@dokploy/server/billing/config";
import { syncPlanAccessBlockedForOwner } from "@dokploy/server/services/plan-server-access";
import { and, eq, sql } from "drizzle-orm";
import { readBody, sendText } from "../../http";

export default async function handler(
	req: IncomingMessage,
	res: ServerResponse,
) {
	if (!isDeployBoxBilling()) return sendText(res, 404, "Not found");
	if (req.method !== "POST") return sendText(res, 405, "Method not allowed");
	const parsed = await readBody(req, res, 64 * 1024);
	if (!parsed) return;
	const body = parsed.body;
	if (
		!body ||
		typeof body !== "object" ||
		Array.isArray(body) ||
		!bank.verifyWebhook(body)
	)
		return sendText(res, 400, "Invalid signature");
	const paymentId = String(body.PaymentId ?? "");
	if (!paymentId) return sendText(res, 400, "Missing payment ID");
	const state = await bank.status(paymentId);
	const row = await db.query.payment.findFirst({
		where: eq(payment.orderId, state.orderId),
	});
	if (
		!row ||
		(row.tinkoffPaymentId && row.tinkoffPaymentId !== paymentId) ||
		row.amount !== state.amount
	)
		return sendText(res, 422, "Payment mismatch");
	if (state.status === "AUTHORIZED") {
		if (!(await bank.confirm(paymentId))) return sendText(res, 503, "Retry");
		return sendText(res, 200, "OK");
	}
	// VPS order payments become paid intents, never subscription changes or automatic orders in a webhook.
	if (row.serviceCode === "aeza-vps") {
		const status =
			state.status === "CONFIRMED"
				? "succeeded"
				: state.status === "REFUNDED"
					? "refunded"
					: state.status === "REJECTED" || state.status === "CANCELED"
						? "failed"
						: null;
		if (status)
			await db
				.update(payment)
				.set({ status, tinkoffPaymentId: paymentId })
				.where(
					and(
						eq(payment.id, row.id),
						eq(payment.status, status === "refunded" ? "succeeded" : "pending"),
					),
				);
		return sendText(res, 200, "OK");
	}
	const metadata = row.metadata as {
		plan?: unknown;
		billingType?: unknown;
	} | null;
	const plan = metadata?.plan;
	if (plan !== "pro" && plan !== "agency")
		return sendText(res, 422, "Unrecognized payment plan");
	if (state.status === "CONFIRMED") {
		const applied = await db.transaction(async (tx) => {
			// Lock the payment by conditional update, and serialize changes for this owner.
			const [claimed] = await tx
				.update(payment)
				.set({ status: "succeeded", tinkoffPaymentId: paymentId })
				.where(and(eq(payment.id, row.id), eq(payment.status, "pending")))
				.returning({ id: payment.id });
			if (!claimed) return false;
			await tx.execute(
				sql`select pg_advisory_xact_lock(hashtext(${row.userId}))`,
			);
			const existing = await tx.query.subscription.findFirst({
				where: eq(subscription.userId, row.userId),
			});
			const now = new Date();
			const base =
				existing?.plan === plan &&
				existing.currentPeriodEnd &&
				existing.currentPeriodEnd > now
					? existing.currentPeriodEnd
					: now;
			const autoRenew =
				metadata?.billingType === "recurring" && Boolean(state.rebillId);
			const data = {
				plan,
				status: "active",
				rebillId: state.rebillId ?? null,
				tinkoffCustomerKey: row.userId,
				currentPeriodEnd: addSubscriptionPeriodEnd(base),
				cancelAtPeriodEnd: false,
				autoRenew,
				updatedAt: now,
			} as const;
			const [sub] = await tx
				.insert(subscription)
				.values({ userId: row.userId, ...data })
				.onConflictDoUpdate({ target: subscription.userId, set: data })
				.returning({ id: subscription.id });
			await tx
				.update(payment)
				.set({ subscriptionId: sub?.id ?? null })
				.where(eq(payment.id, row.id));
			await tx
				.update(user)
				.set({ serversQuantity: PLANS[plan].features.availableServer })
				.where(eq(user.id, row.userId));
			return true;
		});
		if (applied) await syncPlanAccessBlockedForOwner(row.userId);
	} else if (state.status === "REJECTED" || state.status === "CANCELED") {
		await db
			.update(payment)
			.set({ status: "failed" })
			.where(and(eq(payment.id, row.id), eq(payment.status, "pending")));
	} else if (state.status === "REFUNDED") {
		// Preserve the financial audit trail. A refund may be for an earlier period; never blindly revoke a later paid period.
		await db
			.update(payment)
			.set({ status: "refunded" })
			.where(eq(payment.id, row.id));
	}
	return sendText(res, 200, "OK");
}
