# dsh-workbuddy-quota

DSH（DeepSeek Harness）插件：在设置中管理 WorkBuddy 账号，查看剩余积分，并在 **Host 内部**自动完成每日签到和批量签到。

## 功能

### 设置页：`dsh-workbuddy`

在 DSH 设置中新增一项 **`dsh-workbuddy`** 配置页，支持：

- **添加 WorkBuddy**
  - 点击「添加 WorkBuddy」后弹出 WorkBuddy 授权窗口
  - 插件通过 WorkBuddy 设备授权流生成授权链接并自动打开浏览器
  - 授权完成后自动轮询 token，把账号凭证保存到插件数据目录并加入列表
  - 重复授权同一账号（相同 `uid`）会更新凭证，不会产生重复条目
- **WorkBuddy 账号列表**
  - 显示账号名称、UID、接入时间、今日签到状态、连续签到天数、最近签到时间
  - 显示该账号当前剩余积分（总额、已用、套餐），并在签到或刷新后同步更新
  - 每个账号支持「签到」「改名」和「删除」；改名后设置列表和左下角胶囊名称同步更新
  - 删除会同时移除账号配置和本地凭证文件
- **查看签到日志**
  - 在「添加 WorkBuddy」按钮旁边
  - 显示签到、添加账号、删除账号的历史记录（成功 / 已签到 / 跳过 / 失败）
- **批量签到**
  - 点击「批量签到」后按账号列表顺序依次签到
  - **每个 WorkBuddy 签到任务间隔 1 分钟**（`checkinIntervalMs` 默认 `60000`，可在配置中调整）
  - 签到过程中在页面显示进度
- **Host 内部自动签到**
  - 不需要在 DSH 中创建自动化任务（Schedule 任务）
  - Host 定时检查是否到达每日签到时间，按账号顺序自动签到，账号之间同样间隔 1 分钟
  - 默认每日 `09:05`（`checkinTime`），第 2 个账号顺延到 `09:06`，第 3 个账号顺延到 `09:07`
  - Host 未运行错过时间时，下次启动会补签当天未处理的账号
  - 当天已签到 / 重复触发时按幂等成功处理

### 侧边栏胶囊与显示开关

- 侧边栏左下角按已接入账号动态显示每个 WorkBuddy 的积分胶囊，并保留一个 DeepSeek 余额胶囊
- 展开侧边栏时显示标志与剩余积分；收起时显示圆形图标
- 点击胶囊查看积分明细并手动刷新
- Host 端缓存 30 秒，浏览器每 60 秒轮询
- 设置页提供左下角显示开关：
  - **总开关**：关闭后隐藏全部左下角额度徽标
  - **分别开关**：每个 WorkBuddy 账号可单独控制是否显示左下角徽标，DeepSeek 余额也有独立开关
  - 开关状态立即生效并持久化到 `settings.json`
- **模型选择器显示**：设置页可逐个勾选要在 DSH 模型选择器中显示的 WorkBuddy 模型，支持全选和清空，立即刷新模型列表并持久化到 `settings.json`；对所有 WorkBuddy 账号生效

## WorkBuddy 模型接入

插件 Host 直接通过 `ctx.llm.registerAdapter()` 注册 WorkBuddy 模型路由，使用插件里已接入的 WorkBuddy 账号凭证调用 WorkBuddy 上游 `/v2/chat/completions`，**不再需要运行 wb2api 网关，也不需要另外配置模型 API Key**。

- 账号列表中的第 1 个账号注册为 provider `workbuddy`，第 2 个账号注册为 `workbuddy2`，更多账号注册为 `workbuddy-<account id>`
- provider 显示名称跟随账号名称，账号改名后模型选择器里的名称也会同步更新；删除账号后对应模型路由自动移除
- 支持 WorkBuddy 对话模型全集（`deepseek-v4-flash`、`deepseek-v4-pro`、`glm-5.3-flash`、`hunyuan-chat`、`kimi-k2.5` 等 32 个对话模型）
- 模型选择器默认显示全部 32 个模型；可在 **设置 → dsh-workbuddy → 模型选择器显示** 中勾选需要的模型，或通过插件配置 `visibleModels` 指定默认白名单
- `visibleModels` 只影响 `listModels()` 公布的模型目录（即 GUI 选择器）；隐藏模型不会删除模型能力，`resolveModel()` 仍接受全部内置模型，已有会话或程序化调用不受影响。GUI 的提交要求模型在当前目录中，因此把会话正在使用的模型隐藏后需要切换到已勾选的模型
- 支持 SSE 流式输出、`reasoning_content` 思考内容、OpenAI 风格 tools / tool_calls、`reasoning_effort`（off/low/medium/high/max，默认 max）、usage 统计
- 直接复用账号凭证的自动刷新（401 自动续期一次，与额度/签到共用同一把凭证锁）
- WorkBuddy 上游会拦截带 `User-Agent` 的请求（返回 `request illegal`），因此模型请求按 WorkBuddy 客户端行为不发送 `User-Agent`
- 插件 patch 同时默认应用 WorkBuddy 内容审核所需的系统提示词规避配置（关闭默认身份句、`file-reference-local`、`harness-dev-context`），用户 profile patch 仍可覆盖

