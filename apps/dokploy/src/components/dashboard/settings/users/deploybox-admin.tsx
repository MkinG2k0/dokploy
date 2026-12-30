import { useState } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "~/components/ui/card";
import { useDeployBoxLocale } from "~/i18n/provider";
import { api } from "~/utils/api";
export function DeployBoxAdmin() {
	const enabled = api.deployboxAdmin.enabled.useQuery();
	return enabled.data ? <PlatformUsers /> : null;
}
function PlatformUsers() {
	const { locale } = useDeployBoxLocale();
	const ru = locale === "ru";
	const [search, setSearch] = useState("");
	const [offset, setOffset] = useState(0);
	const list = api.deployboxAdmin.users.useQuery({ search, offset });
	const stats = api.deployboxAdmin.stats.useQuery();
	const utils = api.useUtils();
	const mutation = api.deployboxAdmin.setSubscription.useMutation();
	const [edit, setEdit] = useState<{
		id: string;
		email: string;
		plan: "free" | "pro" | "agency";
		end: string;
		status: "active" | "inactive";
	} | null>(null);
	async function save() {
		if (!edit) return;
		try {
			await mutation.mutateAsync({
				targetUserId: edit.id,
				plan: edit.plan,
				status: edit.status,
				currentPeriodEnd: edit.end ? new Date(`${edit.end}T23:59:59Z`) : null,
			});
			setEdit(null);
			await Promise.all([
				utils.deployboxAdmin.users.invalidate(),
				utils.deployboxAdmin.stats.invalidate(),
			]);
			toast.success(ru ? "Тариф сохранён" : "Plan saved");
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		}
	}
	return (
		<Card>
			<CardHeader>
				<CardTitle>
					{ru ? "Пользователи платформы" : "Platform users"} (
					{stats.data?.users ?? "…"})
				</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3">
				<input
					aria-label={ru ? "Поиск email" : "Search email"}
					className="w-full rounded border bg-background p-2"
					value={search}
					onChange={(e) => {
						setSearch(e.target.value);
						setOffset(0);
					}}
					placeholder="Email"
				/>
				<div className="overflow-x-auto">
					<table className="w-full text-sm">
						<thead>
							<tr className="text-left">
								<th>Email</th>
								<th>{ru ? "Тариф" : "Plan"}</th>
								<th>{ru ? "Серверы" : "Servers"}</th>
								<th />
							</tr>
						</thead>
						<tbody>
							{list.data?.map((row) => (
								<tr key={row.id} className="border-t">
									<td className="py-2">{row.email}</td>
									<td>
										{row.plan ?? "free"} / {row.status ?? "—"}
									</td>
									<td>{row.serversQuantity}</td>
									<td>
										<Button
											size="sm"
											variant="outline"
											onClick={() =>
												setEdit({
													id: row.id,
													email: row.email,
													plan: row.plan ?? "free",
													status:
														row.status === "inactive" ? "inactive" : "active",
													end: row.currentPeriodEnd
														? new Date(row.currentPeriodEnd)
																.toISOString()
																.slice(0, 10)
														: "",
												})
											}
										>
											{ru ? "Изменить" : "Edit"}
										</Button>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
				<div className="flex gap-2">
					<Button
						variant="outline"
						disabled={!offset}
						onClick={() => setOffset(Math.max(0, offset - 50))}
					>
						←
					</Button>
					<Button
						variant="outline"
						disabled={(list.data?.length ?? 0) < 50}
						onClick={() => setOffset(offset + 50)}
					>
						→
					</Button>
				</div>
				{edit && (
					<div className="space-y-2 rounded border p-3">
						<p>{edit.email}</p>
						<select
							value={edit.plan}
							onChange={(e) =>
								setEdit({ ...edit, plan: e.target.value as typeof edit.plan })
							}
						>
							{["free", "pro", "agency"].map((p) => (
								<option key={p}>{p}</option>
							))}
						</select>
						<select
							value={edit.status}
							onChange={(e) =>
								setEdit({
									...edit,
									status: e.target.value as typeof edit.status,
								})
							}
						>
							<option>active</option>
							<option>inactive</option>
						</select>
						<input
							aria-label="Expiry (UTC)"
							type="date"
							value={edit.end}
							onChange={(e) => setEdit({ ...edit, end: e.target.value })}
						/>
						<div className="flex gap-2">
							<Button disabled={mutation.isPending} onClick={save}>
								{ru ? "Сохранить" : "Save"}
							</Button>
							<Button variant="outline" onClick={() => setEdit(null)}>
								{ru ? "Отмена" : "Cancel"}
							</Button>
						</div>
					</div>
				)}
			</CardContent>
		</Card>
	);
}
