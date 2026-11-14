/** Locale-free dictionary namespace used by the browser half. */
export declare const NS: 'commandcode';
/** Client services required before the provider card can register. */
export declare const inject: readonly ['slots', 'remote', 'remote.credentials', 'remote.llm'];
/** Register the Command Code provider-card slot on the built-in Models page. */
export declare function apply(ctx: unknown): void;