## 数据与凭证

默认数据目录为 `${DSH_HOME}/workbuddy`（未设置 `DSH_HOME` 时使用 `~/.dsh/workbuddy`），也可以通过配置项 `dataDir` 指定：

```text
<dataDir>/
  accounts.json          # 账号列表（不包含 token）
  accounts/<id>.json     # 每个账号的设备授权凭证，权限 0600
  state.json             # 每个账号的签到状态
  settings.json          # 左下角额度显示开关和模型显示白名单
  checkin.log            # JSON Lines 签到/账号操作日志
```

首次升级时会自动迁移旧配置中的 `credentialsPath` 和 `secondaryCredentialsPath`：

- 分别导入为 `primary`、`secondary` 账号
- 凭证复制到数据目录，旧文件不被修改
- 迁移只执行一次；之后在设置页删除账号不会再被旧文件重新导入

浏览器端永远拿不到 `accessToken` / `refreshToken`。令牌续期使用每个凭证文件独立的进程间锁，并原子回写文件。

## 配置

`cordis.patch.yml` 的 `config` 字段：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `dataDir` | `${DSH_HOME}/workbuddy` | 插件数据目录 |
| `baseURL` | `https://www.workbuddy.cn` | WorkBuddy 计费 API 地址 |
| `refreshURL` | `https://copilot.tencent.com/v2/plugin/auth/token/refresh` | 令牌续期地址 |
| `authBaseURL` | `https://copilot.tencent.com` | 设备授权接口地址 |
| `refreshIntervalMs` | `30000` | 积分结果服务端缓存窗口（毫秒） |
| `requestTimeoutMs` | `10000` | 单次上游请求超时（毫秒） |
| `checkinEnabled` | `true` | 是否启用 Host 内部每日自动签到 |
| `checkinTime` | `"09:05"` | 每日自动签到开始时间（本地时间） |
| `checkinIntervalMs` | `60000` | 批量/每日签到中账号之间的间隔（毫秒） |
| `checkinTimeZone` | `Asia/Shanghai` | 每日签到使用的 IANA 时区 |
| `deepseekBaseURL` | `https://api.deepseek.com` | DeepSeek 余额接口地址 |
| `deepseekApiKeyRef` | `DEEPSEEK_API_KEY` | DeepSeek API Key 的凭证引用名 |
| `visibleModels` | 全部 32 个内置模型 | 可选模型 ID 数组，设置页展示哪些 WorkBuddy 模型；空数组表示全部隐藏，未配置或设置页未自定义时使用此默认白名单（设置页保存的选择优先） |
| `credentialsPath` | — | 旧版兼容：迁移用第一份旧凭证路径 |
| `secondaryCredentialsPath` | — | 旧版兼容：迁移用第二份旧凭证路径 |

## 安装

在 DSH 中通过 **Plugins → Add plugin** 填写本地目录，或使用 `plugin_manager` 安装该目录。桌面端使用独立的 `desktop` profile，需要在那里安装并重启/重载后生效。安装后：

1. 打开 **设置 → dsh-workbuddy**
2. 点击 **添加 WorkBuddy**，在浏览器完成设备授权
3. 账号自动出现在列表中，可点击 **批量签到** 或 **查看签到日志**
4. 如需每日自动签到，保持 DSH Host 运行即可

## 开发与测试

```bash
node test/test-quota.mjs        # Host 路由、迁移、积分、续期、签到、批量间隔、日志、授权、删除、调度
node test/test-model.mjs        # 直连模型适配器：请求转换、流式、思考、工具调用、401 续期、动态路由
node test/test-client.mjs       # 客户端模块注册、字典、设置页与侧边栏槽位
```

## 限制与说明

- 插件定时器依赖 DSH Host 运行。桌面端关闭期间不会执行，但下次启动会补签当天未处理的账号。
- 每日签到在第一个账号到达 `checkinTime` 后，把当天尚未处理的账号作为一个批次依次执行，账号之间保持 `checkinIntervalMs` 间隔。
- WorkBuddy 标志取自 WorkBuddy 官网品牌资源，用于标识 WorkBuddy 服务；其余代码为 MIT 许可。
- 额度与签到部分只读取凭证、查询积分和调用 WorkBuddy 签到接口；模型接入由本插件注册的 LLM Adapter 提供，详见上文。
