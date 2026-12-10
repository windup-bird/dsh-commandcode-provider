window.__ModuleLoader__.load({
	id: "dsh-commandcode-provider",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const React = require("react");
		const h = React.createElement;

		const NS = "commandcode";
		const FALLBACK_REF = "COMMANDCODE_API_KEY";
		const FALLBACK_NS = "commandcode-provider";
		const FALLBACK_ROUTE = "commandcode";
		/** Dictionary namespace owned by this card. */
		const LOCALE_NS = "commandCodeProvider";

		const zh = {
			keyLabel: "Command Code API Key",
			keyPlaceholderConfigured: "已配置 — 粘贴新的 Key 可替换",
			save: "保存",
			saving: "保存中…",
			clear: "清除",
			clearing: "清除中…",
			storedHint: "通过 dsh 的凭据服务保存为 {ref}，Key 之后不会再显示。",
			models: "模型",
			modelsUnconfigured: "模型（请先配置 Key）",
			available: "共 {count} 个可用",
			loading: "加载中…",
			notConfigured: "未配置",
			refresh: "刷新",
			refreshing: "刷新中…",
			hintPasteKey: "在上方填入 API Key 即可加载模型目录。",
			hintLoadingCatalog: "正在加载实时模型目录…",
			hintNoModels: "暂无模型返回，保存后请点刷新。",
			savedNotice: "Key 已保存为 {ref}。",
			clearedNotice: "Key 已清除。",
			errorDiscover: "模型目录加载失败",
			errorSave: "无法保存 API Key",
			errorClear: "无法清除 API Key",
		};

		const en = {
			keyLabel: "Command Code API key",
			keyPlaceholderConfigured: "configured — paste a new key to replace it",
			save: "Save",
			saving: "Saving…",
			clear: "Clear",
			clearing: "Clearing…",
			storedHint: "Stored through dsh's credentials service as {ref}. The key is never shown again.",
			models: "Models",
			modelsUnconfigured: "Models (sign in first)",
			available: "{count} available",
			loading: "loading…",
			notConfigured: "not configured",
			refresh: "Refresh",
			refreshing: "Refreshing…",
			hintPasteKey: "Paste an API key above to load the catalog.",
			hintLoadingCatalog: "Loading the live catalog…",
			hintNoModels: "No models returned yet. Use Refresh after saving.",
			savedNotice: "Key saved as {ref}.",
			clearedNotice: "Key cleared.",
			errorDiscover: "model discovery failed",
			errorSave: "could not save the API key",
			errorClear: "could not clear the API key",
		};

		/** Fill `{name}` placeholders in one localized string. */
		function fill(template, values) {
			return String(template).replace(/\{(\w+)\}/g, (match, key) =>
				values[key] === undefined ? match : String(values[key]),
			);
		}

		const styles = {
			field: { display: "flex", flexDirection: "column", gap: "6px", marginTop: "10px" },
			label: { fontSize: "12px", fontWeight: "600", opacity: 0.72 },
			row: { display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" },
			input: {
				boxSizing: "border-box",
				flex: "1 1 240px",
				minWidth: "200px",
				border: "1px solid color-mix(in srgb, currentColor 20%, transparent)",
				borderRadius: "8px",
				background: "transparent",
				color: "inherit",
				padding: "7px 10px",
				font: "inherit",
				fontSize: "13px",
			},
			button: {
				appearance: "none",
				border: "1px solid color-mix(in srgb, currentColor 22%, transparent)",
				borderRadius: "8px",
				background: "transparent",
				color: "inherit",
				padding: "6px 11px",
				font: "inherit",
				fontSize: "12px",
				cursor: "pointer",
			},
			primary: {
				appearance: "none",
				border: "1px solid transparent",
				borderRadius: "8px",
				background: "var(--dsw-alias-brand-primary-new-colorprimary-new-color, #4d6bfe)",
				color: "#fff",
				padding: "6px 11px",
				font: "inherit",
				fontSize: "12px",
				cursor: "pointer",
			},
			muted: { fontSize: "12px", opacity: 0.65, lineHeight: 1.5 },
			error: { fontSize: "12px", color: "#d33", lineHeight: 1.5 },
			notice: { fontSize: "12px", opacity: 0.78, lineHeight: 1.5 },
			list: { margin: "6px 0 0", padding: "0", listStyle: "none", display: "grid", gap: "4px" },
			model: { display: "flex", justifyContent: "space-between", gap: "12px", fontSize: "12px" },
			code: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "11px", opacity: 0.7 },
			badge: {
				display: "inline-block",
				borderRadius: "999px",
				padding: "0 6px",
				fontSize: "11px",
				background: "color-mix(in srgb, currentColor 10%, transparent)",
				whiteSpace: "nowrap",
			},
		};

		/**
		 * Provider card seated inside the built-in Models page. It is not a
		 * settings section: the Models page's own provider editor renders this
		 * slot for one provider, and the card owns the one field the built-in
		 * editor does not know how to draw for an out-of-tree adapter — the API
		 * key — plus a read-only view of the live catalog.
		 */
		function CommandCodeProviderCard(props) {
			const entry = props.provider ?? {};
			const t = typeof props.tr === "function" ? props.tr : (key) => en[key] ?? key;
			const settingsNs = typeof entry.settingsNs === "string" && entry.settingsNs.length > 0 ? entry.settingsNs : FALLBACK_NS;
			const route = typeof entry.provider === "string" && entry.provider.length > 0 ? entry.provider : FALLBACK_ROUTE;
			const ref = Array.isArray(entry.nativeAuth?.env) && entry.nativeAuth.env.length > 0
				? entry.nativeAuth.env[0]
				: FALLBACK_REF;
			const [hasKey, setHasKey] = React.useState(props.keyConfigured === true);
			const configured = hasKey;

			React.useEffect(() => {
				setHasKey(props.keyConfigured === true);
			}, [props.keyConfigured]);

			const [key, setKey] = React.useState("");
			const [busy, setBusy] = React.useState("");
			const [error, setError] = React.useState("");
			const [notice, setNotice] = React.useState("");
			const [models, setModels] = React.useState(null);

			const loadModels = React.useCallback(async (retries = 0) => {
				setBusy((current) => current || "models");
				try {
					const response = await props.discoverModels(settingsNs, { provider: route });
					if (!response.ok) throw new Error(response.error?.message ?? t("errorDiscover"));
					const value = Array.isArray(response.value) ? response.value : [];
					setModels(value);
					setError("");
					if (value.length === 0 && retries < 3) {
						setTimeout(() => {
							void loadModels(retries + 1);
						}, 1000);
					}
				} catch (cause) {
					setError(cause instanceof Error ? cause.message : String(cause));
				} finally {
					setBusy((current) => (current === "models" ? "" : current));
				}
			}, [props.discoverModels, route, settingsNs]);

			React.useEffect(() => {
				if (!configured) {
					setModels(null);
					return;
				}
				void loadModels();
			}, [loadModels, configured]);

			async function save() {
				setBusy("key");
				setError("");
				setNotice("");
				try {
					const response = await props.setCredential(ref, key);
					if (!response.ok) throw new Error(response.error?.message ?? t("errorSave"));
					setKey("");
					setHasKey(true);
					setNotice(fill(t("savedNotice"), { ref }));
					setTimeout(() => {
						void loadModels();
					}, 800);
				} catch (cause) {
					setError(cause instanceof Error ? cause.message : String(cause));
				} finally {
					setBusy("");
				}
			}

			async function clear() {
				setBusy("clear");
				setError("");
				setNotice("");
				try {
					const response = await props.unsetCredential(ref);
					if (!response.ok) throw new Error(response.error?.message ?? t("errorClear"));
					setHasKey(false);
					setModels([]);
					setNotice(t("clearedNotice"));
				} catch (cause) {
					setError(cause instanceof Error ? cause.message : String(cause));
				} finally {
					setBusy("");
				}
			}

			const visible = Array.isArray(models) ? models.slice(0, 10) : [];
			const disabled = busy !== "";

			return h(
				"div",
				{ "data-commandcode-provider-card": "true", style: { marginTop: "10px" } },
				h(
					"div",
					{ style: styles.field },
					h("span", { style: styles.label }, t("keyLabel")),
					h(
						"div",
						{ style: styles.row },
						h("input", {
							type: "password",
							style: styles.input,
							value: key,
							placeholder: configured ? t("keyPlaceholderConfigured") : "user_…",
							autoComplete: "off",
							spellCheck: false,
							disabled,
							onChange: (event) => setKey(event.target.value),
							onKeyDown: (event) => {
								if (event.key === "Enter" && key.length > 0 && !disabled) void save();
							},
						}),
						h(
							"button",
							{ type: "button", style: styles.primary, disabled: disabled || key.length === 0, onClick: save },
							busy === "key" ? t("saving") : t("save"),
						),
						configured
							? h(
									"button",
									{ type: "button", style: styles.button, disabled, onClick: clear },
									busy === "clear" ? t("clearing") : t("clear"),
								)
							: null,
					),
					h("p", { style: styles.muted }, fill(t("storedHint"), { ref })),
				),
				h(
					"div",
					{ style: { ...styles.field, gap: "4px" } },
					h(
						"div",
						{ style: styles.row },
						h("span", { style: styles.label }, configured ? t("models") : t("modelsUnconfigured")),
						h(
							"span",
							{ style: styles.muted },
							configured
								? (Array.isArray(models) ? fill(t("available"), { count: models.length }) : t("loading"))
								: t("notConfigured"),
						),
						h(
							"button",
							{ type: "button", style: styles.button, disabled: disabled || !configured, onClick: () => void loadModels() },
							busy === "models" ? t("refreshing") : t("refresh"),
						),
					),
					visible.length === 0
						? h(
								"p",
								{ style: styles.muted },
								!configured
									? t("hintPasteKey")
									: models === null
										? t("hintLoadingCatalog")
										: t("hintNoModels"),
							)
						: h(
								"ul",
								{ style: styles.list },
								visible.map((model) =>
									h(
										"li",
										{ key: model.id, style: styles.model },
										h("span", null, model.name ?? model.id, " ", h("span", { style: styles.code }, model.id)),
										h("span", { style: styles.badge }, model.contextWindow === undefined ? "—" : `${Math.round(model.contextWindow / 1000)}K`),
									),
								),
							),
				),
				error.length > 0 ? h("p", { style: styles.error, role: "alert" }, error) : null,
				notice.length > 0 ? h("p", { style: styles.notice }, notice) : null,
			);
		}

		const inject = ["slots", "locale", "remote", "remote.credentials", "remote.llm"];

		function apply(ctx) {
			const t = ctx.locale.bind(LOCALE_NS);
			ctx.effect(() => ctx.locale.register(LOCALE_NS, { zh, en }), "dsh-commandcode-provider: dictionaries");
			const actions = {
				setCredential: (ref, value) => ctx.remote.credentials.set(ref, value),
				unsetCredential: (ref) => ctx.remote.credentials.unset(ref),
				discoverModels: (settingsNs, request) => ctx.remote.llm.discoverModels(settingsNs, request),
				tr: t,
			};
			ctx.slots.inject("settings.models.provider-card", () => ctx.slots.register({
				name: "settings.models.provider-card",
				key: "commandcode-provider",
				inject: () => actions,
			}, CommandCodeProviderCard));
		}

		exports.NS = NS;
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	},
});
