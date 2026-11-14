# dsh-commandcode-provider

A small [dsh](https://github.com/deepseek-ai/deepseek-harness) provider for
[Command Code](https://commandcode.ai). It gives dsh one `commandcode` provider
route with:

- **API-key entry** through dsh's existing Models page, with no extra settings
  page to learn;
- **optional browser login** through a direct local URL (the Command Code
  Studio page posts an API key back to a local callback);
- **live model discovery** from the public provider catalog, with reasoning
  effort metadata from the official CLI catalog;
- **Go / GOAT / Pro plan support**: every request uses Command Code's CLI
  gateway (`POST /alpha/generate`), the transport the official `cmd` CLI uses.
  The documented Provider API answers `403 upgrade_required` for Go plans, so
  using the gateway for every plan is what makes a Go subscription work.

No quota commands, no custom tools, and no hard-coded model list.

## Install

From this checkout:

```sh
dsh plugin --profile web add /home/windupbird/Workspace/dsh-commandcode-provider
```

Then make sure the bundle is selected in the profile. Installing through the
web **Plugins** page (or `plugin_manager`) also adds it to
`dsh.profile.bundles`. If you add it by hand, the profile's `package.json`
should contain:

```json
{
  "dependencies": {
    "dsh-commandcode-provider": "file:/home/windupbird/Workspace/dsh-commandcode-provider"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "@deepseek-ai/dsh-base",
        "@deepseek-ai/dsh-web-app",
        "dsh-commandcode-provider"
      ]
    }
  }
}
```

If another Command Code provider is already installed (for example
`@jiesou/dsh-commandcode-go-provider`), disable or remove it first: both would
claim the `commandcode` route. On an existing profile, remove it from
`dsh.profile.bundles` (and optionally `dsh plugin --profile web remove
@jiesou/dsh-commandcode-go-provider`), then restart dsh.

Restart dsh (or let the profile's HMR reload it) after installing.

## Use

### API key on the Models page

Everything is configured in dsh's existing **Settings → Models** page:

1. Open **Settings → Models**.
2. Open the **Command Code** provider card.
3. Paste a Command Code API key (`user_…`) into its API-key field and press
   **Save**. The same card shows the live catalog; **Refresh** reloads it.
4. Select a Command Code model in the model picker.

The plugin registers as `commandcode` and advertises the live catalog, so no
separate settings page or model configuration is required. The key is stored
under `COMMANDCODE_API_KEY` through dsh's credentials service. The key field is
a small slot rendered on the built-in Models page itself; there is no
standalone Command Code settings page.

### Optional browser login

If you prefer a browser hand-off, open this URL in the same browser as dsh:

```txt
http://127.0.0.1:3080/commandcode/login
```

It opens Command Code Studio, which posts the API key back to
`/commandcode/login/callback`; the plugin validates it and stores it under the
same `COMMANDCODE_API_KEY` credential reference. The Models page then lists the
account's plan-filtered catalog. This is optional; the Models page API-key
field is the primary path and needs no extra page.

## Configuration

All fields are optional and can be set in the profile's
`cordis.patch.yml`:

```yaml
- id: commandcode-provider
  name: dsh-commandcode-provider
  config:
    apiKeyEnv: COMMANDCODE_API_KEY
    baseURL: https://api.commandcode.ai
    maxTokens: 64000
    defaultContextWindow: 1000000
    maxRequestImageBytes: 2097152
    plan: auto
    http1: false
```

| Field | Default | Meaning |
| --- | --- | --- |
| `apiKeyEnv` | `COMMANDCODE_API_KEY` | Credential reference resolved per request. The Models page stores keys here. |
| `baseURL` | `https://api.commandcode.ai` | Command Code API root. `/alpha/generate` is appended. |
| `maxTokens` | `64000` | Per-request output cap when the caller sends none. |
| `defaultContextWindow` | `1000000` | Fallback context capacity for an undescribed model. |
| `maxRequestImageBytes` | `2097152` | Inline base64 image budget for one request. |
| `plan` | `auto` | `auto` reads the account plan from the alpha subscription endpoint; set `go`, `goat`, `pro`, `max`, `ultra`, or `provider` to force a filter. |
| `retryPolicy` | normal defaults | Passed to dsh's retry layer. |
| `http1` | `false` | Send gateway requests over HTTP/1.1. Useful when Node's HTTP/2 multiplexing hits the gateway edge's concurrency reset. |
| `modelsUrl` | public `/provider/v1/models` | Override the model listing endpoint. |

The model catalog is filtered when the account plan is known: a Go plan sees
the models whose official catalog row is **Go and above**; GOAT/Pro/Max/Ultra
see more; a Provider-API account (or an unreadable plan) sees the full catalog.
Each model exposes exactly the reasoning efforts the official CLI catalog
lists, plus an explicit **Off** entry that sends no `reasoning_effort`.

## How it works

- `lib/index.js` registers one configurable provider, the adapter route, model
  discovery, and the web routes.
- `lib/adapter.js` + `lib/protocol.js` stream `/alpha/generate` and translate
  the gateway's line-delimited events into dsh `StreamChunk`s, including tool
  calls, reasoning, usage, and images.
- `lib/models.js` merges the public model listing with the official CLI
  catalog (`Min plan` and effort columns) and detects the account plan through
  `/alpha/whoami` + `/alpha/billing/subscriptions`.
- `lib/oauth.js` implements the optional Studio callback and key validation.
- `lib/web.js` exposes the optional login routes plus the Command Code callback
  (CORS-limited to `commandcode.ai` and `staging.commandcode.ai`, state-token
  protected).
- `lib/client.js` registers a `settings.models.provider-card` slot, so the API
  key field and live catalog appear inside the built-in Models page. It is not
  a separate settings section.

The API key is never returned by any route and never written to a URL. The
credential store is dsh's own (`ctx.credentials`), so the key entered on the
Models page is the key every request uses.

## Credits

The `/alpha/generate` protocol and adapter are adapted from
[`@jiesou/dsh-commandcode-go-provider`](https://github.com/jiesou/dsh-commandcode-go-provider)
(MIT), which in turn ports
[`brent-weatherall/opencode-commandcode-provider`](https://github.com/brent-weatherall/opencode-commandcode-provider).
The browser login flow follows
[`pi-commandcode-provider`](https://github.com/patlux/pi-commandcode-provider)
(MIT).

This is an unofficial community integration. Command Code's terms, pricing,
and availability apply.

## License

MIT
