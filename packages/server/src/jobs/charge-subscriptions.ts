import { renewalOrderId } from "../billing/renewal-id";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { scheduleJob } from "node-schedule";
import { db } from "../db";
import { payment, subscription, user } from "../db/schema";
import { payment as bank } from "../billing/payment";
import { getEffectivePlanPrices, PLANS } from "../billing/plans";
import { addSubscriptionPeriodEnd } from "../billing/subscription-period";
import { isDeployBoxBilling, assertTBankConfigured } from "../billing/config";
import { logger } from "../lib/logger";
import { syncPlanAccessBlockedForOwner } from "../services/plan-server-access";

let running = false;
export const runChargeSubscriptionsJob = async () => {
	if (!isDeployBoxBilling() || running) return;
	running = true;
	try {
		const now = new Date();
		const due = await db.query.subscription.findMany({
			where: and(
				inArray(subscription.plan, ["pro", "agency"]),
				inArray(subscription.status, ["active", "past_due"]),
				lte(subscription.currentPeriodEnd, now),
			),
		});
		for (const s of due) {
			if (!s.currentPeriodEnd || s.plan === "free") continue;
			try {
				if (!s.autoRenew || s.cancelAtPeriodEnd || !s.rebillId) {
					await db.transaction(async (tx) => {
						const [changed] = await tx
							.update(subscription)
							.set({
								plan: "free",
								status: "active",
								rebillId: null,
								autoRenew: false,
								cancelAtPeriodEnd: false,
								currentPeriodEnd: null,
								updatedAt: now,
							})
							.where(
								and(
									eq(subscription.id, s.id),
									eq(subscription.currentPeriodEnd, s.currentPeriodEnd!),
								),
							)
							.returning({ id: subscription.id });
						if (changed)
							await tx
								.update(user)
								.set({ serversQuantity: PLANS.free.features.availableServer })
								.where(eq(user.id, s.userId));
					});
					await syncPlanAccessBlockedForOwner(s.userId);
					continue;
				}
				if (process.env.DEPLOYBOX_AUTORENEW_ENABLED !== "true") continue;
				assertTBankConfigured();
				const orderId = renewalOrderId(s.id, s.currentPeriodEnd);
				const amount = getEffectivePlanPrices(s.plan).price;
				// Reserve one immutable intent per subscription period. A timeout after Charge is reconciled, never charged twice.
				const [claimed] = await db
					.insert(payment)
					.values({
						userId: s.userId,
						subscriptionId: s.id,
						orderId,
						amount,
						currency: "RUB",
						type: "subscription",
						status: "pending",
						metadata: { plan: s.plan, billingType: "recurring", renewal: true },
						description: `DeployBox ${s.plan} renewal`,
					})
					.onConflictDoNothing({ target: payment.orderId })
					.returning();
				let intent =
					claimed ??
					(await db.query.payment.findFirst({
						where: eq(payment.orderId, orderId),
					}));
				if (intent?.status !== "pending") continue;
				if (claimed) {
					const initialized = await bank.init({
						amount,
						orderId,
						description: intent.description ?? "DeployBox renewal",
						userId: s.userId,
						recurrent: true,
					});
					await db
						.update(payment)
						.set({ tinkoffPaymentId: initialized.paymentId })
						.where(eq(payment.id, intent.id));
					intent = { ...intent, tinkoffPaymentId: initialized.paymentId };
					await bank.chargeExisting(initialized.paymentId, s.rebillId);
				}
				if (!intent.tinkoffPaymentId) continue;
				const state = await bank.status(intent.tinkoffPaymentId);
				if (state.orderId !== orderId || state.amount !== amount) continue;
				if (state.status === "CONFIRMED") {
					await db.transaction(async (tx) => {
						const [paid] = await tx
							.update(payment)
							.set({ status: "succeeded" })
							.where(
								and(eq(payment.id, intent!.id), eq(payment.status, "pending")),
							)
							.returning({ id: payment.id });
						if (!paid) return;
						await tx.execute(
							sql`select pg_advisory_xact_lock(hashtext(${s.userId}))`,
						);
						const [changed] = await tx
							.update(subscription)
							.set({
								status: "active",
								currentPeriodEnd: addSubscriptionPeriodEnd(s.currentPeriodEnd!),
								updatedAt: now,
							})
							.where(
								and(
									eq(subscription.id, s.id),
									eq(subscription.currentPeriodEnd, s.currentPeriodEnd!),
								),
							)
							.returning({ id: subscription.id });
						if (changed)
							await tx
								.update(user)
								.set({
									serversQuantity: PLANS[s.plan].features.availableServer,
								})
								.where(eq(user.id, s.userId));
					});
					await syncPlanAccessBlockedForOwner(s.userId);
				} else if (state.status === "REJECTED" || state.status === "CANCELED") {
					await db.transaction(async (tx) => {
						await tx
							.update(payment)
							.set({ status: "failed" })
							.where(
								and(eq(payment.id, intent!.id), eq(payment.status, "pending")),
							);
						await tx
							.update(subscription)
							.set({ status: "past_due", updatedAt: now })
							.where(
								and(
									eq(subscription.id, s.id),
									eq(subscription.currentPeriodEnd, s.currentPeriodEnd!),
								),
							);
						await tx
							.update(user)
							.set({ serversQuantity: PLANS.free.features.availableServer })
							.where(eq(user.id, s.userId));
					});
					await syncPlanAccessBlockedForOwner(s.userId);
				}
			} catch (error) {
				logger.error(
					{ error, subscriptionId: s.id },
					"DeployBox renewal needs reconciliation",
				);
			}
		}
	} finally {
		running = false;
	}
};
export const initChargeSubscriptionsCronJobs = () => {
	if (isDeployBoxBilling())
		scheduleJob(
			"deploybox-charge-subscriptions",
			"*/5 * * * *",
			runChargeSubscriptionsJob,
		);
};
