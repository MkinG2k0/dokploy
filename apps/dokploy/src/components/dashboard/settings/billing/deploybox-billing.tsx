import { useState } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { useDeployBoxLocale } from "~/i18n/provider";
import { api } from "~/utils/api";

export function DeployBoxBilling() {
	const { locale } = useDeployBoxLocale();
	const ru = locale === "ru";
	const tr = (a: string, b: string) => (ru ? a : b);
	const plans = api.deployboxBilling.getPlans.useQuery();
	const subscription = api.deployboxBilling.getSubscription.useQuery();
	const history = api.deployboxBilling.getPayments.useQuery();
	const checkout = api.deployboxBilling.createCheckout.useMutation();
	const cancel = api.deployboxBilling.cancelSubscription.useMutation();
	const utils = api.useUtils();
	const [recurring, setRecurring] = useState(false);
	const recurringEnabled = api.deployboxBilling.recurringEnabled.useQuery();
	const money = (amount: number) =>
		new Intl.NumberFormat(ru ? "ru-RU" : "en-US", {
			style: "currency",
			currency: "RUB",
		}).format(amount / 100);
	async function pay(plan: "pro" | "agency") {
		try {
			const result = await checkout.mutateAsync({
				plan,
				billingType:
					recurringEnabled.data && recurring ? "recurring" : "one_time",
			});
			const url = new URL(result.paymentUrl);
			if (url.protocol !== "https:") throw new Error("Unsafe payment URL");
			window.location.assign(url.href);
		} catch (e) {
			toast.error(
				e instanceof Error
					? e.message
					: tr("Не удалось создать платёж", "Could not create payment"),
			);
		}
	}
	async function stop() {
		try {
			await cancel.mutateAsync();
			await utils.deployboxBilling.getSubscription.invalidate();
			toast.success(tr("Автопродление отключено", "Auto-renewal disabled"));
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		}
	}
	return (
		<div className="space-y-5">
			<Card>
				<CardHeader>
					<CardTitle>
						{tr("Текущая подписка", "Current subscription")}
					</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					<p className="text-xl font-semibold">
						{subscription.data?.plan?.toUpperCase() ?? "FREE"}
					</p>
					{subscription.data?.currentPeriodEnd && (
						<p>
							{tr("Оплачено до", "Paid until")}{" "}
							{new Date(subscription.data.currentPeriodEnd).toLocaleDateString(
								ru ? "ru-RU" : "en-US",
							)}
						</p>
					)}
					{subscription.data?.autoRenew && (
						<Button
							variant="outline"
							disabled={cancel.isPending}
							onClick={stop}
						>
							{tr("Отключить автопродление", "Disable auto-renewal")}
						</Button>
					)}
				</CardContent>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle>{tr("Тарифы DeployBox", "DeployBox plans")}</CardTitle>
				</CardHeader>
				<CardContent>
					<label className="mb-4 flex gap-2 text-sm">
						<input
							type="checkbox"
							disabled={!recurringEnabled.data}
							checked={recurringEnabled.data === true && recurring}
							onChange={(e) => setRecurring(e.target.checked)}
						/>
						{tr(
							"Автопродление каждые 30 дней",
							"Renew automatically every 30 days",
						)}
					</label>
					<div className="grid gap-3 md:grid-cols-3">
						{(["free", "pro", "agency"] as const).map((id) => {
							const plan = plans.data?.[id];
							return plan ? (
								<div key={id} className="space-y-3 rounded-lg border p-4">
									<h3 className="font-semibold">{plan.name}</h3>
									<div className="text-2xl">
										{money(plan.price)}
										<span className="text-sm text-muted-foreground">
											{" "}
											/ 30 {tr("дней", "days")}
										</span>
									</div>
									<p>
										{plan.features.availableServer} {tr("серверов", "servers")}
									</p>
									{id !== "free" && (
										<Button
											disabled={checkout.isPending}
											onClick={() => pay(id)}
										>
											{tr("Оплатить Т-Кассой", "Pay with T-Bank")}
										</Button>
									)}
								</div>
							) : null;
						})}
					</div>
					{plans.isError && <p role="alert">{plans.error.message}</p>}
				</CardContent>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle>{tr("История платежей", "Payment history")}</CardTitle>
				</CardHeader>
				<CardContent>
					<div className="overflow-x-auto">
						<table className="w-full text-sm">
							<thead>
								<tr className="text-left">
									<th>{tr("Дата", "Date")}</th>
									<th>{tr("Описание", "Description")}</th>
									<th>{tr("Сумма", "Amount")}</th>
									<th>{tr("Статус", "Status")}</th>
								</tr>
							</thead>
							<tbody>
								{history.data?.map((p) => (
									<tr key={p.id} className="border-t">
										<td className="py-2">
											{new Date(p.createdAt).toLocaleDateString(
												ru ? "ru-RU" : "en-US",
											)}
										</td>
										<td>{p.description}</td>
										<td>{money(p.amount)}</td>
										<td>{p.status}</td>
									</tr>
								))}
							</tbody>
						</table>
						{history.data?.length === 0 && (
							<p className="py-3 text-muted-foreground">
								{tr("Платежей пока нет", "No payments yet")}
							</p>
						)}
						{history.isError && <p role="alert">{history.error.message}</p>}
					</div>
				</CardContent>
			</Card>
		</div>
	);
}
