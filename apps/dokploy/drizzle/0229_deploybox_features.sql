DO $$ BEGIN CREATE TYPE "public"."serverProvisionSource" AS ENUM('manual', 'aeza', 'test'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."payment_type" AS ENUM('subscription', 'one_time'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."subscription_plan" AS ENUM('free', 'pro', 'agency'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."aezaOnboardingStatus" AS ENUM('provisioning', 'active', 'error'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "payment" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"tinkoffPaymentId" text,
	"orderId" text NOT NULL,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'RUB' NOT NULL,
	"type" "payment_type" DEFAULT 'subscription' NOT NULL,
	"subscriptionId" text,
	"serviceCode" text,
	"metadata" jsonb,
	"status" text NOT NULL,
	"description" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "payment_orderId_unique" UNIQUE("orderId")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "subscription" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"plan" "subscription_plan" NOT NULL,
	"status" text NOT NULL,
	"rebillId" text,
	"tinkoffCustomerKey" text,
	"currentPeriodEnd" timestamp,
	"cancelAtPeriodEnd" boolean DEFAULT false NOT NULL,
	"autoRenew" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_userId_unique" UNIQUE("userId")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "aeza_onboarding_provision" (
	"id" text PRIMARY KEY NOT NULL,
	"organizationId" text NOT NULL,
	"createdByUserId" text NOT NULL,
	"tariff" text NOT NULL,
	"serviceName" text NOT NULL,
	"status" "aezaOnboardingStatus" DEFAULT 'provisioning' NOT NULL,
	"serviceId" text,
	"orderPlacedAt" text,
	"sshKeyId" text,
	"dokployServerId" text,
	"errorMessage" text,
	"createdAt" text NOT NULL,
	"updatedAt" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "description" text;--> statement-breakpoint
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "planAccessBlocked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "provisionSource" "serverProvisionSource" DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "serviceId" text;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment" ADD CONSTRAINT "payment_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment" ADD CONSTRAINT "payment_subscriptionId_subscription_id_fk" FOREIGN KEY ("subscriptionId") REFERENCES "public"."subscription"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "subscription" ADD CONSTRAINT "subscription_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "aeza_onboarding_provision" ADD CONSTRAINT "aeza_onboarding_provision_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "aeza_onboarding_provision" ADD CONSTRAINT "aeza_onboarding_provision_createdByUserId_user_id_fk" FOREIGN KEY ("createdByUserId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "aeza_onboarding_provision" ADD CONSTRAINT "aeza_onboarding_provision_sshKeyId_ssh-key_sshKeyId_fk" FOREIGN KEY ("sshKeyId") REFERENCES "public"."ssh-key"("sshKeyId") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "aeza_onboarding_provision" ADD CONSTRAINT "aeza_onboarding_provision_dokployServerId_server_serverId_fk" FOREIGN KEY ("dokployServerId") REFERENCES "public"."server"("serverId") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
-- Legacy test records must never be treated as real deploy targets.
UPDATE "server" SET "provisionSource"='test', "serverStatus"='inactive' WHERE "name"='Тестовый сервер' AND "sshKeyId" IS NULL;
