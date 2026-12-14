/**
 * dsh-commandcode-provider — Command Code provider for the dsh harness.
 *
 * Command Code subscriptions share one CLI gateway (`POST /alpha/generate`);
 * the documented Provider API rejects Go / GOAT / Pro plans with 403
 * `upgrade_required`. This plugin therefore streams every plan through the
 * gateway that the official `cmd` CLI uses, so a Go plan works exactly like a
 * Provider-API account.
 *
 * The plugin keeps the configuration surface small:
 *
 * - one provider route (`commandcode`) configured through the web Models page;
 * - a credential reference (`COMMANDCODE_API_KEY`) the Models page writes, or
 *   an optional browser login from a direct local URL;
 * - a live model catalog filtered by the account plan when the plan can be
 *   read, so a Go account sees the models its subscription includes.
 *
 * @module dsh-commandcode-provider
 */
import { randomBytes } from 'node:crypto';
import z from '@deepseek-ai/schemastery';
import { credentialRef, normalizeApiKey } from '@deepseek-ai/dsh-credentials';
import {
    INVALID_CREDENTIAL_CODE,
    LlmError,
    resolveImageAttachmentAccess,
    resolveRetryPolicy,
    RetryPolicySchema,
} from '@deepseek-ai/dsh-llm';
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment';
import { deepEqualJson } from '@deepseek-ai/dsh-util-values';
import {
    CommandCodeAdapter,
    DEFAULT_CONTEXT_WINDOW,
    DEFAULT_MAX_REQUEST_IMAGE_BYTES,
    DEFAULT_MAX_TOKENS,
} from './adapter.js';
import { DEFAULT_MODELS_URL, scanModels } from './models.js';
import {
    buildAuthUrl,
    DEFAULT_AUTH_TIMEOUT_MS,
    sanitizeApiKey,
    validateApiKey,
} from './oauth.js';
import { registerWebRoutes } from './web.js';

export const name = 'commandcode-provider';
export const inject = ['llm'];

const DEFAULT_PROVIDER = 'commandcode';
const DEFAULT_DISPLAY_NAME = 'Command Code';
const DEFAULT_SETTINGS_NS = 'commandcode-provider';
const DEFAULT_API_KEY_ENV = 'COMMANDCODE_API_KEY';
const DEFAULT_BASE_URL = 'https://api.commandcode.ai';
const PACKAGE = 'dsh-commandcode-provider';

export const Config = z.object({
    apiKeyEnv: z.string().role('credential-ref').default(DEFAULT_API_KEY_ENV).volatile(),
    baseURL: z.string().default(DEFAULT_BASE_URL).volatile(),
    maxTokens: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_TOKENS).volatile(),
    defaultContextWindow: z.number().step(1).min(1).default(DEFAULT_CONTEXT_WINDOW).volatile(),
    maxRequestImageBytes: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_REQUEST_IMAGE_BYTES).volatile(),
    plan: z.string().default('auto').volatile(),
    retryPolicy: RetryPolicySchema.volatile(),
    http1: z.boolean().default(false).volatile(),
    modelsUrl: z.string().default(DEFAULT_MODELS_URL).volatile(),
});

/** The committed configuration as plain mutable values. */
function liveConfig(config) {
    return structuredClone({
        apiKeyEnv: config.apiKeyEnv.get(),
        baseURL: config.baseURL.get(),
        maxTokens: config.maxTokens.get(),
        defaultContextWindow: config.defaultContextWindow.get(),
        maxRequestImageBytes: config.maxRequestImageBytes.get(),
        plan: config.plan.get(),
        retryPolicy: config.retryPolicy.get(),
        http1: config.http1.get(),
        modelsUrl: config.modelsUrl.get(),
    });
}

