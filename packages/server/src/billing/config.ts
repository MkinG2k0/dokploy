import { IS_CLOUD } from "../constants";
export const isDeployBoxBilling = () =>
	IS_CLOUD && process.env.DEPLOYBOX_BILLING_PROVIDER === "tbank";
export const isDeployBoxOnboarding = () =>
	isDeployBoxBilling() || process.env.DEPLOYBOX_ONBOARDING_ENABLED === "true";
export const isAezaProvisioningEnabled = () =>
	isDeployBoxBilling() && process.env.DEPLOYBOX_AEZA_ENABLED === "true";
export const assertTBankConfigured = () => {
	const url = process.env.DEPLOYBOX_APP_URL || process.env.NEXT_PUBLIC_APP_URL;
	if (
		!isDeployBoxBilling() ||
		!process.env.TINKOFF_TERMINAL_KEY ||
		!process.env.TINKOFF_PASSWORD ||
		!url
	)
		throw new Error("DeployBox T-Bank billing is not configured");
	const parsed = new URL(url);
	if (parsed.protocol !== "https:" && process.env.NODE_ENV === "production")
		throw new Error("DeployBox billing requires an HTTPS public URL");
};
