/**
 * Command Code model discovery and plan filtering.
 *
 * The public listing (`GET /provider/v1/models`) discloses ids, names, and
 * context sizes but neither plan membership nor reasoning support. The
 * official `command-code` CLI ships both in its bundled
 * `reference/models.md`; we read that live from unpkg so it tracks `latest`
 * instead of a checked-in snapshot. A Go subscription only reaches the models
 * whose `Min plan` column is "Go and above"; higher plans reach more, and a
 * Provider-API account is not plan-gated at all. The account's plan comes from
 * the alpha subscription endpoint when a key is available; when it cannot be
 * determined the full catalog is listed rather than guessing a filter.
 *
 * @module dsh-commandcode-provider/models
 */

/** Public model listing; open endpoint, no auth needed. */
export const DEFAULT_MODELS_URL = 'https://api.commandcode.ai/provider/v1/models';

/**
 * Official CLI catalog served from npm. unpkg re-resolves `@latest` quickly;
 * jsDelivr has been observed pinning a stale catalog for hours.
 */
export const CATALOG_URL = 'https://unpkg.com/command-code@latest/dist/bundled/command-code-knowledge/reference/models.md';

/** Per-request fetch budget for the upstream catalog endpoints. */
export const FETCH_TIMEOUT_MS = 30_000;

/** Context capacity assumed when the listing discloses none. */
export const FALLBACK_CONTEXT_WINDOW = 262_144;

/**
 * Model ids the official CLI classifies as text-only (its bundled
 * `isKnownTextOnlyModel` denylist). Every id outside this set is treated as
 * image-capable, matching the CLI's own "vision unless known text-only"
 * fallback for its catalog.
 */
const TEXT_ONLY_MODELS = new Set([
    'deepseek/deepseek-v4-pro',
    'deepseek/deepseek-v4-flash',
    'deepseek/deepseek-v4-flash-fast',
    'zai-org/glm-5.3',
    'zai-org/glm-5.2',
    'zai-org/glm-5.2-fast',
    'zai-org/glm-5.1',
    'zai-org/glm-5',
    'minimaxai/minimax-m2.7',
    'minimax/minimax-m2.7-free',
    'minimaxai/minimax-m2.5',
    'xiaomi/mimo-v2.5-pro',
    'qwen/qwen3.6-max-preview',
    'qwen/qwen3.7-max',
    'stepfun/step-3.5-flash',
    'tencent/hy4-preview',
    'tencent/hy3',
    'tencent/hy3-paid',
    'nvidia/nemotron-3-ultra-550b-a55b',
    'poolside/laguna-s-2.1-free',
    'inclusionai/ling-3.0-flash-free',
    'xai/grok-4.6',
]);

/** Plan ranks, lowest first. `provider` means every model is available. */
const PLAN_RANK = {
    go: 1,
    goat: 2,
    pro: 3,
    max: 4,
    ultra: 5,
    provider: 99,
};

function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function positiveNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function nonEmptyString(value) {
    return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** The CLI ignores a trailing `-YYYYMMDD` deployment suffix when matching. */
function canonicalModelId(id) {
    return id.toLowerCase().replace(/-\d{8}$/, '');
}

/** Whether a model id accepts image input under the official CLI's classification. */
export function imageCapable(id) {
    return !TEXT_ONLY_MODELS.has(canonicalModelId(id));
}

/**
 * The listing reuses one display name across the paid and free tier of the
 * same model; mark the free tier so the two stay distinguishable.
 */
export function displayName(id, name) {
    return id.endsWith('-free') && !/free/i.test(name) ? `${name} (free)` : name;
}

/**
 * Parse the effort column of `reference/models.md`. A dash means the model
 * chooses its own reasoning depth and exposes no explicit effort selector.
 */
function parseEfforts(raw) {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed === '—' || trimmed === '-') return undefined;
    return trimmed
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
}

/**
 * Parse `reference/models.md` rows into model id -> catalog entry.
 * Row shape: | `id` | Name | Context | Efforts | $/1M … | Min plan | Best for |
 */