/** Normalize a configured base URL. */
function baseUrlOf(cfg) {
    return String(cfg.baseURL ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
}

/**
 * Resolve the credential reference for one configuration. The Models page
 * writes a key under the derived reference when the profile names none, so
 * the schema default is exactly that name.
 */
function credentialRefOf(cfg) {
    const declared = cfg.apiKeyEnv;
    return credentialRef(declared === undefined || declared.length === 0 ? DEFAULT_API_KEY_ENV : declared);
}

/**
 * Judge one resolved credential value as a usable bearer key.
 *
 * `dsh-llm` no longer exports `assertUsableApiKey` (dsh 0.3); the same diagnosis
 * is built here on `normalizeApiKey` from `@deepseek-ai/dsh-credentials`, which
 * reports `empty` and `illegalCharacters` as separate reasons.
 *
 * @param raw - the credential exactly as stored or exported.
 * @param pkg - the refusing package name, prefixed to the diagnostic.
 * @param ref - the credential reference the value resolved through.
 * @returns the trimmed, usable key.
 */
function assertUsableApiKey(raw, pkg, ref) {
    const checked = normalizeApiKey(raw);
    if (checked.ok) return checked.value;
    throw new LlmError(
        checked.reason === 'empty'
            ? `${pkg}: the API key resolved from ${ref} is blank; set ${ref} to the raw key (the web Models page writes it) or export it in the launching environment`
            : `${pkg}: the API key resolved from ${ref} contains characters no HTTP header can carry; set ${ref} to the raw key alone (the web Models page writes it)`,
        INVALID_CREDENTIAL_CODE,
    );
}

/** The config fields whose change requires a catalog rescan. */
function syncSignature(cfg) {
    return JSON.stringify([cfg.apiKeyEnv, baseUrlOf(cfg), cfg.modelsUrl, cfg.plan]);
}

export function apply(ctx, config) {
    const settingsNs = ctx.fiber.entry?.options.id ?? DEFAULT_SETTINGS_NS;

    /** Live catalog shared by listModels/resolveModel and the web status route. */
    let scanned = [];
    let scannedPlan;

    /** One in-flight browser login. */
    let pendingLogin;

    const credentialsOf = () => ctx.get('credentials');

    async function resolveApiKeyFor(cfg) {
        const ref = credentialRefOf(cfg);
        const credentials = credentialsOf();
        if (credentials !== undefined) {
            const hit = await credentials.resolve(ref);
            if (hit !== undefined) return assertUsableApiKey(hit.value, PACKAGE, ref);
        } else {
            const ambient = launchEnvironmentOf(ctx).get(ref);
            if (ambient !== undefined && ambient.value.length > 0) {
                return assertUsableApiKey(ambient.value, PACKAGE, ref);
            }
        }
        throw new LlmError(
            `${PACKAGE}: no API key for provider route "${DEFAULT_PROVIDER}";`
            + ` store ${ref} through the credentials service (the web Models page or the Command Code settings page writes it),`
            + ` or export ${ref} in the launching environment`,
            'MISSING_CREDENTIAL',
        );
    }

    const resolveApiKey = () => resolveApiKeyFor(liveConfig(config));

    /**
     * One object whose getters read the committed configuration, so a settings
     * write applies to the next request without rebuilding the adapter.
     */
    const adapterConfig = {
        get displayName() {
            return DEFAULT_DISPLAY_NAME;
        },
        get baseURL() {
            return baseUrlOf(liveConfig(config));
        },
        get maxTokens() {
            return liveConfig(config).maxTokens;
        },
        get defaultContextWindow() {
            return liveConfig(config).defaultContextWindow;
        },
        get maxRequestImageBytes() {
            return liveConfig(config).maxRequestImageBytes;
        },
        get retryPolicy() {
            return resolveRetryPolicy(liveConfig(config).retryPolicy, `${PACKAGE}: retryPolicy`);
        },
        get http1() {
            return liveConfig(config).http1;
        },
        models: () => scanned,
        resolveApiKey,
        resolveAttachments: () => {
            try {
                return ctx.get('attachments');
            } catch {
                return undefined;
            }
        },
        resolveImageAccess: (attachments, ref) =>
            resolveImageAttachmentAccess(
                attachments,
                (hostPath) => ctx.get('fs')?.processPathFromHostPath(hostPath),
                ref,
            ),
    };

    const adapter = new CommandCodeAdapter(adapterConfig);

    /**
     * Scan the catalog. A key is optional: without one the plan is unknown and
     * the full public catalog is listed; with one the account's plan filters
     * the catalog so a Go subscription sees only what it can call.
     */
    let syncPromise;
    let syncAgain = false;
    let lastSyncSignature;

    async function doSync() {
        const cfg = liveConfig(config);
        let apiKey;
        try {
            apiKey = await resolveApiKeyFor(cfg);
        } catch {
            apiKey = undefined;
        }
        const result = await scanModels({
            baseURL: baseUrlOf(cfg),
            apiKey,
            planOverride: cfg.plan === 'auto' ? undefined : cfg.plan,
            modelsUrl: cfg.modelsUrl,
        });
        if (result.models.length === 0) {
            throw new Error('no models found; keeping the previous catalog');
        }
        const changed = !deepEqualJson(result.models, scanned) || result.plan !== scannedPlan;
        scanned = result.models;
        scannedPlan = result.plan;
        lastSyncSignature = syncSignature(cfg);
        ctx.logger.info(
            '[commandcode-provider] synced %d model(s), plan=%s',
            scanned.length,
            scannedPlan ?? 'unknown',
        );
        if (changed) {
            try {
                ctx.emit('llm/models-updated', DEFAULT_PROVIDER);
            } catch {
                // A topology listener failure must not fail the scan.
            }
        }
    }

    function sync() {
        if (syncPromise !== undefined) {
            syncAgain = true;
            return syncPromise;
        }
        syncPromise = (async () => {
            do {
                syncAgain = false;
                await doSync();
            } while (syncAgain);
        })().finally(() => {
            syncPromise = undefined;
        });
        return syncPromise;
    }

    /** Rescan only when the catalog-relevant configuration actually changed. */
    function syncIfConfigChanged() {
        const cfg = liveConfig(config);
        if (syncSignature(cfg) === lastSyncSignature) return;
        void sync().catch((error) => {
            ctx.logger.warn(
                '[commandcode-provider] refresh after settings change failed: %s',
                error instanceof Error ? error.message : String(error),
            );
        });
    }

    /**
     * The credential reference is the only config field that changes the
     * provider directory's authentication hint, so only a change there
     * re-registers the directory entry.
     */
    let directory;
    let registeredEntry;

    function ensureDirectory() {
        const cfg = liveConfig(config);
        const entry = {
            provider: DEFAULT_PROVIDER,
            displayName: DEFAULT_DISPLAY_NAME,
            settingsNs,
            settingsPath: [],
            defaultBaseURL: baseUrlOf(cfg),
            nativeAuth: {
                env: [String(credentialRefOf(cfg))],
                oauth: true,
            },
        };
        if (deepEqualJson(entry, registeredEntry)) return;
        if (directory === undefined) {
            directory = ctx.llm.registerConfigurableProviders([entry]);
        } else {
            directory.replace([entry]);
        }
        registeredEntry = entry;
    }

    let registration;

    function ensureRegistration() {
        if (registration !== undefined) return;
        try {
            registration = ctx.llm.registerAdapter([DEFAULT_PROVIDER], adapter);
        } catch (error) {
            throw new LlmError(
                `${PACKAGE}: provider route "${DEFAULT_PROVIDER}" is already registered;`
                + ' disable the other Command Code provider (for example @jiesou/dsh-commandcode-go-provider) and restart',
                'DUPLICATE_ADAPTER',
                { cause: error },
            );
        }
    }

    ensureDirectory();
    ensureRegistration();

    ctx.on('loader/volatile-update', () => {
        try {
            ensureDirectory();
        } catch (error) {
            ctx.logger.error(
                '[commandcode-provider] keeping the previous provider directory: %s',
                error instanceof Error ? error.message : String(error),
            );
        }
        syncIfConfigChanged();
    });

    ctx.on('credentials/reference-updated', (ref) => {
        const current = credentialRefOf(liveConfig(config));
        if (String(ref) !== String(current)) return;
        void sync().catch((error) => {
            ctx.logger.warn(
                '[commandcode-provider] refresh after credential change failed: %s',
                error instanceof Error ? error.message : String(error),
            );
        });
    });

    /**
     * Store one validated key. The web routes call this after browser login or
     * a typed key. It writes the credential reference the Models page and the
     * adapter both read.
     */
    async function storeApiKey(apiKey) {
        const credentials = credentialsOf();
        if (credentials === undefined) {
            throw new Error('the dsh credentials service is not available in this composition');
        }
        const ref = credentialRefOf(liveConfig(config));
        await credentials.set(ref, apiKey);
        return ref;
    }

    /**
     * The optional browser-login routes. The API key itself is configured on
     * dsh's built-in Models page, so the only host-side UI support needed is
     * the Studio redirect and its callback.
     */
    const webApi = {
        startLogin(origin) {
            const now = Date.now();
            if (pendingLogin !== undefined && pendingLogin.expiresAt < now) pendingLogin = undefined;
            const state = randomBytes(32).toString('base64url');
            const callback = `${origin.replace(/\/+$/, '')}/commandcode/login/callback`;
            const url = buildAuthUrl(callback, state);
            pendingLogin = {
                state,
                url,
                callback,
                status: 'pending',
                createdAt: now,
                expiresAt: now + DEFAULT_AUTH_TIMEOUT_MS,
                error: undefined,
            };
            return { url, state, expiresAt: pendingLogin.expiresAt };
        },
        async finishLogin(payload) {
            if (pendingLogin === undefined) throw new Error('no browser login is in progress');
            if (Date.now() > pendingLogin.expiresAt) {
                pendingLogin = { ...pendingLogin, status: 'expired', error: 'browser login timed out' };
                throw new Error('browser login timed out');
            }
            if (payload.state !== pendingLogin.state) throw new Error('invalid login state');
            if (payload.error !== undefined) {
                pendingLogin = {
                    ...pendingLogin,
                    status: 'error',
                    error: typeof payload.error_description === 'string'
                        ? payload.error_description
                        : String(payload.error),
                };
                return { ok: false, error: pendingLogin.error };
            }
            const key = sanitizeApiKey(payload.apiKey);
            if (key.length === 0) throw new Error('Command Code did not return an API key');
            await validateApiKey(key, { apiBase: baseUrlOf(liveConfig(config)) });
            await storeApiKey(key);
            pendingLogin = {
                ...pendingLogin,
                status: 'success',
                user: {
                    id: payload.userId,
                    name: payload.userName,
                    keyName: payload.keyName,
                },
            };
            void sync().catch((error) => {
                ctx.logger.warn(
                    '[commandcode-provider] catalog refresh after login failed: %s',
                    error instanceof Error ? error.message : String(error),
                );
            });
            return { ok: true };
        },
    };

    ctx.inject(['webServer'], (webCtx) => {
        webCtx.effect(() => {
            const disposers = registerWebRoutes(webCtx, webApi);
            return () => {
                for (const dispose of disposers) dispose();
            };
        }, 'dsh-commandcode-provider: web routes');
    });

    ctx.llm.registerModelDiscovery(settingsNs, async (request, signal) => {
        const cfg = liveConfig(config);
        // A draft request carries the key the user is still typing. A request
        // for our already-configured route carries none, so resolve the stored
        // credential; otherwise the reply would ignore the account plan.
        let apiKey = request.apiKey;
        if (apiKey === undefined && (request.provider === undefined || request.provider === DEFAULT_PROVIDER)) {
            try {
                apiKey = await resolveApiKeyFor(cfg);
            } catch {
                apiKey = undefined;
            }
        }
        const result = await scanModels({
            baseURL: request.baseURL ?? baseUrlOf(cfg),
            apiKey,
            planOverride: cfg.plan === 'auto' ? undefined : cfg.plan,
            modelsUrl: cfg.modelsUrl,
            fetchImpl: signal === undefined
                ? fetch
                : (input, init) => {
                    const timeout = init?.signal;
                    return fetch(input, {
                        ...init,
                        signal: timeout === undefined ? signal : AbortSignal.any([timeout, signal]),
                    });
                },
        });
        return result.models.map((model) => ({
            id: model.id,
            name: model.name,
            contextWindow: model.contextWindow,
            inputModalities: model.imageInput ? ['text', 'image'] : ['text'],
        }));
    });

    void sync().catch((error) => {
        ctx.logger.warn(
            '[commandcode-provider] initial catalog scan failed: %s',
            error instanceof Error ? error.message : String(error),
        );
    });
}
