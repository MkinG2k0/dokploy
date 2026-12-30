import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";
import {
	DEFAULT_LOCALE,
	LOCALE_STORAGE_KEY,
	resolveInitialLocale,
	type Locale,
} from "./locale";
import translations from "./literal-translations.json";

const messages = translations as Record<string, string>;
const LocaleContext = createContext<{
	locale: Locale;
	setLocale: (locale: Locale) => void;
}>({ locale: DEFAULT_LOCALE, setLocale: () => {} });

export function DeployBoxLocaleProvider({ children }: { children: ReactNode }) {
	// Match server and first client render; access browser preferences only after hydration.
	const [locale, setCurrentLocale] = useState<Locale>(DEFAULT_LOCALE);
	useEffect(() => {
		setCurrentLocale(resolveInitialLocale());
	}, []);
	useEffect(() => {
		document.documentElement.lang = locale;
	}, [locale]);
	const value = useMemo(
		() => ({
			locale,
			setLocale: (next: Locale) => {
				setCurrentLocale(next);
				try {
					window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
				} catch {
					/* preference remains available for this session */
				}
			},
		}),
		[locale],
	);
	return (
		<LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
	);
}
export function useDeployBoxLocale() {
	return useContext(LocaleContext);
}
export function localizeLiteral(locale: Locale, text: string) {
	return locale === "ru"
		? Object.hasOwn(messages, text)
			? (messages[text] ?? text)
			: text
		: text;
}
export function useLocalize() {
	const { locale } = useDeployBoxLocale();
	return (text: string) => localizeLiteral(locale, text);
}
export function L({ text }: { text: string }) {
	const t = useLocalize();
	return <>{t(text)}</>;
}
