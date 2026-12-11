# dsh-commandcode-provider

A community [dsh](https://github.com/deepseek-ai/deepseek-harness) provider for
[Command Code](https://commandcode.ai). It adds one `commandcode` route with:

- API-key setup on dsh's own **Settings → Models** page;
- optional browser login through Command Code Studio;
- live, plan-filtered model discovery;
- Command Code's `/alpha/generate` gateway for every plan, including Go
  (the documented Provider API refuses Go with `403 upgrade_required`).

No custom tools and no hard-coded model list.

## Install

```sh
dsh plugin --profile web add <path-to-this-package>
```

Installing through the web **Plugins** page works too and adds the bundle to
`dsh.profile.bundles`. Disable any other Command Code provider first: both would
claim the `commandcode` route.

## Use

1. Open **Settings → Models**.
2. Click **Edit** on the **Command Code** row.
3. Paste a `user_…` key and press **Save**; **Refresh** reloads the catalog.
4. Pick a Command Code model in the composer.

The key is stored as `COMMANDCODE_API_KEY` through dsh's credentials service and
is never shown again.

### Optional browser login

Open `http://127.0.0.1:3080/commandcode/login` in the same browser. Command
Code Studio posts the key back to `/commandcode/login/callback`, which stores it
under the same reference.

## Configuration

Optional fields in the profile's `cordis.patch.yml`:

| Field | Default | Meaning |
| --- | --- | --- |
| `apiKeyEnv` | `COMMANDCODE_API_KEY` | Credential reference the adapter reads. |
| `baseURL` | `https://api.commandcode.ai` | API root; `/alpha/generate` is appended. |
| `plan` | `auto` | `auto`, or `go`, `goat`, `pro`, `max`, `ultra`, `provider`. |
| `maxTokens` | `64000` | Default output cap. |
| `defaultContextWindow` | `1000000` | Fallback context size. |
| `maxRequestImageBytes` | `2097152` | Inline image budget. |
| `http1` | `false` | Force HTTP/1.1 for gateway requests. |
| `modelsUrl` | public model listing | Override the listing endpoint. |
| `retryPolicy` | dsh defaults | Passed to the retry layer. |

Models are filtered by account plan. Each exposes the official CLI catalog's
reasoning efforts plus **Off**.

## How it works

`lib/index.js` registers the route, model directory, discovery, and web routes.
`lib/adapter.js` and `lib/protocol.js` stream `/alpha/generate`; `lib/models.js`
merges the public listing with the CLI catalog and detects the plan;
`lib/client.js` adds the API-key/models card inside the provider editor in
**Settings → Models**.

## Credits

Adapted from [`@jiesou/dsh-commandcode-go-provider`](https://github.com/jiesou/dsh-commandcode-go-provider)
and [`brent-weatherall/opencode-commandcode-provider`](https://github.com/brent-weatherall/opencode-commandcode-provider)
(MIT). The login flow follows [`pi-commandcode-provider`](https://github.com/patlux/pi-commandcode-provider)
(MIT). This is an unofficial integration; Command Code's terms and pricing apply.

## License

MIT
