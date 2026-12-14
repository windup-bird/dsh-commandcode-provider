# dsh-commandcode-provider

给 dsh 用的社区 [Command Code](https://commandcode.ai) provider。它只加一条 `commandcode` 模型路由，不加工具、不写死模型列表。

## 功能

- 在 dsh 自己的 **设置 → 模型** 页面填 API Key（`user_…`），走 dsh 的 credentials 服务；
- 可选浏览器登录：从 Command Code Studio 把 Key 交回来；
- 实时模型目录，能读到套餐时按套餐过滤（Go 账号只看得到订阅内的模型）；
- 所有套餐（含 Go）都走 Command Code 的 `/alpha/generate` 网关 —— 官方 Provider API 对 Go 返回 `403 upgrade_required`。

## 安装

需要 dsh `>=0.3.0-rc.1 <0.4.0`（写在 `engines.dsh` 里）。0.2.x 会被拒绝：这一版用的是 0.3 的 credentials 和 request-image API。

```sh
dsh plugin --profile web add <指向本目录的路径>
```

也可以在 Web 的插件页面装，效果一样（会写进 `dsh.profile.bundles`）。装之前先停掉别的 Command Code provider：两个都想占 `commandcode` 路由，后来者会报 `DUPLICATE_ADAPTER`。

## 使用

1. 打开 **设置 → 模型**；
2. 点 **Command Code** 那一行的**编辑**；
3. 粘贴 `user_…` 开头的 Key，点**保存**；点**刷新**重载目录；
4. 在输入框的模型选择器里选一个 Command Code 模型。

Key 以 `COMMANDCODE_API_KEY` 这个名字存进 dsh 的 credentials 服务，存完不再回显。

### 可选：浏览器登录

在同一个浏览器里打开 `http://127.0.0.1:3080/commandcode/login`。Command Code Studio 认证完会把 Key POST 回 `/commandcode/login/callback`，插件校验后存到同一个引用下。回调带一次性 state，且只接受 Command Code 自己的来源；任何响应都不含 Key。

## 配置

下面这些字段都可以写进 profile 的 `cordis.patch.yml`，也能在设置页面改（都是 `volatile`，改完立即生效，不用重启）：

| 字段 | 默认值 | 含义 |
|---|---|---|
| `apiKeyEnv` | `COMMANDCODE_API_KEY` | 读哪个凭据引用 |
| `baseURL` | `https://api.commandcode.ai` | API 根地址；`/alpha/generate` 拼在后面 |
| `plan` | `auto` | `auto`，或 `go`、`goat`、`pro`、`max`、`ultra`、`provider` |
| `maxTokens` | `64000` | 默认输出上限 |
| `defaultContextWindow` | `1000000` | 列表没给上下文大小时用这个 |
| `maxRequestImageBytes` | `2097152` | 内联图片预算 |
| `http1` | `false` | 网关请求强制 HTTP/1.1 |
| `modelsUrl` | 公开模型列表 | 覆盖列表地址 |
| `retryPolicy` | dsh 默认 | 透传给重试层 |

## 实现

| 文件 | 职责 |
|---|---|
| `lib/index.js` | 注册路由、模型目录、模型发现、web 路由；`sync()` 是唯一一次目录扫描 |
| `lib/adapter.js`、`lib/protocol.js` | 拼 `/alpha/generate` 请求、解析流 |
| `lib/models.js` | 合并公开列表与官方 CLI 目录（读 unpkg 上的 `reference/models.md`），并推断套餐 |
| `lib/oauth.js`、`lib/web.js` | 浏览器登录的 URL、Key 校验，以及三个 web 路由 |
| `lib/client.js` | 在 **设置 → 模型** 的 provider 编辑器里放 Key 输入框和只读模型列表 |

套餐读不到时列全量目录，不猜过滤条件；扫描失败保留上一份目录，不清空。

## 限制

- 目录里的套餐标记和推理档位来自官方 CLI 打包的 `models.md`，需要联网读 unpkg；读不到时模型仍然可用，只是没有档位信息、也不按套餐过滤。
- 只有 Go 及以上的订阅会被过滤；Provider API 账号本身没有套餐概念，列全量。
- 浏览器登录一次只允许一个进行中的尝试（state 只有一个），超时 120 秒。
- 插件把卡片搬到宿主编辑器里（`settings.models.provider-card` 这个插槽渲染在行里，不在编辑器里），因此依赖宿主编辑器的 `editor` / `advancedHint` / `editorActions` 类名。宿主改版会让卡片退回原位，Key 输入和保存仍然可用。

## 自检

```sh
node --check lib/index.js      # 语法
node --test tests/*.test.mjs   # adapter / client / models / plugin / web
```

## 许可

MIT，见 `LICENSE`。`NOTICE` 里列出了借用的部分：`/alpha/generate` 请求体与流解析来自 [`@jiesou/dsh-commandcode-go-provider`](https://github.com/jiesou/dsh-commandcode-go-provider)，浏览器登录与 Key 校验来自 [`pi-commandcode-provider`](https://github.com/patlux/pi-commandcode-provider)，另外参考了 [`brent-weatherall/opencode-commandcode-provider`](https://github.com/brent-weatherall/opencode-commandcode-provider)（均为 MIT）。这是非官方集成，Command Code 的条款和计费照常适用。
