import { ShowDeployment } from "~/components/dashboard/application/deployments/show-deployment";
import { getDemoLogs } from "./deploybox-demo";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { ShowGitProviders } from "~/components/dashboard/settings/git/show-git-providers";
import { useDeployBoxLocale } from "~/i18n/provider";
import { api } from "~/utils/api";
import { ConnectScreen } from "./cloud/connect-screen";

type Step = 1 | 2 | 3 | 4;
type Source = "git" | "github" | "gitlab" | "bitbucket" | "gitea";
const KEY = "deploybox-onboarding-step";
export function DeployBoxWizard({
	onClose,
	aezaId,
	initialStep,
}: {
	onClose: () => Promise<void>;
	aezaId?: string;
	initialStep?: string | null;
}) {
	const { locale } = useDeployBoxLocale();
	const ru = locale === "ru";
	const t = (a: string, b: string) => (ru ? a : b);
	const navigate = useNavigate();
	const [step, setStep] = useState<Step>(1);
	const [maxStep, setMaxStep] = useState<Step>(1);
	const [savedStep, setSavedStep] = useState(
		Number(initialStep?.split(":")[1]) || 1,
	);
	useEffect(() => {
		try {
			const stored = JSON.parse(localStorage.getItem(KEY) || "null");
			if (stored?.step >= 1 && stored.step <= 4) setSavedStep(stored.step);
		} catch {}
	}, []);
	const [mode, setMode] = useState<"test" | "real" | null>(null);
	const [serverId, setServerId] = useState("");
	const [connecting, setConnecting] = useState(false);
	const [source, setSource] = useState<Source>("git");
	const [integration, setIntegration] = useState("");
	const [repo, setRepo] = useState("");
	const [owner, setOwner] = useState("");
	const [gitlabId, setGitlabId] = useState("");
	const [branch, setBranch] = useState("main");
	const [name, setName] = useState("");
	const [buildType, setBuildType] = useState<
		"nixpacks" | "dockerfile" | "railpack" | "static"
	>("nixpacks");
	const [dockerfile, setDockerfile] = useState("Dockerfile");
	const [showLogs, setShowLogs] = useState(false);
	const [setupComplete, setSetupComplete] = useState(false);
	const setupServer = api.server.setup.useMutation();
	const saveBuild = api.application.saveBuildType.useMutation();
	const [skipped, setSkipped] = useState(false);
	const [logs, setLogs] = useState<string[]>([]);
	const [running, setRunning] = useState(false);
	const [finished, setFinished] = useState(false);
	const projectRef = useRef<
		| { projectId: string; environmentId: string; applicationId?: string }
		| undefined
	>(undefined);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const [provisionId, setProvisionId] = useState(aezaId ?? "");
	const serverList = api.server.withSSHKey.useQuery();
	const providers = api.gitProvider.getAll.useQuery(undefined, {
		enabled: mode !== "test",
	});
	const plans = api.deployboxOnboarding.aezaPlans.useQuery();
	const checkout = api.deployboxOnboarding.createAezaCheckout.useMutation();
	const provision = api.deployboxOnboarding.provisionPaidAeza.useMutation();
	const aeza = api.deployboxOnboarding.aezaStatus.useQuery(
		{ provisionId },
		{ enabled: !!provisionId, refetchInterval: 5000 },
	);
	const saveStep = api.project.saveOnboardingStep.useMutation();
	const createProject = api.project.create.useMutation();
	const createApp = api.application.create.useMutation();
	const saveGit = api.application.saveGitProvider.useMutation();
	const saveGithub = api.application.saveGithubProvider.useMutation();
	const saveGitlab = api.application.saveGitlabProvider.useMutation();
	const saveBitbucket = api.application.saveBitbucketProvider.useMutation();
	const saveGitea = api.application.saveGiteaProvider.useMutation();
	const deploy = api.application.deploy.useMutation();
	const [deploymentApp, setDeploymentApp] = useState("");
	const deployment = api.deployment.all.useQuery(
		{ applicationId: deploymentApp },
		{ enabled: !!deploymentApp && !finished, refetchInterval: 3000 },
	);
	useEffect(
		() => () => {
			if (timer.current) clearTimeout(timer.current);
		},
		[],
	);
	useEffect(() => {
		if (aeza.data?.status === "active" && aeza.data.serverId) {
			setServerId(aeza.data.serverId);
			setMode("real");
			void serverList.refetch();
		}
	}, [aeza.data?.status, aeza.data?.serverId]);
	useEffect(() => {
		const latest = deployment.data?.[0];
		if (!latest || !deploymentApp) return;
		setLogs((prev) => [
			...prev.filter((l) => !l.startsWith("Deployment status:")),
			`Deployment status: ${latest.status}`,
		]);
		if (latest.status === "done" || latest.status === "error") {
			setRunning(false);
			setFinished(latest.status === "done");
		}
	}, [deployment.data, deploymentApp]);
	// Only the step is saved, never credentials or form data. After reload, revalidate prior selections before advancing.
	const go = (next: Step) => {
		setStep(next);
		setMaxStep((prev) => Math.max(prev, next) as Step);
		try {
			localStorage.setItem(KEY, JSON.stringify({ step: next }));
		} catch {}
		saveStep.mutate({ step: `deploybox:${next}` });
	};
	const finish = async () => {
		await onClose();
		try {
			localStorage.removeItem(KEY);
		} catch {}
		await navigate({ to: "/projects" });
	};
	const chooseServer = (id: string) => {
		setMode("real");
		setServerId(id);
	};
	const choices =
		providers.data?.filter(
			(p) =>
				p.providerType === source ||
				Boolean(p[source as "github" | "gitlab" | "bitbucket" | "gitea"]),
		) ?? [];
	const validSource =
		source === "git"
			? /^https:\/\//.test(repo)
			: !!integration &&
				!!owner.trim() &&
				!!repo.trim() &&
				(source !== "gitlab" || /^\d+$/.test(gitlabId));
	const append = (line: string) => setLogs((p) => [...p, line]);
	const run = async () => {
		if (running || finished) return;
		setRunning(true);
		setLogs([]);
		if (mode === "test") {
			const lines = getDemoLogs();
			let index = 0;
			const tick = () => {
				append(lines[index++]!);
				if (index === lines.length) {
					setRunning(false);
					setFinished(true);
					return;
				}
				timer.current = setTimeout(tick, 600);
			};
			tick();
			return;
		}
		if (skipped) {
			setRunning(false);
			setFinished(true);
			return;
		}
		try {
			if (!serverId || !validSource)
				throw new Error(
					t("Проверьте сервер и репозиторий", "Check server and repository"),
				);
			let record = projectRef.current;
			if (!record) {
				const p = await createProject.mutateAsync({
					name: name.trim() || repo.split("/").at(-1) || "DeployBox project",
					description: "",
					env: "",
				});
				record = {
					projectId: p.project.projectId,
					environmentId: p.environment.environmentId,
				};
				projectRef.current = record;
			}
			append(t("Проект готов", "Project ready"));
			if (!record.applicationId) {
				const app = await createApp.mutateAsync({
					name: name.trim() || "DeployBox app",
					environmentId: record.environmentId,
					serverId,
					sourceType: source,
				});
				record.applicationId = app.applicationId;
			}
			const applicationId = record.applicationId;
			const provider = choices.find((p) => p.gitProviderId === integration);
			const common = { applicationId, watchPaths: [], enableSubmodules: false };
			if (source === "git")
				await saveGit.mutateAsync({
					...common,
					customGitUrl: repo,
					customGitBranch: branch,
					customGitBuildPath: "/",
					customGitSSHKeyId: null,
				});
			else if (source === "github" && provider?.github)
				await saveGithub.mutateAsync({
					...common,
					githubId: provider.github.githubId,
					owner,
					repository: repo,
					branch,
					buildPath: "/",
					triggerType: "push",
				});
			else if (source === "gitlab" && provider?.gitlab)
				await saveGitlab.mutateAsync({
					...common,
					gitlabId: provider.gitlab.gitlabId,
					gitlabOwner: owner,
					gitlabRepository: repo,
					gitlabBranch: branch,
					gitlabBuildPath: "/",
					gitlabProjectId: Number(gitlabId),
					gitlabPathNamespace: `${owner}/${repo}`,
				});
			else if (source === "bitbucket" && provider?.bitbucket)
				await saveBitbucket.mutateAsync({
					...common,
					bitbucketId: provider.bitbucket.bitbucketId,
					bitbucketOwner: owner,
					bitbucketRepository: repo,
					bitbucketRepositorySlug: repo,
					bitbucketBranch: branch,
					bitbucketBuildPath: "/",
				});
			else if (source === "gitea" && provider?.gitea)
				await saveGitea.mutateAsync({
					...common,
					giteaId: provider.gitea.giteaId,
					giteaOwner: owner,
					giteaRepository: repo,
					giteaBranch: branch,
					giteaBuildPath: "/",
				});
			else
				throw new Error(
					t(
						"Выберите подключённый Git-провайдер",
						"Choose a connected Git provider",
					),
				);
			append(t("Источник настроен", "Source configured"));
			await saveBuild.mutateAsync({
				applicationId,
				buildType,
				dockerfile: buildType === "dockerfile" ? dockerfile : null,
				dockerContextPath: buildType === "dockerfile" ? "." : null,
				dockerBuildStage: null,
				herokuVersion: null,
				railpackVersion: null,
				publishDirectory: null,
				isStaticSpa: false,
			});
			await deploy.mutateAsync({ applicationId });
			setDeploymentApp(applicationId);
			append(t("Деплой поставлен в очередь", "Deployment queued"));
		} catch (e) {
			setRunning(false);
			toast.error(e instanceof Error ? e.message : String(e));
		}
	};
	return (
		<main className="mx-auto min-h-screen max-w-5xl space-y-5 p-6">
			<header>
				<p className="text-sm text-muted-foreground">DeployBox</p>
				<h1 className="text-3xl font-semibold">
					{t("Первый деплой", "First deployment")}
				</h1>
			</header>
			<nav className="grid grid-cols-4 gap-2">
				{[
					t("Сервер", "Server"),
					t("Репозиторий", "Repository"),
					t("Настройка", "Setup"),
					t("Деплой", "Deploy"),
				].map((label, i) => (
					<Button
						key={label}
						variant={step === i + 1 ? "default" : "outline"}
						disabled={i + 1 > maxStep || running}
						onClick={() => go((i + 1) as Step)}
					>
						{i + 1}. {label}
					</Button>
				))}
			</nav>
			{mode === "test" && (
				<p
					role="status"
					className="rounded border border-amber-500 p-3 text-sm"
				>
					{t(
						"Тестовый режим: никаких реальных серверов, платежей и деплоев.",
						"Test mode: no real servers, payments or deployments.",
					)}
				</p>
			)}
			{step === 1 && savedStep > 1 && (
				<p className="text-sm text-muted-foreground">
					{t(
						`Ранее вы дошли до шага ${savedStep}. Повторно выберите сервер и репозиторий.`,
						`You previously reached step ${savedStep}. Revalidate your server and repository.`,
					)}
				</p>
			)}
			<Card>
				<CardHeader>
					<CardTitle>
						{step === 1
							? t("Выберите сервер", "Choose a server")
							: step === 2
								? t("Подключите репозиторий", "Connect a repository")
								: step === 3
									? t("Настройте проект", "Configure project")
									: t("Запустите деплой", "Start deployment")}
					</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					{step === 1 && (
						<>
							<Button
								variant={mode === "test" ? "default" : "outline"}
								onClick={() => {
									setMode("test");
									setServerId("");
									setConnecting(false);
								}}
							>
								{" "}
								{t("Тестовый сервер", "Test server")}
							</Button>
							<div className="space-y-2">
								<label htmlFor="dbx-existing-server">
									{t("Существующий сервер", "Existing server")}
								</label>
								<select
									id="dbx-existing-server"
									className="block w-full rounded border bg-background p-2"
									value={serverId}
									onChange={(e) => chooseServer(e.target.value)}
								>
									<option value="">{t("Выбрать", "Select")}</option>
									{serverList.data
										?.filter((s) => s.name !== "Тестовый сервер")
										.map((s) => (
											<option key={s.serverId} value={s.serverId}>
												{s.name}
											</option>
										))}
								</select>
								<Button
									variant="outline"
									onClick={() => setConnecting((v) => !v)}
								>
									{t("Подключить свой VPS", "Connect your VPS")}
								</Button>
								{connecting && (
									<ConnectScreen
										onBack={() => setConnecting(false)}
										onConnected={() => {
											setConnecting(false);
											void serverList.refetch();
										}}
									/>
								)}
							</div>
							{(plans.data ?? []).length > 0 && (
								<div className="grid grid-cols-3 gap-2">
									{plans.data?.map((p) => (
										<Button
											key={p.id}
											variant="outline"
											disabled={checkout.isPending || !!provisionId}
											onClick={async () => {
												try {
													const result = await checkout.mutateAsync({
														tariff: p.id,
													});
													setProvisionId(result.provisionId);
													const url = new URL(result.paymentUrl);
													if (url.protocol !== "https:")
														throw new Error("Unsafe payment URL");
													window.location.assign(url.href);
												} catch (e) {
													toast.error(String(e));
												}
											}}
										>
											{p.id}: {p.amount / 100} ₽
										</Button>
									))}
								</div>
							)}
							{provisionId && (
								<div>
									<p>
										{aeza.data?.paid
											? t("Оплата получена", "Payment confirmed")
											: t(
													"Ожидаем подтверждение платежа",
													"Waiting for payment",
												)}
									</p>
									<p>{aeza.data?.message ?? aeza.data?.status}</p>
									<Button
										disabled={
											!aeza.data?.paid ||
											provision.isPending ||
											aeza.data?.status !== "provisioning"
										}
										onClick={async () => {
											try {
												await provision.mutateAsync({ provisionId });
												await aeza.refetch();
											} catch (e) {
												toast.error(String(e));
											}
										}}
									>
										{t(
											"Создать / проверить сервер",
											"Provision / check server",
										)}
									</Button>
								</div>
							)}
						</>
					)}
					{step === 2 && (
						<>
							{mode === "test" ? (
								<p>
									{t(
										"Можно ввести пример репозитория или пропустить шаг.",
										"Enter an example repository or skip this step.",
									)}
								</p>
							) : (
								<ShowGitProviders />
							)}
							<select
								value={source}
								onChange={(e) => {
									setSource(e.target.value as Source);
									setIntegration("");
								}}
								className="w-full rounded border bg-background p-2"
							>
								{["git", "github", "gitlab", "bitbucket", "gitea"].map((v) => (
									<option key={v}>{v}</option>
								))}
							</select>
							{source !== "git" && (
								<>
									<select
										className="w-full rounded border bg-background p-2"
										value={integration}
										onChange={(e) => setIntegration(e.target.value)}
									>
										<option value="">Git integration</option>
										{choices.map((p) => (
											<option key={p.gitProviderId} value={p.gitProviderId}>
												{p.name}
											</option>
										))}
									</select>
									<input
										placeholder="Owner / namespace"
										className="w-full rounded border bg-background p-2"
										value={owner}
										onChange={(e) => setOwner(e.target.value)}
									/>
								</>
							)}
							<input
								className="w-full rounded border bg-background p-2"
								placeholder={
									source === "git"
										? "https://github.com/example/project.git"
										: "Repository name"
								}
								value={repo}
								onChange={(e) => setRepo(e.target.value)}
							/>
							{source === "gitlab" && (
								<input
									className="w-full rounded border bg-background p-2"
									placeholder="GitLab project ID"
									value={gitlabId}
									onChange={(e) => setGitlabId(e.target.value)}
								/>
							)}
							<input
								className="w-full rounded border bg-background p-2"
								placeholder="Branch"
								value={branch}
								onChange={(e) => setBranch(e.target.value)}
							/>
						</>
					)}
					{step === 1 &&
						mode === "real" &&
						aeza.data?.serverId === serverId &&
						!setupComplete && (
							<Button
								disabled={setupServer.isPending}
								onClick={async () => {
									try {
										const ok = await setupServer.mutateAsync({ serverId });
										if (ok) setSetupComplete(true);
										else
											toast.error(
												t(
													"Настройка сервера завершилась ошибкой",
													"Server setup failed",
												),
											);
									} catch (e) {
										toast.error(String(e));
									}
								}}
							>
								{t(
									"Установить компоненты Dokploy на VPS",
									"Set up Dokploy components on VPS",
								)}
							</Button>
						)}
					{step === 3 && (
						<>
							<label htmlFor="dbx-project-name">
								{t("Название проекта", "Project name")}
							</label>
							<input
								id="dbx-project-name"
								className="w-full rounded border bg-background p-2"
								placeholder={repo.split("/").at(-1) || "DeployBox app"}
								value={name}
								onChange={(e) => setName(e.target.value)}
							/>
							<select
								className="w-full rounded border bg-background p-2"
								value={buildType}
								onChange={(e) =>
									setBuildType(e.target.value as typeof buildType)
								}
							>
								{["nixpacks", "dockerfile", "railpack", "static"].map((b) => (
									<option key={b}>{b}</option>
								))}
							</select>
							{buildType === "dockerfile" && (
								<input
									className="w-full rounded border bg-background p-2"
									value={dockerfile}
									onChange={(e) => setDockerfile(e.target.value)}
									placeholder="Dockerfile"
								/>
							)}
							<p className="text-muted-foreground text-sm">
								{t(
									"Дополнительные параметры сборки можно уточнить в настройках приложения.",
									"Build configuration may be refined in application settings.",
								)}
							</p>
						</>
					)}
					{step === 4 && (
						<>
							<Button disabled={running || finished} onClick={run}>
								{mode === "test"
									? t("Симулировать деплой", "Simulate deployment")
									: skipped
										? t("Завершить без деплоя", "Finish without deploying")
										: t("Деплой", "Deploy")}
							</Button>
							<pre
								className="min-h-28 whitespace-pre-wrap rounded bg-muted p-3 text-sm"
								aria-live="polite"
							>
								{logs.join("\n")}
							</pre>
							{finished && (
								<p>
									{t(
										"Готово. Перейдите к проектам, настройте домен и мониторинг.",
										"Done. Open projects, configure domains and monitoring.",
									)}
								</p>
							)}
						</>
					)}
					{step === 4 && deployment.data?.[0]?.logPath && (
						<>
							<Button variant="outline" onClick={() => setShowLogs(true)}>
								{t("Открыть логи деплоя", "Open deployment logs")}
							</Button>
							<ShowDeployment
								logPath={deployment.data[0].logPath}
								serverId={serverId || undefined}
								open={showLogs}
								onClose={() => setShowLogs(false)}
							/>
						</>
					)}
					<div className="flex justify-between gap-2">
						<Button
							variant="outline"
							disabled={step === 1 || running}
							onClick={() => go((step - 1) as Step)}
						>
							{t("Назад", "Back")}
						</Button>
						{(step === 2 || step === 3) && (
							<Button
								variant="ghost"
								onClick={() => {
									if (step === 2) setSkipped(true);
									go(4);
								}}
							>
								{t("Пропустить", "Skip")}
							</Button>
						)}
						{step < 4 ? (
							<Button
								disabled={
									step === 1
										? !mode ||
											(mode === "real" &&
												(!serverId ||
													(serverId === aeza.data?.serverId && !setupComplete)))
										: step === 2
											? mode !== "test" && !validSource
											: false
								}
								onClick={() => {
									if (step === 2) setSkipped(false);
									go((step + 1) as Step);
								}}
							>
								{t("Далее", "Next")}
							</Button>
						) : (
							<Button disabled={running || !finished} onClick={finish}>
								{t("На панель", "Dashboard")}
							</Button>
						)}
					</div>
				</CardContent>
			</Card>
		</main>
	);
}