export function parseCatalog(markdown) {
    const byId = new Map();
    for (const line of markdown.split('\n')) {
        if (!line.trimStart().startsWith('|')) continue;
        const cells = line.split('|').map((cell) => cell.trim());
        const id = cells[1]?.startsWith('`') === true ? cells[1].replace(/`/g, '') : undefined;
        const minPlan = nonEmptyString(cells[6]);
        if (id === undefined || minPlan === undefined) continue;
        const efforts = parseEfforts(cells[4] ?? '');
        byId.set(id, { minPlan, ...(efforts === undefined ? {} : { efforts }) });
    }
    return byId;
}

/** Fetch the official CLI catalog: per-model plan membership and efforts. */
export async function fetchCatalog(url = CATALOG_URL, fetchImpl = fetch) {
    const response = await fetchImpl(url, {
        headers: { accept: 'text/markdown' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Command Code catalog answered HTTP ${response.status}`);
    return parseCatalog(await response.text());
}

/** Fetch the public provider model listing. */
export async function fetchProviderModels(url = DEFAULT_MODELS_URL, fetchImpl = fetch) {
    const response = await fetchImpl(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Command Code models endpoint answered HTTP ${response.status}`);
    const payload = await response.json();
    if (!isRecord(payload) || !Array.isArray(payload.data)) {
        throw new Error('Command Code models endpoint returned an unexpected shape');
    }
    const models = [];
    for (const raw of payload.data) {
        if (!isRecord(raw)) continue;
        const id = nonEmptyString(raw.id);
        if (id === undefined) continue;
        models.push({
            id,
            name: displayName(id, nonEmptyString(raw.name) ?? id.split('/').pop() ?? id),
            contextWindow:
                positiveNumber(raw.context_length) ??
                positiveNumber(raw.context_window) ??
                FALLBACK_CONTEXT_WINDOW,
        });
    }
    return models;
}

/**
 * Normalize a subscription `planId` to a rank key. `provider` (or an unknown
 * plan) means "list everything"; a known CLI plan filters by its rank.
 */
export function normalizePlanId(raw) {
    const value = nonEmptyString(raw)?.toLowerCase().trim();
    if (value === undefined) return undefined;
    // Subscription ids are namespaced (`individual-go-v1`, `teams-pro`,
    // `individual-provider`), so match whole tokens rather than substrings:
    // `go` must not match `goat`, and `pro` must not match `provider`.
    const tokens = value.split(/[^a-z0-9]+/).filter((token) => token.length > 0);
    if (tokens.includes('ultra')) return 'ultra';
    if (tokens.includes('max')) return 'max';
    if (tokens.includes('goat')) return 'goat';
    if (tokens.includes('provider')) return 'provider';
    if (tokens.includes('pro')) return 'pro';
    if (tokens.includes('go')) return 'go';
    return undefined;
}

/** Rank of a `Min plan` cell, or 0 when the cell names no known plan. */
export function minPlanRank(minPlan) {
    const first = minPlan.trim().split(/\s+/)[0]?.toLowerCase();
    return PLAN_RANK[first] ?? 0;
}

/** Whether a model with this `Min plan` cell is reachable on `plan`. */
export function planIncludes(plan, minPlan) {
    if (plan === undefined || plan === 'provider') return true;
    const rank = PLAN_RANK[plan];
    if (rank === undefined) return true;
    return minPlanRank(minPlan) <= rank;
}

/**
 * Read the account plan from the alpha endpoints. Returns undefined when the
 * account is not plan-scoped (Provider API) or the endpoints cannot answer;
 * callers then list the full catalog instead of guessing a filter.
 */
export async function detectPlan(apiKey, baseURL, fetchImpl = fetch) {
    if (apiKey === undefined || apiKey.length === 0) return undefined;
    const base = baseURL.replace(/\/+$/, '');
    const headers = {
        accept: 'application/json',
        authorization: `Bearer ${apiKey}`,
    };
    const budget = AbortSignal.timeout(15_000);
    let whoami;
    try {
        const response = await fetchImpl(`${base}/alpha/whoami`, { headers, signal: budget });
        if (!response.ok) return undefined;
        whoami = await response.json();
    } catch {
        return undefined;
    }
    if (!isRecord(whoami)) return undefined;
    const org = isRecord(whoami.org) ? whoami.org : undefined;
    const orgId = nonEmptyString(org?.id);
    const query = orgId === undefined ? '' : `?orgId=${encodeURIComponent(orgId)}`;
    try {
        const response = await fetchImpl(`${base}/alpha/billing/subscriptions${query}`, {
            headers,
            signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) return undefined;
        const payload = await response.json();
        if (!isRecord(payload)) return undefined;
        const data = isRecord(payload.data) ? payload.data : payload;
        return normalizePlanId(nonEmptyString(data.planId));
    } catch {
        return undefined;
    }
}

/**
 * Merge the public listing with the CLI catalog into the adapter's model
 * catalog. Models the CLI catalog does not describe are kept (the listing can
 * lead the catalog) with no reasoning metadata and no plan filter.
 */
export function buildModels(providerModels, catalog, plan) {
    const models = [];
    for (const entry of providerModels) {
        const cli = catalog.get(entry.id);
        if (cli !== undefined && !planIncludes(plan, cli.minPlan)) continue;
        models.push({
            id: entry.id,
            name: entry.name,
            contextWindow: entry.contextWindow,
            imageInput: imageCapable(entry.id),
            minPlan: cli?.minPlan,
            ...(cli?.efforts === undefined ? {} : { efforts: cli.efforts }),
        });
    }
    models.sort((left, right) => left.id.localeCompare(right.id));
    return models;
}

/**
 * One catalog scan: listing + CLI catalog in parallel, then the account plan
 * when a key is available. A failed plan read degrades to the full catalog.
 */
export async function scanModels({
    baseURL,
    apiKey,
    planOverride,
    fetchImpl = fetch,
    modelsUrl = DEFAULT_MODELS_URL,
    catalogUrl = CATALOG_URL,
} = {}) {
    const [providerModels, catalog] = await Promise.all([
        fetchProviderModels(modelsUrl, fetchImpl),
        fetchCatalog(catalogUrl, fetchImpl),
    ]);
    const plan = normalizePlanId(planOverride) ?? (await detectPlan(apiKey, baseURL, fetchImpl));
    return { models: buildModels(providerModels, catalog, plan), plan };
}
