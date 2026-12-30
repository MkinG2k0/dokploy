import { db } from "@dokploy/server/db";
import {
	aezaOnboardingProvision as provisions,
	payment as payments,
} from "@dokploy/server/db/schema";
import {
	isAezaProvisioningEnabled,
	assertTBankConfigured,
	isDeployBoxOnboarding,
} from "@dokploy/server/billing/config";
import { payment as bank } from "@dokploy/server/billing/payment";
import {
	startAezaOnboardingProvision,
	advanceAezaOnboardingProvision,
} from "@dokploy/server/services/aeza-onboarding";
import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { createTRPCRouter, ownerProcedure, protectedProcedure } from "../trpc";
const tariffs = ["msks-1", "msks-2", "msks-3"] as const;
const tariffPrice = (tariff: (typeof tariffs)[number]) => {
	const raw =
		process.env[
			`DEPLOYBOX_AEZA_PRICE_${tariff.toUpperCase().replace("-", "_")}_KOPEK`
		];
	const amount = Number(raw);
	return raw && Number.isSafeInteger(amount) && amount > 0 ? amount : null;
};
function requireAeza() {
	if (!isAezaProvisioningEnabled())
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Aeza is disabled",
		});
	assertTBankConfigured();
}
export const deployboxOnboardingRouter = createTRPCRouter({
	enabled: protectedProcedure.query(() => isDeployBoxOnboarding()),
	aezaPlans: ownerProcedure.query(() =>
		isAezaProvisioningEnabled()
			? tariffs.flatMap((id) => {
					const amount = tariffPrice(id);
					return amount ? [{ id, amount }] : [];
				})
			: [],
	),
	createAezaCheckout: ownerProcedure
		.input(z.object({ tariff: z.enum(tariffs) }))
		.mutation(async ({ ctx, input }) => {
			requireAeza();
			const amount = tariffPrice(input.tariff);
			if (!amount)
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "Tariff has no configured price",
				});
			const organizationId = ctx.session.activeOrganizationId;
			const ownerId = ctx.user.ownerId;
			const { provisionId } = await startAezaOnboardingProvision({
				organizationId,
				createdByUserId: ownerId,
				tariff: input.tariff,
			});
			const orderId = nanoid();
			const description = `DeployBox Aeza ${input.tariff}`;
			await db
				.insert(payments)
				.values({
					userId: ownerId,
					orderId,
					amount,
					currency: "RUB",
					type: "one_time",
					status: "pending",
					serviceCode: "aeza-vps",
					metadata: { provisionId, organizationId, tariff: input.tariff },
					description,
				});
			const result = await bank.init({
				amount,
				orderId,
				description,
				userId: ownerId,
				recurrent: false,
				successUrl: `${(process.env.DEPLOYBOX_APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "")}/onboarding?aeza=${encodeURIComponent(provisionId)}`,
			});
			await db
				.update(payments)
				.set({ tinkoffPaymentId: result.paymentId })
				.where(eq(payments.orderId, orderId));
			return { paymentUrl: result.paymentUrl, provisionId };
		}),
	aezaStatus: ownerProcedure
		.input(z.object({ provisionId: z.string().min(1) }))
		.query(async ({ ctx, input }) => {
			const row = await db.query.aezaOnboardingProvision.findFirst({
				where: and(
					eq(provisions.id, input.provisionId),
					eq(provisions.organizationId, ctx.session.activeOrganizationId),
				),
			});
			if (!row) throw new TRPCError({ code: "NOT_FOUND" });
			const paid = await db.query.payment.findFirst({
				where: and(
					eq(payments.userId, ctx.user.ownerId),
					eq(payments.serviceCode, "aeza-vps"),
					eq(payments.status, "succeeded"),
					sql`${payments.metadata}->>'provisionId'=${input.provisionId}`,
				),
			});
			return {
				paid: !!paid,
				status: row.status,
				serverId: row.dokployServerId,
				message: row.errorMessage,
			};
		}),
	provisionPaidAeza: ownerProcedure
		.input(z.object({ provisionId: z.string().min(1) }))
		.mutation(async ({ ctx, input }) => {
			requireAeza();
			const organizationId = ctx.session.activeOrganizationId;
			const paid = await db.query.payment.findFirst({
				where: and(
					eq(payments.userId, ctx.user.ownerId),
					eq(payments.serviceCode, "aeza-vps"),
					eq(payments.status, "succeeded"),
					sql`${payments.metadata}->>'provisionId'=${input.provisionId}`,
					sql`${payments.metadata}->>'organizationId'=${organizationId}`,
				),
			});
			if (!paid)
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "VPS payment has not cleared",
				});
			// Serialize all attempts for this provider order; the worker's existing per-stage state is durable.
			return db.transaction(async (tx) => {
				await tx.execute(
					sql`select pg_advisory_xact_lock(hashtext(${input.provisionId}))`,
				);
				return advanceAezaOnboardingProvision({
					provisionId: input.provisionId,
					organizationId,
				});
			});
		}),
});
