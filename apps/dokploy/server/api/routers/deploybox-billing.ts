import { db } from "@dokploy/server/db";
import { payment as payments, subscription } from "@dokploy/server/db/schema";
import {
	getPlansForDisplay,
	getEffectivePlanPrices,
	PLANS,
} from "@dokploy/server/billing/plans";
import { payment as bank } from "@dokploy/server/billing/payment";
import {
	assertTBankConfigured,
	isDeployBoxBilling,
} from "@dokploy/server/billing/config";
import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { createTRPCRouter, ownerProcedure, protectedProcedure } from "../trpc";

function ensureEnabled() {
	if (!isDeployBoxBilling())
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "DeployBox billing is disabled",
		});
}
export const deployboxBillingRouter = createTRPCRouter({
	enabled: protectedProcedure.query(() => isDeployBoxBilling()),
	recurringEnabled: protectedProcedure.query(
		() =>
			isDeployBoxBilling() &&
			process.env.DEPLOYBOX_AUTORENEW_ENABLED === "true",
	),
	getPlans: protectedProcedure.query(() => {
		ensureEnabled();
		return getPlansForDisplay();
	}),
	getSubscription: ownerProcedure.query(async ({ ctx }) => {
		ensureEnabled();
		return (
			(await db.query.subscription.findFirst({
				where: eq(subscription.userId, ctx.user.ownerId),
			})) ?? null
		);
	}),
	getPayments: ownerProcedure.query(async ({ ctx }) => {
		ensureEnabled();
		return db.query.payment.findMany({
			where: eq(payments.userId, ctx.user.ownerId),
			orderBy: desc(payments.createdAt),
			limit: 50,
		});
	}),
	createCheckout: ownerProcedure
		.input(
			z.object({
				plan: z.enum(["pro", "agency"]),
				billingType: z.enum(["one_time", "recurring"]),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			ensureEnabled();
			assertTBankConfigured();
			if (
				input.billingType === "recurring" &&
				process.env.DEPLOYBOX_AUTORENEW_ENABLED !== "true"
			)
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "Recurring payments are disabled",
				});
			const amount = getEffectivePlanPrices(input.plan).price;
			const orderId = nanoid();
			const ownerId = ctx.user.ownerId;
			const description = `DeployBox ${PLANS[input.plan].name}`;
			// Payment intent is persisted before returning a URL. Never replace a paid subscription before its new payment clears.
			await db
				.insert(payments)
				.values({
					userId: ownerId,
					orderId,
					amount,
					currency: "RUB",
					type: input.billingType === "recurring" ? "subscription" : "one_time",
					status: "pending",
					metadata: { plan: input.plan, billingType: input.billingType },
					description,
				});
			const result = await bank.init({
				amount,
				orderId,
				description,
				userId: ownerId,
				recurrent: input.billingType === "recurring",
			});
			await db
				.update(payments)
				.set({ tinkoffPaymentId: result.paymentId })
				.where(eq(payments.orderId, orderId));
			return { paymentUrl: result.paymentUrl };
		}),
	cancelSubscription: ownerProcedure.mutation(async ({ ctx }) => {
		ensureEnabled();
		await db
			.update(subscription)
			.set({ cancelAtPeriodEnd: true, autoRenew: false, updatedAt: new Date() })
			.where(
				and(
					eq(subscription.userId, ctx.user.ownerId),
					eq(subscription.status, "active"),
				),
			);
		return { ok: true as const };
	}),
});
