/**
 * Command Code browser login helpers.
 *
 * Command Code Studio does not mint an OAuth token for third-party clients;
 * it hands the CLI an API key. The browser flow is therefore:
 *
 * 1. Open `https://commandcode.ai/studio/auth/cli` with our callback URL and a
 *    random state token.
 * 2. Studio authenticates the user and POSTs
 *    `{ apiKey, state, userId, userName, keyName }` to the callback.
 * 3. We validate the key against the alpha `whoami` endpoint and store it in
 *    dsh's credential store.
 *
 * The API key never appears in a URL, a log, or a status response.
 *
 * @module dsh-commandcode-provider/oauth
 */
import { randomBytes } from 'node:crypto';

/** Command Code Studio origin that starts the CLI login. */
export const STUDIO_BASE_URL = 'https://commandcode.ai';

/** Origins allowed to POST the browser callback. */
export const CALLBACK_ORIGINS = ['https://commandcode.ai', 'https://staging.commandcode.ai'];

/** How long a browser attempt may wait before the state token expires. */
export const DEFAULT_AUTH_TIMEOUT_MS = 120_000;

/** Key-validation request budget. */
export const VALIDATE_API_KEY_TIMEOUT_MS = 15_000;

export function generateStateToken() {
    return randomBytes(32).toString('base64url');
}

/** Build the Studio page URL that will POST the key back to us. */
export function buildAuthUrl(callbackUrl, state) {
    const params = new URLSearchParams({ callback: callbackUrl, state });
    return `${STUDIO_BASE_URL}/studio/auth/cli?${params.toString()}`;
}

/** Whether a browser Origin may settle the callback. */
export function isAllowedCallbackOrigin(origin) {
    return origin === undefined || origin === '' || CALLBACK_ORIGINS.includes(origin);
}

/**
 * Remove terminal paste wrappers and control characters, then trim. The API
 * key is a bearer token, so control bytes would only make the request fail
 * with an opaque ByteString error.
 */
export function sanitizeApiKey(input) {
    const esc = String.fromCharCode(27);
    return Array.from(
        String(input ?? '')
            .replaceAll(`${esc}[200~`, '')
            .replaceAll(`${esc}[201~`, '')
            .replaceAll('[200~', '')
            .replaceAll('[201~', ''),
    )
        .filter((char) => {
            const code = char.charCodeAt(0);
            return code > 31 && code !== 127;
        })
        .join('')
        .trim();
}

/** Base of the alpha endpoints; the configured base is the Provider API base. */
export function legacyApiBase(baseURL) {
    return baseURL.replace(/\/provider\/v1\/?$/, '').replace(/\/+$/, '');
}

/**
 * Validate an API key against `/alpha/whoami`. A 401 is an invalid key; any
 * other failure is reported with its status. The deadline also races the
 * request because a custom fetch may ignore its abort signal.
 */
export async function validateApiKey(apiKey, options = {}) {
    const timeoutMs = options.timeoutMs ?? VALIDATE_API_KEY_TIMEOUT_MS;
    const base = legacyApiBase(options.apiBase ?? 'https://api.commandcode.ai');
    const controller = new AbortController();
    let rejectDeadline;
    const deadline = new Promise((_resolve, reject) => {
        rejectDeadline = reject;
    });
    const timer = setTimeout(() => {
        const error = new Error(`Could not validate the Command Code API key: request timed out after ${timeoutMs}ms`);
        controller.abort(error);
        rejectDeadline?.(error);
    }, timeoutMs);

    let response;
    try {
        response = await Promise.race([
            (options.fetchImpl ?? fetch)(`${base}/alpha/whoami`, {
                headers: { accept: 'application/json', authorization: `Bearer ${apiKey}` },
                signal: controller.signal,
            }),
            deadline,
        ]);
    } catch (error) {
        if (controller.signal.aborted && controller.signal.reason instanceof Error) {
            throw controller.signal.reason;
        }
        throw new Error(
            `Could not validate the Command Code API key: ${error instanceof Error ? error.message : String(error)}`,
        );
    } finally {
        clearTimeout(timer);
    }

    if (response.status === 401) throw new Error('Invalid Command Code API key');
    if (!response.ok) throw new Error(`Could not validate the Command Code API key (${response.status})`);
    return true;
}
