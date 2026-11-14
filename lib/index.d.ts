/** Stable Cordis plugin name. */
export declare const name: 'commandcode-provider';
/** Services required before the provider can mount. */
export declare const inject: readonly ['llm'];
/** Provider configuration schema (Schemastery). */
export declare const Config: unknown;
/**
 * Mount the Command Code provider, its model discovery, and its web routes.
 * @param ctx - the plugin context.
 * @param config - the committed provider configuration.
 */
export declare function apply(ctx: unknown, config: unknown): void;
