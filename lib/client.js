/**
 * The browser half: the API-key and catalog editor inside the built-in
 * **Settings → Models** provider card.
 *
 * It fills `settings.models.provider-card` for this plugin's settings
 * namespace. That slot renders as a sibling of the row's editor, so the card
 * moves its own content under the editor header once the row is opened — the
 * card *is* that provider's editor content. Nothing here is a second design
 * system: the stylesheet below borrows the host's own input, button, and row
 * declarations, keeping only `--dsw-*` token references, so the card follows
 * the theme (including light/dark). Classes are prefixed `ccp-`.
 */

window.__ModuleLoader__.load({
  id: 'dsh-commandcode-provider',
  factory: (require) => {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const module = { exports: {} }
    const exports = module.exports

    /** Provider route id, for the fallback props path. */
    const NS = 'commandcode'
    /** Dictionary namespace owned by this card. */
    const LOCALE_NS = 'commandCodeProvider'
    const FALLBACK_REF = 'COMMANDCODE_API_KEY'
    const FALLBACK_NS = 'commandcode-provider'
    const FALLBACK_ROUTE = 'commandcode'

    const zh = {
      notConfigured: '未配置',
      keyLabel: 'Command Code API Key',
      keyPlaceholderConfigured: '已配置，粘贴新的 Key 可替换',
      save: '保存',
      saving: '保存中…',
      models: '模型',
      available: '共 {count} 个可用',
      loading: '加载中…',
      refresh: '刷新',
      refreshing: '刷新中…',
      savedNotice: 'Key 已保存为 {ref}。',
      errorDiscover: '模型目录加载失败',
      errorSave: '无法保存 API Key',
    }

    const en = {
      notConfigured: 'not configured',
      keyLabel: 'Command Code API key',
      keyPlaceholderConfigured: 'configured — paste a new key to replace it',
      save: 'Save',
      saving: 'Saving…',
      models: 'Models',
      available: '{count} available',
      loading: 'loading…',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      savedNotice: 'Key saved as {ref}.',
      errorDiscover: 'model discovery failed',
      errorSave: 'could not save the API key',
    }

    /** Declarations copied from the host's field, input, button and row modules. */
    const CSS = `
.ccp-card{display:flex;flex-direction:column;gap:14px;color:var(--dsw-alias-label-primary)}
/* The built-in editor for an out-of-tree namespace is a header plus an "edit
   cordis.patch.yml" hint; this card is that provider's real editor content, so
   the placeholder hint and the host Apply (disabled for an unknown namespace)
   are hidden while the card owns the role. */
li:has(> [data-commandcode-provider-card]) > div[class*="editor"] > p[class*="advancedHint"]{display:none}
li:has(> [data-commandcode-provider-card]) > div[class*="editor"] > div[class*="editorActions"] > button[class*="primaryButton"]{display:none}
.ccp-field{display:flex;flex-direction:column;gap:6px;min-width:0}
.ccp-label{font-size:12px;font-weight:500;line-height:18px;color:var(--dsw-alias-label-secondary)}
.ccp-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.ccp-input{box-sizing:border-box;flex:1 1 220px;min-width:0;height:32px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px}
.ccp-input::placeholder{color:var(--dsw-alias-label-dimmed)}
.ccp-input:focus-visible{outline:none;border-color:var(--dsw-alias-state-business-primary)}
.ccp-input:disabled{opacity:.6;cursor:default}
.ccp-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:28px;padding:0 10px;border-radius:var(--dsw-radius-sm);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.ccp-primary{border:none;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}
.ccp-secondary{border:.5px solid var(--dsw-alias-border-l3);background:transparent;color:var(--dsw-alias-label-primary)}
.ccp-button:hover:not(:disabled){opacity:.92}
.ccp-button:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.ccp-button:disabled{opacity:.4;cursor:default}
.ccp-refresh{margin-left:auto}
.ccp-feedback{display:flex;flex-direction:column;gap:4px}
.ccp-meta{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.ccp-error{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}
.ccp-notice{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-success-primary)}
.ccp-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:2px;max-height:320px;overflow-y:auto}
.ccp-model{display:flex;align-items:baseline;gap:8px;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.ccp-model-name{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ccp-model-id{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code);font-size:11px;color:var(--dsw-alias-label-tertiary)}
.ccp-model-capacity{flex:none;color:var(--dsw-alias-label-tertiary)}
`

    /** Fill `{name}` placeholders in one localized string. */
    function fill(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) =>
        values[key] === undefined ? match : String(values[key]),
      )
    }

    /** Format a model's context window as a compact caption, or nothing. */
    function capacityLabel(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined
      if (value >= 1_000_000) return `${Math.round(value / 100_000) / 10}M`
      return `${Math.round(value / 1000)}K`
    }

    /**
     * Provider card seated inside the built-in Models page. It owns the one
     * field the built-in editor cannot draw for an out-of-tree adapter — the
     * API key — plus a read-only view of the live catalog.
     */
    function CommandCodeProviderCard(props) {
      const entry = props.provider ?? {}
      const t = typeof props.tr === 'function' ? props.tr : (key) => en[key] ?? key
      const settingsNs =
        typeof entry.settingsNs === 'string' && entry.settingsNs.length > 0 ? entry.settingsNs : FALLBACK_NS
      const route =
        typeof entry.provider === 'string' && entry.provider.length > 0 ? entry.provider : FALLBACK_ROUTE
      const ref =
        Array.isArray(entry.nativeAuth?.env) && entry.nativeAuth.env.length > 0
          ? entry.nativeAuth.env[0]
          : FALLBACK_REF

      const [hasKey, setHasKey] = React.useState(props.keyConfigured === true)
      const [key, setKey] = React.useState('')
      const [busy, setBusy] = React.useState('')
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const [models, setModels] = React.useState(null)
      /** Slot anchor in the provider row; the card is portaled from here. */
      const anchorRef = React.useRef(null)
      /** Host editor body currently holding the portaled card. */
      const [mount, setMount] = React.useState(null)
      /** Orders overlapping catalog requests so an older reply cannot win. */
      const requestRef = React.useRef(0)

      const configured = hasKey
      const disabled = busy !== ''
      const keyValue = key.trim()

      React.useEffect(() => {
        setHasKey(props.keyConfigured === true)
      }, [props.keyConfigured])

      const loadModels = React.useCallback(async () => {
        const request = ++requestRef.current
        setBusy((current) => current || 'models')
        try {
          const response = await props.discoverModels(settingsNs, { provider: route })
          if (request !== requestRef.current) return
          if (!response.ok) throw new Error(response.error?.message ?? t('errorDiscover'))
          setModels(Array.isArray(response.value) ? response.value : [])
          setError('')
        } catch (cause) {
          if (request !== requestRef.current) return
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          if (request === requestRef.current) setBusy((current) => (current === 'models' ? '' : current))
        }
      }, [props.discoverModels, route, settingsNs, t])

      // The editor is the only surface that shows this card, so opening it is
      // what refreshes the catalog.
      React.useEffect(() => {
        if (!configured) {
          setModels(null)
          return
        }
        if (mount !== null) void loadModels()
      }, [loadModels, configured, mount])

      // The slot renders next to the editor, not inside it. Watch the row and
      // keep a host div under the editor header, mounted once it appears.
      React.useEffect(() => {
        if (typeof document === 'undefined') return undefined
        const anchor = anchorRef.current
        if (anchor === null) return undefined
        const row = anchor.closest('li')
        if (row === null) return undefined
        let host
        const sync = () => {
          const editor = Array.from(row.children).find(
            (child) =>
              child !== anchor &&
              child.tagName === 'DIV' &&
              typeof child.className === 'string' &&
              child.className.includes('editor'),
          )
          if (editor === undefined) {
            if (host !== undefined) {
              host.remove()
              host = undefined
            }
            setMount(null)
            return
          }
          if (host !== undefined && editor.contains(host)) return
          if (host !== undefined) host.remove()
          host = document.createElement('div')
          host.setAttribute('data-commandcode-provider-mount', 'true')
          const header = Array.from(editor.children).find(
            (child) => typeof child.className === 'string' && child.className.includes('editorHeader'),
          )
          editor.insertBefore(host, header === undefined ? editor.firstChild : header.nextSibling)
          setMount(host)
        }
        sync()
        const observer = new MutationObserver(sync)
        observer.observe(row, { childList: true, subtree: true })
        return () => {
          observer.disconnect()
          if (host !== undefined) host.remove()
        }
      }, [])

      async function save() {
        const value = key.trim()
        if (value.length === 0) return
        setBusy('key')
        setError('')
        setNotice('')
        try {
          const response = await props.setCredential(ref, value)
          if (!response.ok) throw new Error(response.error?.message ?? t('errorSave'))
          const alreadyConfigured = configured
          setKey('')
          setHasKey(true)
          setNotice(fill(t('savedNotice'), { ref }))
          // A first key loads through the configured effect above; a
          // replacement keeps the card configured, so reload it here.
          if (alreadyConfigured) void loadModels()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy('')
        }
      }

      const visible = Array.isArray(models) ? models : []
      const meta = !configured
        ? t('notConfigured')
        : models === null
          ? error.length > 0
            ? '—'
            : t('loading')
          : fill(t('available'), { count: models.length })

      const content = h(
        'div',
        { className: 'ccp-card', 'data-commandcode-provider-card': 'true' },
        h('style', { key: 'ccp-css' }, CSS),

        error.length > 0 || notice.length > 0
          ? h(
              'div',
              { className: 'ccp-feedback' },
              error.length > 0 ? h('p', { className: 'ccp-error', role: 'alert' }, error) : null,
              notice.length > 0
                ? h('p', { className: 'ccp-notice', role: 'status', 'aria-live': 'polite' }, notice)
                : null,
            )
          : null,

        h(
          'div',
          { className: 'ccp-field' },
          h('span', { className: 'ccp-label' }, t('keyLabel')),
          h(
            'div',
            { className: 'ccp-row' },
            h('input', {
              className: 'ccp-input',
              type: 'password',
              value: key,
              placeholder: configured ? t('keyPlaceholderConfigured') : 'user_…',
              'aria-label': t('keyLabel'),
              autoComplete: 'new-password',
              spellCheck: false,
              disabled,
              onChange: (event) => setKey(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter' && keyValue.length > 0 && !disabled) void save()
              },
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'ccp-button ccp-primary',
                disabled: disabled || keyValue.length === 0,
                onClick: save,
              },
              busy === 'key' ? t('saving') : t('save'),
            ),
          ),
        ),

        h(
          'div',
          { className: 'ccp-field' },
          h(
            'div',
            { className: 'ccp-row' },
            h('span', { className: 'ccp-label' }, t('models')),
            h('span', { className: 'ccp-meta' }, meta),
            h(
              'button',
              {
                type: 'button',
                className: 'ccp-button ccp-secondary ccp-refresh',
                disabled: disabled || !configured,
                onClick: () => void loadModels(),
              },
              busy === 'models' ? t('refreshing') : t('refresh'),
            ),
          ),
          visible.length === 0
            ? null
            : h(
                'ul',
                { className: 'ccp-list' },
                visible.map((model) => {
                  const name = model.name ?? model.id
                  const capacity = capacityLabel(model.contextWindow)
                  return h(
                    'li',
                    { key: model.id, className: 'ccp-model' },
                    h('span', { className: 'ccp-model-name' }, name),
                    name === model.id ? null : h('span', { className: 'ccp-model-id' }, model.id),
                    capacity === undefined
                      ? null
                      : h('span', { className: 'ccp-model-capacity' }, capacity),
                  )
                }),
              ),
        ),
      )

      // Without a DOM (server rendering, tests) the card renders in place; in
      // the page it lives under the provider editor that Edit opens.
      if (typeof document === 'undefined') return content
      return h(
        React.Fragment,
        null,
        h('span', { ref: anchorRef, hidden: true, 'data-commandcode-provider-card': 'true' }),
        mount === null ? null : ReactDOM.createPortal(content, mount),
      )
    }

    const inject = ['slots', 'locale', 'remote', 'remote.credentials', 'remote.llm']

    function apply(ctx) {
      const t = ctx.locale.bind(LOCALE_NS)
      ctx.effect(() => ctx.locale.register(LOCALE_NS, { zh, en }), 'dsh-commandcode-provider: dictionaries')

      const actions = {
        setCredential: (ref, value) => ctx.remote.credentials.set(ref, value),
        discoverModels: (settingsNs, request) => ctx.remote.llm.discoverModels(settingsNs, request),
        tr: t,
      }
      ctx.slots.inject('settings.models.provider-card', () =>
        ctx.slots.register(
          {
            name: 'settings.models.provider-card',
            key: 'commandcode-provider',
            inject: () => actions,
          },
          CommandCodeProviderCard,
        ),
      )
    }

    exports.NS = NS
    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
