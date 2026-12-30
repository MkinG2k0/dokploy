import { getRootAdminIds, IS_CLOUD } from "@dokploy/server";
import { db } from "@dokploy/server/db";
import { subscription, user } from "@dokploy/server/db/schema";
import { PLANS } from "@dokploy/server/billing/plans";
import { isDeployBoxBilling } from "@dokploy/server/billing/config";
import { syncPlanAccessBlockedForOwner } from "@dokploy/server/services/plan-server-access";
import { TRPCError } from "@trpc/server";
import { asc, eq, ilike, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../utils/audit";
import {
	createTRPCRouter,
	protectedProcedure,
	requireSensitiveVerification,
} from "../trpc";

const isPlatformAdmin = (ctx: {
	user: { id: string };
	session: { impersonatedBy?: string | null };
	req?: { headers?: Record<string, unknown> };
}) =>
	IS_CLOUD &&
	isDeployBoxBilling() &&
	getRootAdminIds().includes(ctx.user.id) &&
	!ctx.session.impersonatedBy &&
	!ctx.req?.headers?.["x-api-key"];
const rootProcedure = protectedProcedure.use(({ ctx, next }) => {
	if (!isPlatformAdmin(ctx))
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "Platform administrators only",
		});
	return next();
});
export const deployboxAdminRouter = createTRPCRouter({
	enabled: protectedProcedure.query(({ ctx }) => isPlatformAdmin(ctx)),
	users: rootProcedure
		.input(
			z.object({
				search: z.string().max(100).default(""),
				offset: z.number().int().min(0).default(0),
			}),
		)
		.query(async ({ input }) => {
			const filter = input.search
				? ilike(user.email, `%${input.search.replace(/[\\%_]/g, "\\$&")}%`)
				: undefined;
			const rows = await db
				.select({
					id: user.id,
					email: user.email,
					firstName: user.firstName,
					lastName: user.lastName,
					serversQuantity: user.serversQuantity,
					plan: subscription.plan,
					status: subscription.status,
					currentPeriodEnd: subscription.currentPeriodEnd,
					autoRenew: subscription.autoRenew,
				})
				.from(user)
				.leftJoin(subscription, eq(subscription.userId, user.id))
				.where(filter)
				.orderBy(asc(user.email))
				.limit(50)
				.offset(input.offset);
			return rows;
		}),
	stats: rootProcedure.query(async () => {
		const [counts] = await db
			.select({ users: sql<number>`count(*)::int` })
			.from(user);
		const byPlan = await db
			.select({ plan: subscription.plan, count: sql<number>`count(*)::int` })
			.from(subscription)
			.where(eq(subscription.status, "active"))
			.groupBy(subscription.plan);
		return { users: counts?.users ?? 0, byPlan };
	}),
	setSubscription: rootProcedure
		.use(requireSensitiveVerification)
		.input(
			z.object({
				targetUserId: z.string().min(1),
				plan: z.enum(["free", "pro", "agency"]),
				currentPeriodEnd: z.date().nullable(),
				status: z.enum(["active", "inactive"]),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const target = await db.query.user.findFirst({
				where: eq(user.id, input.targetUserId),
				columns: { id: true },
			});
			if (!target) throw new TRPCError({ code: "NOT_FOUND" });
			if (
				input.plan !== "free" &&
				input.status === "active" &&
				(!input.currentPeriodEnd || input.currentPeriodEnd <= new Date())
			)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Paid active plans require a future expiry",
				});
			// Administrative entitlement is not consent to charge a saved payment method; disable rebilling.
			const data = {
				plan: input.plan,
				status: input.status,
				currentPeriodEnd: input.plan === "free" ? null : input.currentPeriodEnd,
				autoRenew: false,
				cancelAtPeriodEnd: false,
				rebillId: null,
				updatedAt: new Date(),
			};
			await db.transaction(async (tx) => {
				await tx
					.insert(subscription)
					.values({ userId: input.targetUserId, ...data })
					.onConflictDoUpdate({ target: subscription.userId, set: data });
				await tx
					.update(user)
					.set({
						serversQuantity:
							PLANS[input.status === "active" ? input.plan : "free"].features
								.availableServer,
					})
					.where(eq(user.id, input.targetUserId));
			});
			await syncPlanAccessBlockedForOwner(input.targetUserId);
			await audit(ctx, {
				action: "update",
				resourceType: "user",
				resourceId: input.targetUserId,
				metadata: { deployboxPlan: input.plan, status: input.status },
			});
			return { ok: true as const };
		}),
});
