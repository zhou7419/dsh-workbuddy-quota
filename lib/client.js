/* dsh-workbuddy-quota — client half.
 *
 * Browser bundle consumed through the DSH client module system:
 *   - the package declares `dsh.client.platform: web` and `exports["./client"]`;
 *   - this file registers a lazy factory (no side effects until materialized);
 *   - `apply(ctx)` registers localized copy and a capsule entry into the
 *     `sidebar.footer.action` list slot (declared by ui-sidebar) showing
 *     remaining WorkBuddy credits, fetched from the host over `/api/workbuddy-quota`.
 *
 * Hand-written with zero external client dependencies beyond React (provided by
 * the browser module table): inline styles only, so the bundle needs no build step.
 */
window.__ModuleLoader__.load({
	id: "dsh-workbuddy-quota",
	factory: function (require) {
		var module = { exports: {} };
		var exports = module.exports;

		var React = require("react");
		var ReactDOM = require("react-dom");
		var h = React.createElement;
		var createPortal = ReactDOM.createPortal;
		var useState = React.useState;
		var useEffect = React.useEffect;
		var useCallback = React.useCallback;
		var useRef = React.useRef;
		var useLayoutEffect = React.useLayoutEffect;
		var useId = React.useId;

		/** Services this client plugin consumes (provided by the shell roster). */
		var inject = ["slots", "locale"];

		/** Locale namespace for plugin copy. */
		var NS = "workbuddy-quota";

		/** Exact Fetch route registered by the host half inside Connection. */
		var RPC_PATH = "/api/workbuddy-quota";
		var POLL_MS = 60_000;
		var REFRESH_COOLDOWN_MS = 3000;
		var REFRESH_CHECK_MS = 2000;
		var POPOVER_WIDTH = 300;

		/** Official WorkBuddy bird mark path (from workbuddy.cn brand logo). */
		var WORKBUDDY_BIRD_PATH = "M28.5931 3.12762C28.9853 2.77585 29.0091 2.76226 29.2968 2.74499C29.7628 2.71096 30.1894 2.93488 30.916 3.59634C32.6132 5.13875 34.9769 8.30904 36.4462 11.0168L37.0138 12.0682L37.8156 12.4668C38.5896 12.8579 39.8593 13.6593 40.3898 14.0895C40.6297 14.2878 40.6638 14.2925 40.9133 14.1954C42.0388 13.7572 43.6506 14.3382 45.0727 15.7024C46.3529 16.9294 47.5794 19.026 48.0491 20.7757C48.1177 21.0574 48.2087 21.6628 48.2419 22.1134C48.349 23.6964 47.8414 24.9608 46.8637 25.5331C46.664 25.6484 46.6505 25.6795 46.6561 26.1774C46.7011 28.5481 46.0621 30.9144 44.7785 33.2221C43.3293 35.8133 40.7489 38.4945 37.2566 41.0199C35.3813 42.3846 30.9445 44.9701 28.9382 45.8778C24.1324 48.0414 20.2794 48.8709 16.9329 48.4609C14.9368 48.219 12.6769 47.44 11.34 46.5355C10.9885 46.2925 10.9325 46.2774 10.6637 46.3543C9.2327 46.7651 7.35867 45.9207 5.76659 44.1535C5.13165 43.4471 4.1065 41.7127 3.77404 40.7843C3.0054 38.6118 3.15852 36.6506 4.18236 35.4799C4.44671 35.1785 4.45511 35.1658 4.39735 34.6589C4.30195 33.8289 4.25837 32.6008 4.30192 31.808L4.33666 31.0674L3.22502 29.101C1.5033 26.0375 0.409325 23.4645 -0.012563 21.4992C-0.235219 20.4218 -0.221193 19.9436 0.0522186 19.5899C0.21871 19.3763 0.764928 19.1545 1.42322 19.0329C3.08041 18.742 6.69466 19.0056 10.7155 19.7155L11.1329 19.788L12.0511 18.976C13.5747 17.6264 14.587 16.8696 16.4531 15.706C18.3981 14.4891 20.5929 13.4877 23.0648 12.695L23.8577 12.4414L24.2939 11.2964C25.8547 7.17615 27.4533 4.13844 28.5931 3.12762ZM15.5182 24.243C13.7542 25.2615 12.8718 25.7706 12.2236 26.3413C9.59893 28.6526 8.61811 32.3134 9.73545 35.6274C10.0114 36.4457 10.5201 37.3283 11.5386 39.0923C12.5571 40.8564 13.0671 41.7383 13.6378 42.3864C15.9491 45.0112 19.6103 45.9929 22.9243 44.8755C23.7426 44.5995 24.6249 44.0899 26.3888 43.0714L36.5375 37.2121C38.3016 36.1936 39.184 35.6845 39.8321 35.1137C42.4568 32.8024 43.4373 29.1409 42.3198 25.8269C42.0438 25.0086 41.5342 24.1264 40.5158 22.3624C39.4973 20.5983 38.9882 19.7159 38.4175 19.0678C36.1062 16.4432 32.4454 15.4622 29.1314 16.5796C28.3131 16.8556 27.431 17.3651 25.6669 18.3836L15.5182 24.243Z";

		var zh = {
			"pill.tooltip": "{account} 剩余积分：{value}（点击查看明细）",
			"pill.tooltipLoading": "{account} 积分：加载中…（点击查看明细）",
			"pill.tooltipError": "{account} 积分：暂不可用（点击查看明细）",
			"pill.value.loading": "…",
			"pill.value.error": "--",
			"popover.title": "{account} 积分",
			"section.title": "{account} 剩余积分",
			"label.primary": "5996",
			"label.secondary": "1572",
			"label.deepseek": "DeepSeek",
			"deepseek.pill.tooltip": "DeepSeek 余额：{value}（点击查看明细）",
			"deepseek.pill.tooltipLoading": "DeepSeek 余额：加载中…（点击查看明细）",
			"deepseek.pill.tooltipError": "DeepSeek 余额：暂不可用（点击查看明细）",
			"deepseek.popover.title": "DeepSeek 余额",
			"deepseek.section.title": "DeepSeek API 余额",
			"deepseek.row.available": "可用状态",
			"deepseek.available.true": "可用",
			"deepseek.available.false": "不可用",
			"deepseek.row.currency": "币种",
			"deepseek.row.toppedUp": "充值余额",
			"deepseek.row.granted": "赠金余额",
			"deepseek.error.keyMissing": "未配置 DeepSeek API Key",
			"deepseek.error.keyReadFailed": "无法读取 DeepSeek API Key",
			"deepseek.error.authFailed": "DeepSeek 鉴权失败",
			"deepseek.error.upstreamFailed": "DeepSeek 余额接口请求失败",
			"deepseek.error.invalidResponse": "DeepSeek 余额接口返回了无效响应",
			"deepseek.error.timeout": "请求 DeepSeek 超时",
			"deepseek.error.network": "无法连接 DeepSeek",
			"deepseek.error.unknown": "获取 DeepSeek 余额失败",
			"refresh.label": "刷新",
			"refresh.tooltip": "刷新积分",
			"refresh.refreshing": "刷新中…",
			"refresh.done": "刷新成功",
			"row.total": "总额",
			"row.used": "已用",
			"row.plan": "套餐",
			"row.account": "账户",
			"account.paid": "付费",
			"account.free": "免费",
			"groups.title": "积分构成",
			"groups.value": "{remain} / {total}",
			"state.loading": "加载中…",
			"state.unconfigured": "未配置",
			"error.transport": "无法从服务获取积分：{message}",
			"error.withDetail": "{message}：{detail}",
			"error.credentialsMissing": "找不到 WorkBuddy 凭证文件",
			"error.credentialsReadFailed": "无法读取 WorkBuddy 凭证文件",
			"error.credentialsInvalid": "WorkBuddy 凭证文件无效",
			"error.credentialsMissingToken": "WorkBuddy 凭证缺少访问令牌",
			"error.tokenRefreshFailed": "WorkBuddy 登录已过期，自动续期失败",
			"error.authFailed": "WorkBuddy 鉴权失败",
			"error.upstreamFailed": "WorkBuddy 积分接口请求失败",
			"error.invalidResponse": "WorkBuddy 积分接口返回了无效响应",
			"error.timeout": "请求 WorkBuddy 超时",
			"error.network": "无法连接 WorkBuddy",
			"error.unknown": "获取 WorkBuddy 积分失败",
			"meta.updated": "更新于 {time}",
			"meta.auto": "每 60s 自动刷新",
			"error.accountMissing": "尚未接入该 WorkBuddy 账号",
			"settings.title": "dsh-workbuddy 配置",
			"settings.description": "接入 WorkBuddy 账号，Host 内部按间隔自动每日签到，可查看签到日志与积分。",
			"settings.add": "添加 WorkBuddy",
			"settings.viewLogs": "查看签到日志",
			"settings.batchCheckin": "批量签到",
			"settings.batchChecking": "批量签到中…",
			"settings.refresh": "刷新",
			"settings.empty": "尚未接入 WorkBuddy 账号，点击「添加 WorkBuddy」开始。",
			"settings.loading": "加载中…",
			"settings.todayChecked": "今日已签到",
			"settings.todayPending": "今日未签到",
			"settings.notChecked": "尚未签到",
			"settings.streak": "连续 {days} 天",
			"settings.credit": "积分",
			"settings.lastCheckin": "最近签到",
			"settings.selected": "签到中…",
			"settings.checkinNow": "签到",
			"settings.delete": "删除",
			"settings.rename": "改名",
			"settings.renameSave": "保存",
			"settings.renameCancel": "取消",
			"settings.renamePlaceholder": "输入账号名称",
			"settings.renamedNotice": "已改名",
			"settings.renameEmpty": "账号名称不能为空",
			"settings.confirmDelete": "确认删除",
			"settings.cancel": "取消",
			"settings.deleteConfirmText": "删除该账号及其本地凭证？",
			"settings.batchProgress": "批量签到：{current}/{total}（每个账号间隔 {seconds} 秒）",
			"settings.batchFinished": "批量签到完成",
			"settings.batchBusy": "已有签到任务正在运行",
			"settings.actionFailed": "操作失败：{message}",
			"settings.accountAddedNotice": "已接入 WorkBuddy 账号",
			"settings.accountDuplicateNotice": "该账号已存在，已更新授权",
			"settings.accountDeletedNotice": "已删除账号",
			"settings.configLabel": "自动签到时间：{time}（{zone}），每个账号间隔 {seconds} 秒",
			"settings.uid": "UID",
			"settings.addedAt": "接入时间",
			"settings.checkinResult": "签到结果",
			"settings.quotaLoading": "额度加载中…",
			"settings.quotaLabel": "额度",
			"settings.quotaRemaining": "剩余 {value}",
			"settings.quotaDetail": "总额 {total} · 已用 {used}",
			"settings.quotaError": "额度暂不可用",
			"settings.displaySection": "左下角额度显示",
			"settings.displayMaster": "在左下角显示额度",
			"settings.displayMasterHint": "关闭后隐藏全部左下角额度徽标",
			"settings.displayAccount": "左下角显示",
			"settings.displayDeepseek": "显示 DeepSeek 余额",
			"settings.displaySaving": "保存中…",
			"settings.displaySaved": "已保存",
			"settings.displayError": "显示设置保存失败：{message}",
			"settings.modelsSection": "模型选择器显示",
			"settings.modelsHint": "勾选要显示在 DSH 模型选择器中的 WorkBuddy 模型，对所有 WorkBuddy 账号生效。取消当前会话正在使用的模型后，需要切换到其他可见模型。",
			"settings.modelsCount": "已显示 {visible} / {total}",
			"settings.modelsSelectAll": "全选",
			"settings.modelsClearAll": "清空",
			"settings.modelsSaved": "模型显示设置已保存",
			"settings.modelsError": "模型显示设置保存失败：{message}",
			"auth.title": "接入 WorkBuddy",
			"auth.starting": "正在创建授权链接…",
			"auth.instructions": "点击下方按钮打开 WorkBuddy 授权页面，并使用要接入的 WorkBuddy 账号完成授权。授权成功后会自动添加到列表。",
			"auth.open": "打开授权页面",
			"auth.copy": "复制链接",
			"auth.copied": "已复制",
			"auth.waiting": "等待授权中…每 2 秒自动检测",
			"auth.linkLabel": "授权链接",
			"auth.retry": "重试",
			"auth.cancel": "取消",
			"auth.close": "关闭",
			"auth.failed": "授权失败：{message}",
			"auth.expired": "授权已超时，请重新添加",
			"logs.title": "WorkBuddy 签到日志",
			"logs.empty": "暂无签到记录",
			"logs.refresh": "刷新",
			"logs.close": "关闭",
			"logs.loading": "加载日志…",
			"logs.status.ok": "成功",
			"logs.status.already": "已签到",
			"logs.status.skipped": "已跳过",
			"logs.status.error": "失败",
			"logs.trigger.daily": "自动",
			"logs.trigger.manual": "手动",
			"logs.action.auth": "添加账号",
			"logs.action.account": "账号操作",
			"logs.action.rename": "改名",
			"logs.action.checkin": "签到",
			"logs.credit": "+{credit} 积分"
		};

		var en = {
			"pill.tooltip": "{account} credits remaining: {value} (click for details)",
			"pill.tooltipLoading": "{account} credits: loading… (click for details)",
			"pill.tooltipError": "{account} credits: unavailable (click for details)",
			"pill.value.loading": "…",
			"pill.value.error": "--",
			"popover.title": "{account} credits",
			"section.title": "Remaining {account} credits",
			"label.primary": "5996",
			"label.secondary": "1572",
			"label.deepseek": "DeepSeek",
			"deepseek.pill.tooltip": "DeepSeek balance: {value} (click for details)",
			"deepseek.pill.tooltipLoading": "DeepSeek balance: loading… (click for details)",
			"deepseek.pill.tooltipError": "DeepSeek balance: unavailable (click for details)",
			"deepseek.popover.title": "DeepSeek balance",
			"deepseek.section.title": "DeepSeek API balance",
			"deepseek.row.available": "Status",
			"deepseek.available.true": "Available",
			"deepseek.available.false": "Unavailable",
			"deepseek.row.currency": "Currency",
			"deepseek.row.toppedUp": "Topped-up balance",
			"deepseek.row.granted": "Granted balance",
			"deepseek.error.keyMissing": "DeepSeek API key is not configured",
			"deepseek.error.keyReadFailed": "Could not read the DeepSeek API key",
			"deepseek.error.authFailed": "DeepSeek authentication failed",
			"deepseek.error.upstreamFailed": "The DeepSeek balance request failed",
			"deepseek.error.invalidResponse": "DeepSeek returned an invalid balance response",
			"deepseek.error.timeout": "The DeepSeek request timed out",
			"deepseek.error.network": "Could not reach DeepSeek",
			"deepseek.error.unknown": "Could not get the DeepSeek balance",
			"refresh.label": "Refresh",
			"refresh.tooltip": "Refresh credits",
			"refresh.refreshing": "Refreshing…",
			"refresh.done": "Refreshed",
			"row.total": "Total",
			"row.used": "Used",
			"row.plan": "Plan",
			"row.account": "Account",
			"account.paid": "Paid",
			"account.free": "Free",
			"groups.title": "Credit breakdown",
			"groups.value": "{remain} / {total}",
			"state.loading": "Loading…",
			"state.unconfigured": "Not configured",
			"error.transport": "Could not get credits from the host: {message}",
			"error.withDetail": "{message}: {detail}",
			"error.credentialsMissing": "WorkBuddy credentials file not found",
			"error.credentialsReadFailed": "Could not read the WorkBuddy credentials file",
			"error.credentialsInvalid": "The WorkBuddy credentials file is invalid",
			"error.credentialsMissingToken": "WorkBuddy credentials are missing an access token",
			"error.tokenRefreshFailed": "WorkBuddy sign-in expired and automatic token refresh failed",
			"error.authFailed": "WorkBuddy authentication failed",
			"error.upstreamFailed": "The WorkBuddy billing request failed",
			"error.invalidResponse": "WorkBuddy returned an invalid billing response",
			"error.timeout": "The WorkBuddy request timed out",
			"error.network": "Could not reach WorkBuddy",
			"error.unknown": "Could not get WorkBuddy credits",
			"meta.updated": "Updated {time}",
			"meta.auto": "Auto-refresh every 60s",
			"error.accountMissing": "This WorkBuddy account is not connected",
			"settings.title": "dsh-workbuddy settings",
			"settings.description": "Connect WorkBuddy accounts, run staggered daily check-ins inside the Host, and review check-in logs and credits.",
			"settings.add": "Add WorkBuddy",
			"settings.viewLogs": "View check-in log",
			"settings.batchCheckin": "Check in all",
			"settings.batchChecking": "Checking in…",
			"settings.refresh": "Refresh",
			"settings.empty": "No WorkBuddy accounts yet. Click Add WorkBuddy to connect one.",
			"settings.loading": "Loading…",
			"settings.todayChecked": "Checked in today",
			"settings.todayPending": "Not checked in today",
			"settings.notChecked": "No check-in yet",
			"settings.streak": "{days}-day streak",
			"settings.credit": "credits",
			"settings.lastCheckin": "Last check-in",
			"settings.selected": "Checking in…",
			"settings.checkinNow": "Check in",
			"settings.delete": "Delete",
			"settings.rename": "Rename",
			"settings.renameSave": "Save",
			"settings.renameCancel": "Cancel",
			"settings.renamePlaceholder": "Account name",
			"settings.renamedNotice": "Renamed",
			"settings.renameEmpty": "Account name cannot be empty",
			"settings.confirmDelete": "Confirm delete",
			"settings.cancel": "Cancel",
			"settings.deleteConfirmText": "Delete this account and its local credentials?",
			"settings.batchProgress": "Batch check-in: {current}/{total} ({seconds}s between accounts)",
			"settings.batchFinished": "Batch check-in finished",
			"settings.batchBusy": "A check-in task is already running",
			"settings.actionFailed": "Action failed: {message}",
			"settings.accountAddedNotice": "WorkBuddy account added",
			"settings.accountDuplicateNotice": "Account already existed; authorization updated",
			"settings.accountDeletedNotice": "Account deleted",
			"settings.configLabel": "Automatic check-in: {time} ({zone}), {seconds}s between accounts",
			"settings.uid": "UID",
			"settings.addedAt": "Added",
			"settings.checkinResult": "Check-in result",
			"settings.quotaLoading": "Loading credits…",
			"settings.quotaLabel": "Credits",
			"settings.quotaRemaining": "{value} remaining",
			"settings.quotaDetail": "Total {total} · Used {used}",
			"settings.quotaError": "Credits unavailable",
			"settings.displaySection": "Bottom-left credit display",
			"settings.displayMaster": "Show credits in the bottom-left corner",
			"settings.displayMasterHint": "Turn off to hide every bottom-left credit capsule",
			"settings.displayAccount": "Show in bottom-left",
			"settings.displayDeepseek": "Show DeepSeek balance",
			"settings.displaySaving": "Saving…",
			"settings.displaySaved": "Saved",
			"settings.displayError": "Could not save display settings: {message}",
			"settings.modelsSection": "Models in the selector",
			"settings.modelsHint": "Choose which WorkBuddy models appear in the DSH model selector for all WorkBuddy accounts. If you hide the model a session is using, switch that session to a visible model.",
			"settings.modelsCount": "{visible} of {total} shown",
			"settings.modelsSelectAll": "Select all",
			"settings.modelsClearAll": "Clear",
			"settings.modelsSaved": "Model visibility saved",
			"settings.modelsError": "Could not save model visibility: {message}",
			"auth.title": "Connect WorkBuddy",
			"auth.starting": "Creating authorization link…",
			"auth.instructions": "Open the WorkBuddy authorization page below and approve it with the account you want to connect. The account is added automatically after approval.",
			"auth.open": "Open authorization page",
			"auth.copy": "Copy link",
			"auth.copied": "Copied",
			"auth.waiting": "Waiting for authorization… checking every 2s",
			"auth.linkLabel": "Authorization link",
			"auth.retry": "Retry",
			"auth.cancel": "Cancel",
			"auth.close": "Close",
			"auth.failed": "Authorization failed: {message}",
			"auth.expired": "Authorization expired; please try again",
			"logs.title": "WorkBuddy check-in log",
			"logs.empty": "No check-in records yet",
			"logs.refresh": "Refresh",
			"logs.close": "Close",
			"logs.loading": "Loading log…",
			"logs.status.ok": "Success",
			"logs.status.already": "Already checked in",
			"logs.status.skipped": "Skipped",
			"logs.status.error": "Failed",
			"logs.trigger.daily": "Auto",
			"logs.trigger.manual": "Manual",
			"logs.action.auth": "Account added",
			"logs.action.account": "Account action",
			"logs.action.rename": "Renamed",
			"logs.action.checkin": "Check-in",
			"logs.credit": "+{credit} credits"
		};

		/** Fallback translator when the host locale seat is unavailable. */
		function translate(props) {
			if (props && typeof props.t === "function") return props.t;
			return function (key, vars) {
				var text = zh[key] || en[key] || key;
				if (vars) {
					text = text.replace(/\{(\w+)\}/g, function (match, name) {
						return vars[name] !== undefined ? String(vars[name]) : match;
					});
				}
				return text;
			};
		}

		var ERROR_KEYS = {
			"account-missing": "error.accountMissing",
			"credentials-missing": "error.credentialsMissing",
			"credentials-read-failed": "error.credentialsReadFailed",
			"credentials-invalid": "error.credentialsInvalid",
			"credentials-missing-token": "error.credentialsMissingToken",
			"token-refresh-failed": "error.tokenRefreshFailed",
			"auth-failed": "error.authFailed",
			"upstream-failed": "error.upstreamFailed",
			"invalid-response": "error.invalidResponse",
			timeout: "error.timeout",
			network: "error.network",
			unknown: "error.unknown"
		};

		var DEEPSEEK_ERROR_KEYS = {
			"deepseek-key-missing": "deepseek.error.keyMissing",
			"deepseek-key-read-failed": "deepseek.error.keyReadFailed",
			"deepseek-auth-failed": "deepseek.error.authFailed",
			"deepseek-upstream-failed": "deepseek.error.upstreamFailed",
			"invalid-response": "deepseek.error.invalidResponse",
			timeout: "deepseek.error.timeout",
			network: "deepseek.error.network",
			unknown: "deepseek.error.unknown"
		};

		/** Localize a host error record, keeping technical details. */
		function errorText(t, wb, provider) {
			if (!wb) return null;
			var errorKeys = provider === "deepseek" ? DEEPSEEK_ERROR_KEYS : ERROR_KEYS;
			var key = wb.errorCode && errorKeys[wb.errorCode] ? errorKeys[wb.errorCode] : null;
			if (key === null) return wb.error || null;
			var message = t(key);
			if (wb.errorDetail) return t("error.withDetail", { message: message, detail: wb.errorDetail });
			return message;
		}

		/** POST one request envelope to the host route; never throws. */
		function callHost(payload, method) {
			var rpcId = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
			return fetch(RPC_PATH, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					type: "client-request",
					rpcId: rpcId,
					method: typeof method === "string" && method.length > 0 ? method : "get",
					payload: payload || {}
				})
			})
				.then(
					function (response) {
						if (!response.ok) throw new Error("HTTP " + response.status);
						return response.json();
					},
					function (error) {
						throw new Error((error && error.message) || String(error));
					}
				)
				.then(function (envelope) {
					if (!envelope || envelope.type !== "server-response" || !envelope.result) {
						throw new Error("malformed response envelope");
					}
					return envelope.result;
				});
		}

		var displayState = { sidebarEnabled: true, accounts: {}, deepseek: true, loaded: false };
		var displayListeners = [];

		function normalizeDisplay(value) {
			var source = value && typeof value === "object" ? value : {};
			var accounts = {};
			if (source.accounts && typeof source.accounts === "object") {
				Object.keys(source.accounts).forEach(function (key) {
					if (typeof source.accounts[key] === "boolean") accounts[key] = source.accounts[key];
				});
			}
			return {
				sidebarEnabled: source.sidebarEnabled !== false,
				accounts: accounts,
				deepseek: source.deepseek !== false,
				loaded: true
			};
		}

		function getDisplayState() {
			return displayState;
		}

		function applyDisplayState(value) {
			displayState = normalizeDisplay(value);
			displayListeners.slice().forEach(function (listener) {
				try {
					listener(displayState);
				} catch (error) {}
			});
		}

		function subscribeDisplay(listener) {
			displayListeners.push(listener);
			return function () {
				var index = displayListeners.indexOf(listener);
				if (index >= 0) displayListeners.splice(index, 1);
			};
		}

		function useDisplayState() {
			var pair = useState(getDisplayState());
			var state = pair[0];
			var setState = pair[1];
			useEffect(function () {
				return subscribeDisplay(function (next) {
					setState(next);
				});
			}, []);
			return state;
		}

		function refreshDisplayState() {
			return Promise.resolve()
				.then(function () {
					return callHost({}, "displayGet");
				})
				.then(function (result) {
					if (result && result.ok && result.value) applyDisplayState(result.value);
				})
				.catch(function () {});
		}

		function isPillVisible(display, pillKey, provider) {
			if (!display || display.sidebarEnabled === false) return false;
			if (provider === "deepseek") return display.deepseek !== false;
			if (!display.accounts) return true;
			return display.accounts[pillKey] !== false;
		}

		var accountsState = { accounts: [], loaded: false };
		var accountsListeners = [];
		var accountsKey = null;

		function publishAccounts(accounts) {
			var next = Array.isArray(accounts) ? accounts : [];
			var key = next
				.map(function (account) {
					return String(account && account.id ? account.id : "") + ":" + String(account && account.label ? account.label : "");
				})
				.join("|");
			accountsState = { accounts: next, loaded: true };
			if (key === accountsKey) return;
			accountsKey = key;
			accountsListeners.slice().forEach(function (listener) {
				try {
					listener(next);
				} catch (error) {}
			});
		}

		function subscribeAccounts(listener) {
			accountsListeners.push(listener);
			return function () {
				var index = accountsListeners.indexOf(listener);
				if (index >= 0) accountsListeners.splice(index, 1);
			};
		}

		function refreshAccountsBrief() {
			return Promise.resolve()
				.then(function () {
					return callHost({}, "accounts");
				})
				.then(function (result) {
					if (result && result.ok && result.value && Array.isArray(result.value.accounts)) {
						publishAccounts(result.value.accounts);
						return result.value.accounts;
					}
					return null;
				})
				.catch(function () {
					return null;
				});
		}

		var styles = {
			root: {
				position: "relative",
				display: "inline-flex",
				alignItems: "center",
				maxWidth: "100%",
				margin: "2px 3px"
			},
			pillBase: {
				display: "inline-flex",
				alignItems: "center",
				justifyContent: "center",
				gap: 6,
				boxSizing: "border-box",
				margin: 0,
				border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
				borderRadius: 999,
				background: "transparent",
				color: "var(--dsw-alias-label-secondary, inherit)",
				fontFamily: "var(--dsw-font-family, inherit)",
				fontSize: 12,
				fontWeight: 500,
				lineHeight: 1,
				cursor: "pointer",
				whiteSpace: "nowrap",
				overflow: "hidden",
				textOverflow: "ellipsis"
			},
			pillWide: {
				height: 28,
				padding: "0 10px",
				maxWidth: 240
			},
			pillRail: {
				width: 36,
				height: 36,
				padding: 0
			},
			pillHover: {
				backgroundColor: "var(--dsw-alias-interactive-bg-hover)"
			},
			pillText: {
				overflow: "hidden",
				textOverflow: "ellipsis",
				fontVariantNumeric: "tabular-nums"
			},
			pillLabel: {
				overflow: "hidden",
				textOverflow: "ellipsis",
				whiteSpace: "nowrap",
				maxWidth: 84,
				fontWeight: 600,
				color: "var(--dsw-alias-label-secondary, inherit)"
			},
			srOnly: {
				position: "absolute",
				width: 1,
				height: 1,
				padding: 0,
				margin: -1,
				overflow: "hidden",
				clip: "rect(0 0 0 0)",
				whiteSpace: "nowrap",
				border: 0
			},
			popover: {
				position: "fixed",
				zIndex: 300,
				width: POPOVER_WIDTH,
				maxWidth: "calc(100vw - 16px)",
				border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
				borderRadius: 12,
				color: "var(--dsw-alias-label-primary, #1f1f1f)",
				boxShadow: "var(--dsw-shadow-lv3, 0 4px 16px rgba(0,0,0,.12))",
				fontFamily: "var(--dsw-font-family, inherit)",
				fontSize: 12,
				overflow: "hidden"
			},
			head: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				padding: "10px 12px 8px",
				borderBottom: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18))"
			},
			title: { fontSize: 13, fontWeight: 600 },
			headRight: { display: "flex", alignItems: "center", gap: 4 },
			refresh: {
				border: "none",
				background: "none",
				color: "var(--dsw-alias-brand-primary, #4d6bfe)",
				cursor: "pointer",
				fontSize: 12,
				padding: "2px 4px",
				borderRadius: 4
			},
			refreshDisabled: {
				color: "var(--dsw-alias-label-tertiary, #9a9a9a)",
				cursor: "default"
			},
			check: { display: "inline-flex", flex: "0 0 auto" },
			body: { padding: "8px 12px 10px" },
			sectionHead: {
				display: "flex",
				alignItems: "center",
				gap: 6,
				margin: "2px 0 6px"
			},
			sectionTitle: {
				fontSize: 12,
				fontWeight: 600,
				color: "var(--dsw-alias-label-primary, #1f1f1f)",
				margin: 0
			},
			big: {
				fontSize: 20,
				fontWeight: 700,
				color: "var(--dsw-alias-brand-primary, #4d6bfe)",
				lineHeight: 1.25,
				margin: "0 0 6px",
				fontVariantNumeric: "tabular-nums"
			},
			row: {
				display: "flex",
				justifyContent: "space-between",
				alignItems: "center",
				gap: 12,
				padding: "2px 0"
			},
			key: { color: "var(--dsw-alias-label-secondary, #5f5f5f)" },
			value: {
				fontWeight: 600,
				whiteSpace: "nowrap",
				fontVariantNumeric: "tabular-nums"
			},
			groups: { marginTop: 8 },
			groupsTitle: {
				fontSize: 11,
				fontWeight: 500,
				color: "var(--dsw-alias-label-tertiary, #6b7280)",
				margin: "0 0 2px"
			},
			groupRow: {
				display: "flex",
				justifyContent: "space-between",
				alignItems: "center",
				gap: 12,
				padding: "2px 0"
			},
			groupValue: {
				fontWeight: 500,
				whiteSpace: "nowrap",
				fontVariantNumeric: "tabular-nums",
				color: "var(--dsw-alias-label-secondary, #5f5f5f)"
			},
			error: {
				color: "var(--dsw-alias-state-error-primary, #d93026)",
				margin: "2px 0",
				wordBreak: "break-all"
			},
			meta: {
				padding: "6px 12px 8px",
				borderTop: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18))",
				color: "var(--dsw-alias-label-tertiary, #6b7280)",
				fontSize: 11,
				display: "flex",
				justifyContent: "space-between",
				gap: 8
			},
			unconfigured: { color: "var(--dsw-alias-label-tertiary, #6b7280)" }
		};

		var settingsStyles = {
			page: {
				maxWidth: 760,
				color: "var(--dsw-alias-label-primary, #1f1f1f)",
				display: "flex",
				flexDirection: "column",
				gap: 12
			},
			heading: { margin: 0, fontSize: 18, fontWeight: 600, lineHeight: "26px" },
			intro: { margin: 0, fontSize: 13, lineHeight: "20px", color: "var(--dsw-alias-label-tertiary, #6b7280)" },
			actionRow: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 2 },
			primaryBtn: {
				height: 32,
				padding: "0 12px",
				borderRadius: 8,
				border: "1px solid var(--dsw-alias-brand-primary, #4d6bfe)",
				background: "var(--dsw-alias-brand-primary, #4d6bfe)",
				color: "#fff",
				font: "inherit",
				fontSize: 13,
				fontWeight: 500,
				cursor: "pointer"
			},
			outlineBtn: {
				height: 32,
				padding: "0 12px",
				borderRadius: 8,
				border: "0.5px solid var(--dsw-alias-border-l3, rgba(127,127,127,.45))",
				background: "transparent",
				color: "var(--dsw-alias-label-primary, #1f1f1f)",
				font: "inherit",
				fontSize: 13,
				cursor: "pointer"
			},
			linkBtn: {
				height: 32,
				padding: "0 8px",
				border: "none",
				borderRadius: 8,
				background: "transparent",
				color: "var(--dsw-alias-label-secondary, #5f5f5f)",
				font: "inherit",
				fontSize: 13,
				cursor: "pointer"
			},
			dangerBtn: {
				height: 28,
				padding: "0 10px",
				borderRadius: 7,
				border: "0.5px solid var(--dsw-alias-border-l3, rgba(127,127,127,.45))",
				background: "transparent",
				color: "var(--dsw-alias-state-error-primary, #d93026)",
				font: "inherit",
				fontSize: 12,
				cursor: "pointer"
			},
			smallBtn: {
				height: 28,
				padding: "0 10px",
				borderRadius: 7,
				border: "0.5px solid var(--dsw-alias-border-l3, rgba(127,127,127,.45))",
				background: "transparent",
				color: "var(--dsw-alias-label-primary, #1f1f1f)",
				font: "inherit",
				fontSize: 12,
				cursor: "pointer"
			},
			disabledBtn: { opacity: 0.5, cursor: "default" },
			noticeOk: {
				padding: "8px 10px",
				borderRadius: 8,
				fontSize: 12,
				lineHeight: "18px",
				background: "var(--dsw-alias-bg-layer-2, rgba(47,158,68,.10))",
				color: "var(--dsw-alias-state-success-primary, #2f9e44)"
			},
			noticeError: {
				padding: "8px 10px",
				borderRadius: 8,
				fontSize: 12,
				lineHeight: "18px",
				background: "var(--dsw-alias-bg-layer-2, rgba(217,48,38,.10))",
				color: "var(--dsw-alias-state-error-primary, #d93026)",
				wordBreak: "break-word"
			},
			configLine: {
				fontSize: 12,
				lineHeight: "18px",
				color: "var(--dsw-alias-label-tertiary, #6b7280)"
			},
			accountList: { display: "flex", flexDirection: "column", gap: 8, marginTop: 4 },
			accountCard: {
				border: "0.5px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))",
				borderRadius: 10,
				padding: "12px 14px",
				background: "var(--dsw-alias-bg-layer-2, transparent)",
				display: "flex",
				flexDirection: "column",
				gap: 8
			},
			accountTop: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
			accountTitle: { display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" },
			accountName: { fontSize: 14, fontWeight: 600, lineHeight: "20px" },
			accountMeta: { fontSize: 12, lineHeight: "18px", color: "var(--dsw-alias-label-tertiary, #6b7280)", wordBreak: "break-all" },
			accountStatusRow: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 12, lineHeight: "18px" },
			accountActions: { display: "flex", alignItems: "center", gap: 6, flexShrink: 0 },
			badge: {
				display: "inline-flex",
				alignItems: "center",
				padding: "1px 8px",
				borderRadius: 999,
				fontSize: 11,
				lineHeight: "18px",
				border: "0.5px solid var(--dsw-alias-border-l3, rgba(127,127,127,.4))",
				color: "var(--dsw-alias-label-secondary, #5f5f5f)"
			},
			badgeOk: {
				display: "inline-flex",
				alignItems: "center",
				padding: "1px 8px",
				borderRadius: 999,
				fontSize: 11,
				lineHeight: "18px",
				color: "var(--dsw-alias-state-success-primary, #2f9e44)",
				border: "0.5px solid var(--dsw-alias-state-success-primary, #2f9e44)"
			},
			badgeError: {
				display: "inline-flex",
				alignItems: "center",
				padding: "1px 8px",
				borderRadius: 999,
				fontSize: 11,
				lineHeight: "18px",
				color: "var(--dsw-alias-state-error-primary, #d93026)",
				border: "0.5px solid var(--dsw-alias-state-error-primary, #d93026)"
			},
			empty: {
				padding: "20px 14px",
				border: "0.5px dashed var(--dsw-alias-border-l3, rgba(127,127,127,.45))",
				borderRadius: 10,
				fontSize: 13,
				color: "var(--dsw-alias-label-tertiary, #6b7280)",
				textAlign: "center"
			},
			displayPanel: {
				border: "0.5px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))",
				borderRadius: 10,
				padding: "10px 14px",
				background: "var(--dsw-alias-bg-layer-2, transparent)",
				display: "flex",
				flexDirection: "column",
				gap: 8
			},
			displayHead: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 12
			},
			displayTitle: { fontSize: 13, fontWeight: 600, lineHeight: "20px" },
			displayRow: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 12,
				paddingTop: 6,
				borderTop: "0.5px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18))"
			},
			modelsHeaderActions: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
			modelsGrid: {
				display: "grid",
				gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))",
				gap: "6px 14px",
				paddingTop: 8,
				borderTop: "0.5px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18))"
			},
			modelOption: {
				display: "flex",
				alignItems: "center",
				gap: 7,
				minWidth: 0,
				fontSize: 12,
				lineHeight: "20px",
				cursor: "pointer"
			},
			modelCheckbox: {
				width: 14,
				height: 14,
				margin: 0,
				flex: "0 0 auto",
				accentColor: "var(--dsw-alias-brand-primary, #4d6bfe)",
				cursor: "pointer"
			},
			modelName: {
				fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
				fontSize: 12,
				color: "var(--dsw-alias-label-secondary, #5f5f5f)",
				overflowWrap: "anywhere"
			},
			renameInput: {
				height: 28,
				width: 150,
				padding: "0 8px",
				borderRadius: 7,
				border: "0.5px solid var(--dsw-alias-border-l3, rgba(127,127,127,.45))",
				background: "var(--dsw-alias-bg-layer-3, transparent)",
				color: "var(--dsw-alias-label-primary, #1f1f1f)",
				font: "inherit",
				fontSize: 12,
				boxSizing: "border-box"
			},
			switchRow: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 12
			},
			switchBase: {
				position: "relative",
				width: 34,
				height: 20,
				padding: 0,
				margin: 0,
				borderRadius: 999,
				border: "0.5px solid var(--dsw-alias-border-l3, rgba(127,127,127,.45))",
				background: "var(--dsw-alias-bg-layer-3, rgba(127,127,127,.2))",
				cursor: "pointer",
				flex: "0 0 auto"
			},
			switchOn: {
				background: "var(--dsw-alias-brand-primary, #4d6bfe)",
				borderColor: "var(--dsw-alias-brand-primary, #4d6bfe)"
			},
			switchKnob: {
				position: "absolute",
				top: 2,
				left: 2,
				width: 14,
				height: 14,
				borderRadius: 999,
				background: "#fff",
				boxShadow: "0 1px 2px rgba(0,0,0,.25)"
			},
			switchKnobOn: { transform: "translateX(14px)" },
			quotaRow: {
				display: "flex",
				alignItems: "baseline",
				flexWrap: "wrap",
				gap: 8,
				padding: "6px 0 2px",
				borderTop: "0.5px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18))"
			},
			quotaLabel: {
				fontSize: 12,
				lineHeight: "18px",
				color: "var(--dsw-alias-label-secondary, #5f5f5f)",
				fontWeight: 500
			},
			quotaValue: {
				fontSize: 14,
				lineHeight: "20px",
				fontWeight: 700,
				color: "var(--dsw-alias-brand-primary, #4d6bfe)",
				fontVariantNumeric: "tabular-nums"
			},
			quotaError: {
				fontSize: 12,
				lineHeight: "18px",
				color: "var(--dsw-alias-state-error-primary, #d93026)"
			},
			modalBackdrop: {
				position: "fixed",
				inset: 0,
				zIndex: 500,
				background: "rgba(0,0,0,.35)",
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				padding: 16
			},
			modalPanel: {
				width: "min(520px, calc(100vw - 32px))",
				maxHeight: "min(680px, calc(100vh - 32px))",
				display: "flex",
				flexDirection: "column",
				borderRadius: 12,
				border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
				backgroundColor: "var(--dsw-alias-bg-layer-2, #fff)",
				boxShadow: "var(--dsw-shadow-lv3, 0 4px 16px rgba(0,0,0,.18))",
				color: "var(--dsw-alias-label-primary, #1f1f1f)",
				fontFamily: "var(--dsw-font-family, inherit)",
				fontSize: 13,
				overflow: "hidden"
			},
			modalHead: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 12,
				padding: "12px 14px",
				borderBottom: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18))"
			},
			modalTitle: { fontSize: 15, fontWeight: 600, lineHeight: "22px" },
			closeBtn: {
				border: "none",
				background: "transparent",
				color: "var(--dsw-alias-label-tertiary, #6b7280)",
				fontSize: 20,
				lineHeight: "20px",
				cursor: "pointer",
				padding: "2px 4px",
				borderRadius: 6
			},
			modalBody: { padding: "12px 14px", overflow: "auto", display: "flex", flexDirection: "column", gap: 10 },
			modalFooter: {
				padding: "10px 14px",
				borderTop: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18))",
				display: "flex",
				justifyContent: "flex-end",
				gap: 8
			},
			authUrlBox: {
				padding: "8px 10px",
				borderRadius: 8,
				border: "0.5px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3))",
				background: "var(--dsw-alias-bg-layer-3, rgba(127,127,127,.08))",
				fontSize: 12,
				lineHeight: "18px",
				wordBreak: "break-all",
				userSelect: "text"
			},
			authStatus: {
				display: "flex",
				alignItems: "center",
				gap: 8,
				fontSize: 12,
				lineHeight: "18px",
				color: "var(--dsw-alias-label-secondary, #5f5f5f)"
			},
			logList: { display: "flex", flexDirection: "column", gap: 6 },
			logRow: {
				border: "0.5px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))",
				borderRadius: 8,
				padding: "8px 10px",
				display: "flex",
				flexDirection: "column",
				gap: 3
			},
			logTop: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 12 },
			logTime: { color: "var(--dsw-alias-label-tertiary, #6b7280)", fontVariantNumeric: "tabular-nums" },
			logMessage: { fontSize: 12, lineHeight: "18px", color: "var(--dsw-alias-label-secondary, #5f5f5f)", wordBreak: "break-word" }
		};

		function formatDateTime(value) {
			if (!value) return "";
			var date = new Date(value);
			if (isNaN(date.getTime())) return String(value);
			try {
				return date.toLocaleString([], {
					year: "numeric",
					month: "2-digit",
					day: "2-digit",
					hour: "2-digit",
					minute: "2-digit",
					second: "2-digit",
					hour12: false
				});
			} catch (error) {
				return String(value);
			}
		}

		function btnStyle(base, disabled) {
			return disabled ? Object.assign({}, base, settingsStyles.disabledBtn) : base;
		}

		function OverlayModal(props) {
			var t = props.t;
			useEffect(
				function () {
					if (!props.open) return;
					function onKey(event) {
						if (event.key === "Escape" && typeof props.onClose === "function") props.onClose();
					}
					document.addEventListener("keydown", onKey, true);
					return function () {
						document.removeEventListener("keydown", onKey, true);
					};
				},
				[props.open, props.onClose]
			);
			if (!props.open) return null;
			var node = h(
				"div",
				{
					style: settingsStyles.modalBackdrop,
					onMouseDown: function (event) {
						if (event.target === event.currentTarget && typeof props.onClose === "function") props.onClose();
					}
				},
				h(
					"div",
					{
						role: "dialog",
						"aria-modal": "true",
						"aria-label": props.title,
						style: settingsStyles.modalPanel
					},
					h(
						"div",
						{ style: settingsStyles.modalHead },
						h("span", { style: settingsStyles.modalTitle }, props.title),
						h(
							"button",
							{
								type: "button",
								style: settingsStyles.closeBtn,
								"aria-label": t("auth.close"),
								onClick: props.onClose
							},
							"×"
						)
					),
					h("div", { style: settingsStyles.modalBody }, props.children),
					props.footer ? h("div", { style: settingsStyles.modalFooter }, props.footer) : null
				)
			);
			return createPortal(node, document.body);
		}

		function AuthDialog(props) {
			var t = props.t;
			var call = props.call;
			var [state, setState] = useState({ phase: "starting" });
			var [copied, setCopied] = useState(false);

			function start() {
				setState({ phase: "starting" });
				Promise.resolve()
					.then(function () {
						return call({}, "authStart");
					})
					.then(function (result) {
						if (result && result.ok && result.value) {
							setState({
								phase: "waiting",
								authId: result.value.authId,
								authUrl: result.value.authUrl
							});
							try {
								if (typeof window !== "undefined" && typeof window.open === "function") {
									window.open(result.value.authUrl, "_blank", "noopener,noreferrer");
								}
							} catch (error) {
								// Popup blockers leave the button in the dialog available.
							}
						} else {
							setState({
								phase: "error",
								message: result && result.error ? result.error.message : "auth start failed"
							});
						}
					})
					.catch(function (error) {
						setState({ phase: "error", message: (error && error.message) || String(error) });
					});
			}

			useEffect(
				function () {
					start();
					return function () {
						// The host expires unused authorization states on its own.
					};
				},
				[]
			);

			useEffect(
				function () {
					if (state.phase !== "waiting" || !state.authId) return;
					var stopped = false;
					var timer = setInterval(function () {
						Promise.resolve()
							.then(function () {
								return call({ authId: state.authId }, "authPoll");
							})
							.then(function (result) {
								if (stopped) return;
								var value = result && result.ok ? result.value : null;
								if (!value) {
									if (result && result.error) setState({ phase: "error", message: result.error.message });
									return;
								}
								if (value.status === "authorized") {
									stopped = true;
									clearInterval(timer);
									if (typeof props.onAuthorized === "function") props.onAuthorized(value);
								} else if (value.status === "failed") {
									setState({ phase: "error", message: value.message || t("auth.failed", { message: "" }) });
								} else if (value.status === "expired") {
									setState({ phase: "error", message: t("auth.expired") });
								}
							})
							.catch(function () {});
					}, 2000);
					return function () {
						stopped = true;
						clearInterval(timer);
					};
				},
				[state.phase, state.authId, call]
			);

			function cancel() {
				if (state.authId) {
					Promise.resolve()
						.then(function () {
							return call({ authId: state.authId }, "authCancel");
						})
						.catch(function () {});
				}
				if (typeof props.onClose === "function") props.onClose();
			}

			function copyLink() {
				try {
					if (typeof navigator !== "undefined" && navigator.clipboard && state.authUrl) {
						navigator.clipboard.writeText(state.authUrl).then(
							function () {
								setCopied(true);
							},
							function () {}
						);
					}
				} catch (error) {}
			}

			var body;
			if (state.phase === "starting") {
				body = h("div", { style: settingsStyles.authStatus }, t("auth.starting"));
			} else if (state.phase === "waiting") {
				body = h(
					React.Fragment,
					null,
					h("div", { style: settingsStyles.intro }, t("auth.instructions")),
					h("div", { style: settingsStyles.accountMeta }, t("auth.linkLabel")),
					h("div", { style: settingsStyles.authUrlBox }, state.authUrl),
					h(
						"div",
						{ style: settingsStyles.authStatus },
						h("span", null, t("auth.waiting"))
					)
				);
			} else {
				body = h("div", { style: settingsStyles.noticeError, role: "alert" }, state.message || t("auth.failed", { message: "" }));
			}

			var footer;
			if (state.phase === "waiting") {
				footer = h(
					React.Fragment,
					null,
					h(
						"button",
						{ type: "button", style: settingsStyles.outlineBtn, onClick: copyLink },
						copied ? t("auth.copied") : t("auth.copy")
					),
					h(
						"button",
						{
							type: "button",
							style: settingsStyles.primaryBtn,
							onClick: function () {
								try {
									if (typeof window !== "undefined" && typeof window.open === "function") {
										window.open(state.authUrl, "_blank", "noopener,noreferrer");
									}
								} catch (error) {}
							}
						},
						t("auth.open")
					),
					h("button", { type: "button", style: settingsStyles.outlineBtn, onClick: cancel }, t("auth.cancel"))
				);
			} else if (state.phase === "error") {
				footer = h(
					React.Fragment,
					null,
					h("button", { type: "button", style: settingsStyles.outlineBtn, onClick: cancel }, t("auth.cancel")),
					h("button", { type: "button", style: settingsStyles.primaryBtn, onClick: start }, t("auth.retry"))
				);
			} else {
				footer = h("button", { type: "button", style: settingsStyles.outlineBtn, onClick: cancel }, t("auth.cancel"));
			}

			return h(
				OverlayModal,
				{ open: true, title: t("auth.title"), t: t, onClose: cancel, footer: footer },
				body
			);
		}

		function LogsDialog(props) {
			var t = props.t;
			var call = props.call;
			var [state, setState] = useState({ loading: true, entries: [], error: null });

			function load() {
				setState(function (previous) {
					return { loading: true, entries: previous.entries, error: null };
				});
				Promise.resolve()
					.then(function () {
						return call({ limit: 200 }, "logs");
					})
					.then(function (result) {
						if (result && result.ok && result.value) {
							setState({ loading: false, entries: result.value.entries || [], error: null });
						} else {
							setState({
								loading: false,
								entries: [],
								error: result && result.error ? result.error.message : "failed to load logs"
							});
						}
					})
					.catch(function (error) {
						setState({ loading: false, entries: [], error: (error && error.message) || String(error) });
					});
			}

			useEffect(
				function () {
					load();
				},
				[]
			);

			function statusKey(entry) {
				if (entry.action !== "checkin") return null;
				if (entry.status === "ok") return "logs.status.ok";
				if (entry.status === "already") return "logs.status.already";
				if (entry.status === "skipped") return "logs.status.skipped";
				return "logs.status.error";
			}

			function actionLabel(entry) {
				if (entry.action === "auth") return t("logs.action.auth");
				if (entry.action === "account") return t("logs.action.account");
				if (entry.action === "rename") return t("logs.action.rename");
				return t("logs.action.checkin");
			}

			var rows;
			if (state.error) {
				rows = h("div", { style: settingsStyles.noticeError, role: "alert" }, state.error);
			} else if (state.loading && state.entries.length === 0) {
				rows = h("div", { style: settingsStyles.accountMeta }, t("logs.loading"));
			} else if (state.entries.length === 0) {
				rows = h("div", { style: settingsStyles.empty }, t("logs.empty"));
			} else {
				rows = h(
					"div",
					{ style: settingsStyles.logList },
					state.entries.map(function (entry, index) {
						var key = entry.action === "checkin" ? statusKey(entry) : null;
						var badgeStyle =
							key === "logs.status.ok" || key === "logs.status.already"
								? settingsStyles.badgeOk
								: key === "logs.status.error"
									? settingsStyles.badgeError
									: settingsStyles.badge;
						var message = entry.message || "";
						if (entry.credit !== null && entry.credit !== undefined) {
							message = (message ? message + " · " : "") + t("logs.credit", { credit: entry.credit });
						}
						return h(
							"div",
							{ key: entry.time + "-" + index, style: settingsStyles.logRow },
							h(
								"div",
								{ style: settingsStyles.logTop },
								h("span", { style: settingsStyles.logTime }, formatDateTime(entry.time)),
								h("span", { style: settingsStyles.badge }, entry.accountLabel || entry.accountId || "—"),
								h("span", { style: settingsStyles.badge }, actionLabel(entry)),
								entry.trigger
									? h(
											"span",
											{ style: settingsStyles.badge },
											entry.trigger === "daily" ? t("logs.trigger.daily") : t("logs.trigger.manual")
										)
									: null,
								key ? h("span", { style: badgeStyle }, t(key)) : null
							),
							message ? h("div", { style: settingsStyles.logMessage }, message) : null
						);
					})
				);
			}

			return h(
				OverlayModal,
				{
					open: true,
					title: t("logs.title"),
					t: t,
					onClose: props.onClose,
					footer: h(
						React.Fragment,
						null,
						h("button", { type: "button", style: settingsStyles.outlineBtn, onClick: load }, t("logs.refresh")),
						h("button", { type: "button", style: settingsStyles.outlineBtn, onClick: props.onClose }, t("logs.close"))
					)
				},
				rows
			);
		}

		function ToggleSwitch(props) {
			var checked = !!props.checked;
			var disabled = !!props.disabled;
			return h(
				"button",
				{
					type: "button",
					role: "switch",
					"aria-checked": checked,
					"aria-label": props.label,
					title: props.label,
					disabled: disabled,
					onClick: function () {
						if (!disabled && typeof props.onChange === "function") props.onChange(!checked);
					},
					style: Object.assign(
						{},
						settingsStyles.switchBase,
						checked ? settingsStyles.switchOn : null,
						disabled ? settingsStyles.disabledBtn : null
					)
				},
				h(
					"span",
					{
						style: Object.assign(
							{},
							settingsStyles.switchKnob,
							checked ? settingsStyles.switchKnobOn : null
						)
					}
				)
			);
		}

		function WorkBuddySettingsPage(props) {
			var t = translate(props);
			var call = props.call || callHost;
			var [data, setData] = useState(null);
			var [loading, setLoading] = useState(true);
			var [error, setError] = useState(null);
			var [notice, setNotice] = useState(null);
			var [actionError, setActionError] = useState(null);
			var [busyId, setBusyId] = useState(null);
			var [confirmId, setConfirmId] = useState(null);
			var [renamingId, setRenamingId] = useState(null);
			var [renameText, setRenameText] = useState("");
			var [renameBusy, setRenameBusy] = useState(false);
			var [batchStarting, setBatchStarting] = useState(false);
			var [logsOpen, setLogsOpen] = useState(false);
			var [authOpen, setAuthOpen] = useState(false);
			var displayState = useDisplayState();
			var [quotas, setQuotas] = useState({});
			var [displaySaving, setDisplaySaving] = useState(null);
			var [modelsSaving, setModelsSaving] = useState(false);
			var previousBatchRunning = useRef(false);
			var forceQuotaRef = useRef(false);
			var quotaSigRef = useRef("");
			var lastQuotaAtRef = useRef(0);

			function rpc(method, payload) {
				return call(payload || {}, method);
			}

			function fetchQuotas(accountList, force) {
				(Array.isArray(accountList) ? accountList : []).forEach(function (account) {
					var id = account.id;
					setQuotas(function (previous) {
						var next = Object.assign({}, previous);
						var current = next[id] || {};
						next[id] = Object.assign({}, current, { loading: true });
						return next;
					});
					Promise.resolve()
						.then(function () {
							return rpc("get", { account: id, force: force === true });
						})
						.then(function (result) {
							var wb = result && result.ok && result.value ? result.value.workbuddy : null;
							setQuotas(function (previous) {
								var next = Object.assign({}, previous);
								if (wb && wb.configured !== false && !wb.error) {
									next[id] = { loading: false, summary: wb, error: null };
								} else {
									next[id] = {
										loading: false,
										summary: null,
										error:
											wb ||
											{
												configured: false,
												errorCode: "unknown",
												error:
													result && result.error
														? result.error.message
														: "quota unavailable"
											}
									};
								}
								return next;
							});
						})
						.catch(function (err) {
							setQuotas(function (previous) {
								var next = Object.assign({}, previous);
								next[id] = {
									loading: false,
									summary: null,
									error: {
										configured: false,
										errorCode: "network",
										error: (err && err.message) || String(err)
									}
								};
								return next;
							});
						});
				});
			}

			var loadAccounts = useCallback(
				function () {
					return Promise.resolve()
						.then(function () {
							return rpc("accounts");
						})
						.then(function (result) {
							if (result && result.ok && result.value) {
								var value = result.value;
								setData(value);
								setError(null);
								var accountList = Array.isArray(value.accounts) ? value.accounts : [];
								publishAccounts(accountList);
								if (value.display) applyDisplayState(value.display);
								var signature = accountList
									.map(function (account) {
										return account.id;
									})
									.join(",");
								var now = Date.now();
								if (
									forceQuotaRef.current ||
									signature !== quotaSigRef.current ||
									now - lastQuotaAtRef.current > 60000
								) {
									var force = forceQuotaRef.current;
									forceQuotaRef.current = false;
									quotaSigRef.current = signature;
									lastQuotaAtRef.current = now;
									fetchQuotas(accountList, force);
								}
							} else {
								setError(result && result.error ? result.error.message : "failed to load accounts");
							}
						})
						.catch(function (err) {
							setError((err && err.message) || String(err));
						})
						.then(function () {
							setLoading(false);
						});
				},
				[call]
			);

			useEffect(
				function () {
					loadAccounts();
					var timer = setInterval(function () {
						loadAccounts();
					}, 4000);
					return function () {
						clearInterval(timer);
					};
				},
				[loadAccounts]
			);

			var batch = data ? data.batch : null;
			var batchRunning = !!(batch && batch.running);
			useEffect(
				function () {
					var wasRunning = previousBatchRunning.current;
					previousBatchRunning.current = batchRunning;
					if (wasRunning && !batchRunning) {
						setNotice(function (current) {
							return current || t("settings.batchFinished");
						});
						forceQuotaRef.current = true;
						loadAccounts();
					}
				},
				[batchRunning, t, loadAccounts]
			);

			function runSingle(accountId) {
				if (busyId !== null || batchRunning) return;
				setBusyId(accountId);
				setActionError(null);
				setNotice(null);
				Promise.resolve()
					.then(function () {
						return rpc("checkin", { account: accountId });
					})
					.then(function (result) {
						if (result && result.ok && result.value && result.value.result) {
							var outcome = result.value.result;
							if (!outcome.ok) {
								setActionError(
									t("settings.actionFailed", { message: outcome.message || outcome.errorCode || "checkin failed" })
								);
							} else {
								setNotice(outcome.message || t("settings.todayChecked"));
							}
						} else {
							setActionError(
								t("settings.actionFailed", {
									message: result && result.error ? result.error.message : "checkin failed"
								})
							);
						}
					})
					.catch(function (err) {
						setActionError(t("settings.actionFailed", { message: (err && err.message) || String(err) }));
					})
					.then(function () {
						setBusyId(null);
						loadAccounts();
					});
			}

			function startBatch() {
				if (batchRunning || batchStarting) return;
				setBatchStarting(true);
				setActionError(null);
				setNotice(null);
				Promise.resolve()
					.then(function () {
						return rpc("checkinBatch");
					})
					.then(function (result) {
						if (!result || !result.ok) {
							var code = result && result.error ? result.error.code : "";
							setActionError(
								t("settings.actionFailed", {
									message:
										code === "batch-busy"
											? t("settings.batchBusy")
											: result && result.error
												? result.error.message
												: "batch check-in failed"
								})
							);
						}
					})
					.catch(function (err) {
						setActionError(t("settings.actionFailed", { message: (err && err.message) || String(err) }));
					})
					.then(function () {
						setBatchStarting(false);
						loadAccounts();
					});
			}

			function removeAccount(accountId) {
				setActionError(null);
				Promise.resolve()
					.then(function () {
						return rpc("removeAccount", { id: accountId });
					})
					.then(function (result) {
						if (result && result.ok) {
							setConfirmId(null);
							setNotice(t("settings.accountDeletedNotice"));
						} else {
							setActionError(
								t("settings.actionFailed", {
									message: result && result.error ? result.error.message : "delete failed"
								})
							);
						}
					})
					.catch(function (err) {
						setActionError(t("settings.actionFailed", { message: (err && err.message) || String(err) }));
					})
					.then(function () {
						loadAccounts();
					});
			}

			function startRename(account) {
				setConfirmId(null);
				setRenamingId(account.id);
				setRenameText(account.label || "");
				setActionError(null);
			}

			function submitRename(account) {
				if (renameBusy) return;
				var label = String(renameText || "").trim();
				if (label.length === 0) {
					setActionError(t("settings.actionFailed", { message: t("settings.renameEmpty") }));
					return;
				}
				setRenameBusy(true);
				setActionError(null);
				Promise.resolve()
					.then(function () {
						return rpc("renameAccount", { id: account.id, label: label });
					})
					.then(function (result) {
						if (result && result.ok) {
							setRenamingId(null);
							setNotice(t("settings.renamedNotice"));
						} else {
							setActionError(
								t("settings.actionFailed", {
									message: result && result.error ? result.error.message : "rename failed"
								})
							);
						}
					})
					.catch(function (err) {
						setActionError(
							t("settings.actionFailed", { message: (err && err.message) || String(err) })
						);
					})
					.then(function () {
						setRenameBusy(false);
						loadAccounts();
					});
			}

			function updateDisplay(patch, savingKey) {
				if (displaySaving !== null) return;
				setDisplaySaving(savingKey || "all");
				setActionError(null);
				Promise.resolve()
					.then(function () {
						return rpc("displaySet", patch);
					})
					.then(function (result) {
						if (result && result.ok && result.value) {
							applyDisplayState(result.value);
							setData(function (current) {
								return current ? Object.assign({}, current, { display: result.value }) : current;
							});
							setNotice(t("settings.displaySaved"));
						} else {
							setActionError(
								t("settings.displayError", {
									message: result && result.error ? result.error.message : "failed"
								})
							);
						}
					})
					.catch(function (err) {
						setActionError(
							t("settings.displayError", { message: (err && err.message) || String(err) })
						);
					})
					.then(function () {
						setDisplaySaving(null);
					});
			}

			function updateModels(nextVisible) {
				if (modelsSaving) return;
				setModelsSaving(true);
				setActionError(null);
				Promise.resolve()
					.then(function () {
						return rpc("modelsSet", { visible: nextVisible });
					})
					.then(function (result) {
						if (result && result.ok && result.value) {
							setData(function (current) {
								return current ? Object.assign({}, current, { models: result.value }) : current;
							});
							setNotice(t("settings.modelsSaved"));
						} else {
							setActionError(
								t("settings.modelsError", {
									message: result && result.error ? result.error.message : "failed"
								})
							);
						}
					})
					.catch(function (err) {
						setActionError(
							t("settings.modelsError", { message: (err && err.message) || String(err) })
						);
					})
					.then(function () {
						setModelsSaving(false);
					});
			}

			var accounts = data && Array.isArray(data.accounts) ? data.accounts : [];
			var config = data && data.config ? data.config : {};
			var intervalSeconds = Math.max(1, Math.round((config.checkinIntervalMs || 60000) / 1000));

			function statusOf(account) {
				if (busyId === account.id || account.running || (batchRunning && batch.currentAccountId === account.id)) {
					return { kind: "busy", label: t("settings.selected") };
				}
				var st = account.checkin;
				if (!st || !st.lastAttemptDate) return { kind: "none", label: t("settings.notChecked") };
				if (st.status === "ok" || st.status === "already") return { kind: "ok", label: t("settings.todayChecked") };
				if (st.status === "skipped") return { kind: "ok", label: st.message || t("logs.status.skipped") };
				return { kind: "error", label: st.lastError || t("logs.status.error") };
			}

			var accountNodes = accounts.map(function (account) {
				var status = statusOf(account);
				var st = account.checkin || {};
				var badgeStyle =
					status.kind === "ok"
						? settingsStyles.badgeOk
						: status.kind === "error"
							? settingsStyles.badgeError
							: settingsStyles.badge;
				var metaParts = [];
				if (account.uid) metaParts.push(t("settings.uid") + ": " + account.uid);
				if (account.createdAt) metaParts.push(t("settings.addedAt") + ": " + formatDateTime(account.createdAt));
				var detailParts = [];
				if (st.streakDays !== null && st.streakDays !== undefined) {
					detailParts.push(t("settings.streak", { days: st.streakDays }));
				}
				if (st.lastSuccessAt) detailParts.push(t("settings.lastCheckin") + ": " + formatDateTime(st.lastSuccessAt));
				var deleting = confirmId === account.id;
				var checkinBusy = busyId === account.id || account.running || batchRunning;
				var quotaRecord = quotas[account.id];
				var quotaSummary = quotaRecord && quotaRecord.summary ? quotaRecord.summary : null;
				var quotaError =
					quotaRecord && quotaRecord.error
						? errorText(t, quotaRecord.error, "workbuddy") || quotaRecord.error.error
						: null;
				var displayAccountOn = !displayState.accounts || displayState.accounts[account.id] !== false;
				var displayDisabled = displaySaving !== null || displayState.sidebarEnabled === false;
				return h(
					"div",
					{ key: account.id, style: settingsStyles.accountCard },
					h(
						"div",
						{ style: settingsStyles.accountTop },
						h(
							"div",
							{ style: settingsStyles.accountTitle },
							h("span", { style: settingsStyles.accountName }, account.label || "WorkBuddy"),
							h("span", { style: badgeStyle }, status.label)
						),
						h(
							"div",
							{ style: settingsStyles.accountActions },
							deleting
								? h(
										React.Fragment,
										null,
										h(
											"button",
											{
												type: "button",
												style: settingsStyles.dangerBtn,
												onClick: function () {
													removeAccount(account.id);
												}
											},
											t("settings.confirmDelete")
										),
										h(
											"button",
											{
												type: "button",
												style: settingsStyles.smallBtn,
												onClick: function () {
													setConfirmId(null);
												}
											},
											t("settings.cancel")
										)
									)
								: renamingId === account.id
									? h(
											React.Fragment,
											null,
											h("input", {
												type: "text",
												value: renameText,
												autoFocus: true,
												maxLength: 80,
												placeholder: t("settings.renamePlaceholder"),
												"aria-label": t("settings.renamePlaceholder"),
												style: settingsStyles.renameInput,
												onChange: function (event) {
													setRenameText(event.target.value);
												},
												onKeyDown: function (event) {
													if (event.key === "Enter") {
														submitRename(account);
													} else if (event.key === "Escape") {
														setRenamingId(null);
													}
												}
											}),
											h(
												"button",
												{
													type: "button",
													style: btnStyle(settingsStyles.smallBtn, renameBusy),
													disabled: renameBusy,
													onClick: function () {
														submitRename(account);
													}
												},
												t("settings.renameSave")
											),
											h(
												"button",
												{
													type: "button",
													style: settingsStyles.smallBtn,
													onClick: function () {
														setRenamingId(null);
													}
												},
												t("settings.renameCancel")
											)
										)
									: h(
											React.Fragment,
											null,
											h(
												"button",
												{
													type: "button",
													style: btnStyle(settingsStyles.smallBtn, checkinBusy),
													disabled: checkinBusy,
													onClick: function () {
														runSingle(account.id);
													}
												},
												t("settings.checkinNow")
											),
											h(
												"button",
												{
													type: "button",
													style: settingsStyles.smallBtn,
													onClick: function () {
														startRename(account);
													}
												},
												t("settings.rename")
											),
											h(
												"button",
												{
													type: "button",
													style: settingsStyles.dangerBtn,
													onClick: function () {
														setConfirmId(account.id);
													}
												},
												t("settings.delete")
											)
										)
						)
					),
					metaParts.length > 0 ? h("div", { style: settingsStyles.accountMeta }, metaParts.join(" · ")) : null,
					h(
						"div",
						{ style: settingsStyles.accountStatusRow },
						detailParts.length > 0 ? h("span", { style: settingsStyles.accountMeta }, detailParts.join(" · ")) : null,
						st.message ? h("span", { style: settingsStyles.accountMeta }, st.message) : null
					),
					h(
						"div",
						{ style: settingsStyles.quotaRow },
						h("span", { style: settingsStyles.quotaLabel }, t("settings.quotaLabel")),
						!quotaRecord || (quotaRecord.loading && !quotaSummary)
							? h("span", { style: settingsStyles.accountMeta }, t("settings.quotaLoading"))
							: quotaSummary
								? h(
										React.Fragment,
										null,
										h(
											"span",
											{ style: settingsStyles.quotaValue },
											t("settings.quotaRemaining", { value: quotaSummary.remainingText || "--" })
										),
										h(
											"span",
											{ style: settingsStyles.accountMeta },
											t("settings.quotaDetail", {
												total: quotaSummary.totalText || "--",
												used: quotaSummary.usedText || "--"
											})
										),
										quotaSummary.plan
											? h("span", { style: settingsStyles.accountMeta }, quotaSummary.plan)
											: null
									)
								: h("span", { style: settingsStyles.quotaError }, quotaError || t("settings.quotaError"))
					),
					h(
						"div",
						{ style: settingsStyles.switchRow },
						h("span", { style: settingsStyles.accountMeta }, t("settings.displayAccount")),
						h(ToggleSwitch, {
							checked: displayAccountOn,
							disabled: displayDisabled,
							label: t("settings.displayAccount"),
							onChange: function (next) {
								var patch = {};
								patch[account.id] = next;
								updateDisplay({ accounts: patch }, account.id);
							}
						})
					),
					deleting ? h("div", { style: settingsStyles.accountMeta }, t("settings.deleteConfirmText")) : null
				);
			});

			var batchLine = null;
			if (batchRunning && batch) {
				batchLine = h(
					"div",
					{ style: settingsStyles.noticeOk, role: "status" },
					t("settings.batchProgress", {
						current: Math.min(batch.total, batch.index + 1),
						total: batch.total,
						seconds: intervalSeconds
					})
				);
			} else if (batch && batch.finishedAt) {
				batchLine = h("div", { style: settingsStyles.noticeOk, role: "status" }, t("settings.batchFinished"));
			}

			var masterOn = displayState.sidebarEnabled !== false;
			var displayPanel = h(
				"div",
				{ style: settingsStyles.displayPanel },
				h(
					"div",
					{ style: settingsStyles.displayHead },
					h(
						"div",
						null,
						h("div", { style: settingsStyles.displayTitle }, t("settings.displaySection")),
						h("div", { style: settingsStyles.accountMeta }, t("settings.displayMasterHint"))
					),
					h(ToggleSwitch, {
						checked: masterOn,
						disabled: displaySaving !== null,
						label: t("settings.displayMaster"),
						onChange: function (next) {
							updateDisplay({ sidebarEnabled: next }, "master");
						}
					})
				),
				h(
					"div",
					{ style: settingsStyles.displayRow },
					h("span", { style: settingsStyles.accountMeta }, t("settings.displayDeepseek")),
					h(ToggleSwitch, {
						checked: displayState.deepseek !== false,
						disabled: displaySaving !== null || !masterOn,
						label: t("settings.displayDeepseek"),
						onChange: function (next) {
							updateDisplay({ deepseek: next }, "deepseek");
						}
					})
				)
			);

			var modelInfo = data && data.models ? data.models : null;
			var availableModels = modelInfo && Array.isArray(modelInfo.available) ? modelInfo.available : [];
			var visibleModelList = modelInfo && Array.isArray(modelInfo.visible) ? modelInfo.visible : [];
			var visibleModelMap = {};
			visibleModelList.forEach(function (id) {
				visibleModelMap[id] = true;
			});
			var modelsBusy = modelsSaving || !modelInfo;
			var allModelsOn = availableModels.length > 0 && visibleModelList.length === availableModels.length;
			var modelsPanel =
				availableModels.length > 0
					? h(
							"div",
							{ style: settingsStyles.displayPanel },
							h(
								"div",
								{ style: settingsStyles.displayHead },
								h(
									"div",
									{ style: { minWidth: 0 } },
									h("div", { style: settingsStyles.displayTitle }, t("settings.modelsSection")),
									h("div", { style: settingsStyles.accountMeta }, t("settings.modelsHint"))
								),
								h(
									"div",
									{ style: settingsStyles.modelsHeaderActions },
									h(
										"span",
										{ style: settingsStyles.accountMeta },
										t("settings.modelsCount", {
											visible: visibleModelList.length,
											total: availableModels.length
										})
									),
									h(
										"button",
										{
											type: "button",
											style: btnStyle(settingsStyles.smallBtn, modelsBusy || allModelsOn),
											disabled: modelsBusy || allModelsOn,
											onClick: function () {
												updateModels(availableModels.slice());
											}
										},
										t("settings.modelsSelectAll")
									),
									h(
										"button",
										{
											type: "button",
											style: btnStyle(
												settingsStyles.smallBtn,
												modelsBusy || visibleModelList.length === 0
											),
											disabled: modelsBusy || visibleModelList.length === 0,
											onClick: function () {
												updateModels([]);
											}
										},
										t("settings.modelsClearAll")
									)
								)
							),
							h(
								"div",
								{ style: settingsStyles.modelsGrid },
								availableModels.map(function (id) {
									var checked = visibleModelMap[id] === true;
									return h(
										"label",
										{ key: id, style: settingsStyles.modelOption },
										h("input", {
											type: "checkbox",
											checked: checked,
											disabled: modelsBusy,
											style: settingsStyles.modelCheckbox,
											onChange: function () {
												if (checked) {
													updateModels(
														visibleModelList.filter(function (visibleId) {
															return visibleId !== id;
														})
													);
												} else {
													updateModels(
														availableModels.filter(function (availableId) {
															return availableId === id || visibleModelMap[availableId] === true;
														})
													);
												}
											}
										}),
										h("span", { style: settingsStyles.modelName }, id)
									);
								})
							)
						)
					: null;

			return h(
				"div",
				{ style: settingsStyles.page },
				h("h2", { style: settingsStyles.heading }, t("settings.title")),
				h("p", { style: settingsStyles.intro }, t("settings.description")),
				config.checkinTime
					? h(
							"div",
							{ style: settingsStyles.configLine },
							t("settings.configLabel", {
								time: config.checkinTime,
								zone: config.checkinTimeZone || "Asia/Shanghai",
								seconds: intervalSeconds
							})
						)
					: null,
				h(
					"div",
					{ style: settingsStyles.actionRow },
					h(
						"button",
						{
							type: "button",
							style: settingsStyles.primaryBtn,
							onClick: function () {
								setAuthOpen(true);
							}
						},
						t("settings.add")
					),
					h(
						"button",
						{
							type: "button",
							style: settingsStyles.outlineBtn,
							onClick: function () {
								setLogsOpen(true);
							}
						},
						t("settings.viewLogs")
					),
					h(
						"button",
						{
							type: "button",
							style: btnStyle(settingsStyles.outlineBtn, batchRunning || batchStarting || accounts.length === 0),
							disabled: batchRunning || batchStarting || accounts.length === 0,
							onClick: startBatch
						},
						batchRunning || batchStarting ? t("settings.batchChecking") : t("settings.batchCheckin")
					),
					h(
						"button",
						{
							type: "button",
							style: settingsStyles.linkBtn,
							onClick: function () {
								forceQuotaRef.current = true;
								loadAccounts();
							}
						},
						t("settings.refresh")
					)
				),
				notice ? h("div", { style: settingsStyles.noticeOk, role: "status" }, notice) : null,
				actionError || error
					? h(
							"div",
							{ style: settingsStyles.noticeError, role: "alert" },
							actionError || t("settings.actionFailed", { message: error })
						)
					: null,
				batchLine,
				displayPanel,
				modelsPanel,
				loading && accounts.length === 0
					? h("div", { style: settingsStyles.accountMeta }, t("settings.loading"))
					: accounts.length === 0
						? h("div", { style: settingsStyles.empty }, t("settings.empty"))
						: h("div", { style: settingsStyles.accountList }, accountNodes),
				logsOpen ? h(LogsDialog, { t: t, call: call, onClose: function () { setLogsOpen(false); } }) : null,
				authOpen
					? h(AuthDialog, {
							t: t,
							call: call,
							onClose: function () {
								setAuthOpen(false);
							},
							onAuthorized: function (value) {
								setAuthOpen(false);
								setNotice(
									value && value.duplicate
										? t("settings.accountDuplicateNotice")
										: t("settings.accountAddedNotice")
								);
								loadAccounts();
							}
						})
					: null
			);
		}

		function messageOf(record) {
			if (record && record.ok === false && record.error) {
				return typeof record.error.message === "string" ? record.error.message : String(record.error);
			}
			return null;
		}

		/**
		 * Popover surface: an opaque theme layer (so it reads the same in light and
		 * dark themes and follows custom token overrides) plus the host menu tint.
		 */
		function popoverSurface() {
			return {
				backgroundColor: "var(--dsw-alias-bg-layer-2, #ffffff)",
				backgroundImage:
					"linear-gradient(var(--dsw-specific-menu, rgba(0,0,0,0)), var(--dsw-specific-menu, rgba(0,0,0,0)))"
			};
		}

		/** Official WorkBuddy circular logo, inline SVG so no asset fetch is needed. */
		function WorkBuddyLogo(props) {
			var size = props && props.size ? props.size : 16;
			var reactId = typeof useId === "function" ? useId() : "static";
			var prefix = "wbq-" + String(reactId).replace(/[^a-zA-Z0-9_-]/g, "") + "-";
			var bgId = prefix + "bg";
			var fgId = prefix + "fg";
			var glowId = prefix + "glow";
			var clipId = prefix + "clip";
			return h(
				"svg",
				{
					viewBox: "0 0 40 40",
					width: size,
					height: size,
					fill: "none",
					"aria-hidden": "true",
					style: { display: "block", flex: "0 0 auto" }
				},
				h(
					"defs",
					null,
					h(
						"linearGradient",
						{
							id: bgId,
							x1: 20,
							y1: 0,
							x2: 20,
							y2: 40,
							gradientUnits: "userSpaceOnUse"
						},
						h("stop", { stopColor: "#0EC8A9" }),
						h("stop", { offset: 1, stopColor: "#01C886" })
					),
					h(
						"linearGradient",
						{
							id: fgId,
							x1: "14.6642",
							y1: "11.0783",
							x2: "33.3762",
							y2: "43.4885",
							gradientUnits: "userSpaceOnUse"
						},
						h("stop", { stopColor: "#FFFFFF", stopOpacity: 0.8 }),
						h("stop", { offset: "0.437689", stopColor: "#FFFFFF" })
					),
					h(
						"filter",
						{
							id: glowId,
							x: "7.47033",
							y: "19.7475",
							width: "47.742",
							height: "47.7416",
							filterUnits: "userSpaceOnUse",
							colorInterpolationFilters: "sRGB"
						},
						h("feFlood", { floodOpacity: 0, result: "BackgroundImageFix" }),
						h("feBlend", {
							mode: "normal",
							in: "SourceGraphic",
							in2: "BackgroundImageFix",
							result: "shape"
						}),
						h("feGaussianBlur", { stdDeviation: "5.50019", result: "effect1_foregroundBlur" })
					),
					h("clipPath", { id: clipId }, h("rect", { width: 40, height: 40, rx: 20 }))
				),
				h(
					"g",
					{ clipPath: "url(#" + clipId + ")" },
					h("rect", { width: 40, height: 40, rx: 20, fill: "url(#" + bgId + ")" }),
					h(
						"g",
						{ filter: "url(#" + glowId + ")" },
						h("circle", {
							cx: "31.3411",
							cy: "43.6183",
							r: "12.8704",
							fill: "#FFE355",
							fillOpacity: 0.49
						})
					),
					h("path", { d: WORKBUDDY_BIRD_PATH, fill: "url(#" + fgId + ")" }),
					h("rect", {
						x: "16.4961",
						y: "31.3344",
						width: "4.00904",
						height: "8.32646",
						rx: "2.00452",
						transform: "rotate(-30 16.4961 31.3344)",
						fill: "#FFFFFF"
					}),
					h("rect", {
						x: "27.3125",
						y: "25.0894",
						width: "4.00904",
						height: "8.32646",
						rx: "2.00452",
						transform: "rotate(-30 27.3125 25.0894)",
						fill: "#FFFFFF"
					})
				)
			);
		}

		/** Official DeepSeek whale mark, inline SVG so no asset fetch is needed. */
		function DeepSeekLogo(props) {
			var size = props && props.size ? props.size : 16;
			return h(
				"svg",
				{
					viewBox: "0 0 1391 1024",
					width: size,
					height: size,
					fill: "none",
					"aria-hidden": "true",
					style: { display: "block", flex: "0 0 auto" }
				},
				h("path", {
					d: "M1290.48631826 134.26404549c-12.13759084-6.07017626-17.37788176 5.499889-24.46849939 11.37950922-2.41647143 1.89727529-4.47944763 4.363457-6.54242381 6.63908268-17.73551954 19.34557993-38.45641692 32.05483886-65.55679893 30.53729479-39.59422976-2.27562567-73.40411731 10.43225242-103.27860851 41.34927845-6.35324862-38.12501514-27.45525808-60.8854144-59.58051983-75.49056778-16.83383047-7.58633948-33.80988755-15.17405981-45.59398314-31.67648848-8.20219449-11.75924044-10.43225242-24.84684976-14.55682396-37.74390306-2.60840831-7.77689552-5.21681664-15.74296623-13.98791754-17.07133511-9.55541849-1.51754407-13.27816535 6.63908267-17.02438651 13.46734055-14.93655518 27.8819379-20.74575252 58.60978874-20.15337181 89.71598996 1.28142029 69.99067879 30.25422243 125.75455459 87.77314691 165.39711379 6.54380466 4.55125134 8.22704962 9.10388355 6.16407344 15.74158537-3.91192206 13.65651573-8.60678085 26.93468109-12.70787809 40.59119684-2.60978915 8.72553316-6.52033037 10.62142761-15.69601764 6.82825787-31.55773616-13.46734055-58.82381906-33.38320773-82.93606151-57.47059505-40.8977435-40.40202164-77.88494578-84.97556341-123.99950592-119.87493438a545.31613447 545.31613447 0 0 0-32.8847242-22.95095532c-47.06319777-46.65999226 6.16407344-84.97418257 18.49360113-89.52681476 12.87357899-4.74180739 4.48082847-21.05368003-37.17637745-20.86450484s-79.75874677 14.41597819-128.31601433 33.38320774c-7.11133024 2.84453209-14.58167909 4.93098258-22.21496716 6.63908268-44.09991337-8.53635796-89.85821657-10.43225242-137.68087677-4.93236342-90.02391745 10.24307723-161.93534583 53.67880615-214.80636013 127.84100508-63.49382273 89.14708354-78.45523305 190.43451958-60.1273328 296.08265094 19.20473417 111.33995725 74.89680624 203.52212891 160.44127608 275.59787737 88.72040372 74.73110533 190.88467371 111.33995725 307.44006671 104.32252418 70.79570899-4.1742818 149.60581813-13.84707177 238.51539705-90.66600845 22.42899749 11.38089007 45.97233351 15.93352226 84.9990377 19.34696077 30.08714069 2.84453209 59.03646854-1.51754407 81.44199176-6.25935143 35.11340129-7.58633948 32.67069387-40.78037202 19.98629006-46.84916745-102.92235159-48.93699877-80.32765321-29.02113157-100.85937539-45.14244819 52.30210785-63.16242093 131.11221699-128.79102356 161.93534585-341.41565519 2.44132657-16.88077906 0.37835039-27.50220667 0-41.15872241-0.19055603-8.34580193 1.65838982-11.5714461 11.02463314-12.5187029 25.77201312-3.03508812 50.80941892-10.24307723 73.78384852-23.14013051 66.66975662-37.17637748 93.57958258-98.25234793 99.93421204-171.46729004 0.94863764-11.19033403-0.18917518-22.76039929-11.78409557-28.64001951M709.3939789 793.19438204c-99.72156256-80.0432-148.11312921-106.40759381-168.09941928-105.26978098-18.68277634 1.13781284-15.31628641 22.95095533-11.21518917 37.17637747 4.29165328 14.03624697 9.91029458 23.70903694 17.75761301 36.03856465 5.40737266 8.15662674 9.15359382 20.29559842-5.42808529 29.39948196-32.12664259 20.29559842-87.96232211-6.82825787-90.56934959-8.15524591-65.01136678-39.07365277-119.37783167-90.66600844-157.66854771-161.22421282-36.98582145-67.90422832-58.442707-140.73943922-61.99975296-218.50563266-0.94863764-18.77805435 4.48082847-25.41713702 22.76178014-28.8319564a220.49680515 220.49680515 0 0 1 73.0478604-1.89589444c101.80939388 15.17544065 188.49029571 61.64487685 261.13495055 135.23955021 41.46803076 41.91680402 72.8352109 91.99161563 105.17450296 140.9286144 34.35531967 51.96932523 71.34252197 101.4752304 118.40571975 142.06504638 16.61980014 14.22542217 29.87311037 25.03740581 42.58098844 33.00347652-38.29071602 4.363457-102.18636342 5.3107138-145.88307125-29.96838838m47.82127938-313.91206766c0-8.34580193 6.5451855-14.98488462 14.77085427-14.98488462q2.79758351 0.04832942 5.02626061 0.94863765a14.8661323 14.8661323 0 0 1 9.53194421 14.03624697 14.79432858 14.79432858 0 0 1-14.74737999 14.98488461 14.62862768 14.62862768 0 0 1-14.5816791-14.98488461m148.49286043 77.76619346c-9.50846991 3.98372577-19.03903327 7.39854512-28.21472053 7.77689552-14.17847357 0.75946245-29.68393518-5.12015777-38.07668571-12.32814687-13.08760932-11.19171487-22.43037833-17.45106631-26.34230037-36.98720228-1.68324496-8.34580193-0.75946245-21.24285522 0.73598816-28.64001951 3.36648992-15.93352226-0.37973123-26.17521863-11.38089007-35.46965822-8.96165695-7.58772033-20.36740213-9.67417081-32.8847242-9.67417081-4.6713845 0-8.96165695-2.08506965-12.13897168-3.79316974a12.44689918 12.44689918 0 0 1-5.40599181-17.44968548c1.30351374-2.65535691 7.6581432-9.10526439 9.15221296-10.24307722 16.99815054-9.86334601 36.60609022-6.63770183 54.71996013 0.75946245 16.81035618 7.01743307 29.49475998 19.91586719 47.82266024 38.12501511 18.68277634 22.00231767 22.04926625 28.07249393 32.67069386 44.57354179 8.41760565 12.8970533 16.07574886 26.17521863 21.29256549 41.34789759 3.19940818 9.48499561-0.92516335 17.26051028-11.94979647 22.00231767",
					fill: "#4D6BFE"
				})
			);
		}

		/** Sidebar footer capsule. `wide` is the sidebar owner prop; `call` is injected. */
		function QuotaPill(props) {
			var wide = props.wide !== false;
			var call = props.call || callHost;
			var t = translate(props);
			var provider = props.provider || "workbuddy";
			var accountId = props.accountId || "primary";
			var labelKey = props.labelKey || "label.primary";
			var accountName = props.accountLabel || (labelKey ? t(labelKey) : "WorkBuddy");
			var rootRef = useRef(null);
			var buttonRef = useRef(null);
			var popRef = useRef(null);
			var cooldownTimer = useRef(null);
			var checkTimer = useRef(null);
			var [open, setOpen] = useState(false);
			var [record, setRecord] = useState(null);
			var [justRefreshed, setJustRefreshed] = useState(false);
			var [cooling, setCooling] = useState(false);
			var [refreshing, setRefreshing] = useState(false);
			var [hovered, setHovered] = useState(false);
			var [pos, setPos] = useState(null);

			// Fetch once; resolves to whether a usable credit value came back.
			var runFetch = useCallback(
				function (force) {
					return Promise.resolve()
						.then(function () {
							return call({ force: force === true, account: accountId });
						})
						.then(function (result) {
							setRecord(result);
							var summary = result && result.ok && result.value ? result.value[provider] : null;
							return !!(summary && summary.configured !== false && !summary.error);
						})
						.catch(function (error) {
							setRecord({
								ok: false,
								error: {
									code: "transport",
									message: (error && error.message) || String(error),
									details: {}
								}
							});
							return false;
						});
				},
				[call, accountId, provider]
			);

			// Initial load + quiet poll (no UI feedback).
			useEffect(
				function () {
					runFetch(false);
					var timer = setInterval(function () {
						runFetch(false);
					}, POLL_MS);
					return function () {
						clearInterval(timer);
					};
				},
				[runFetch]
			);

			// Clear transient timers on unmount.
			useEffect(function () {
				return function () {
					if (cooldownTimer.current !== null) clearTimeout(cooldownTimer.current);
					if (checkTimer.current !== null) clearTimeout(checkTimer.current);
				};
			}, []);

			// Manual refresh: disabled while in flight, then 3s cooldown after
			// completion; brief green check only on a real successful refresh.
			var refresh = useCallback(
				function () {
					if (cooling || refreshing) return;
					setRefreshing(true);
					runFetch(true).then(function (ok) {
						setRefreshing(false);
						setCooling(true);
						if (cooldownTimer.current !== null) clearTimeout(cooldownTimer.current);
						cooldownTimer.current = setTimeout(function () {
							setCooling(false);
						}, REFRESH_COOLDOWN_MS);
						if (!ok) return;
						setJustRefreshed(true);
						if (checkTimer.current !== null) clearTimeout(checkTimer.current);
						checkTimer.current = setTimeout(function () {
							setJustRefreshed(false);
						}, REFRESH_CHECK_MS);
					});
				},
				[cooling, refreshing, runFetch]
			);

			// Outside-pointer + Escape dismissal for the portalled popover.
			useEffect(
				function () {
					if (!open) return;
					function onPointerDown(event) {
						var target = event.target;
						if (rootRef.current && rootRef.current.contains(target)) return;
						if (popRef.current && popRef.current.contains(target)) return;
						setOpen(false);
					}
					function onKey(event) {
						if (event.key === "Escape") {
							setOpen(false);
							if (buttonRef.current && typeof buttonRef.current.focus === "function") {
								buttonRef.current.focus();
							}
						}
					}
					document.addEventListener("pointerdown", onPointerDown, true);
					document.addEventListener("keydown", onKey, true);
					return function () {
						document.removeEventListener("pointerdown", onPointerDown, true);
						document.removeEventListener("keydown", onKey, true);
					};
				},
				[open]
			);

			// Popover placement: fixed coordinates from the capsule rect so sidebar
			// clipping never cuts the panel; opens upward, flips below if short.
			var place = useCallback(function () {
				if (!rootRef.current) return;
				var pillRect = rootRef.current.getBoundingClientRect();
				var left = Math.max(8, Math.min(pillRect.left, window.innerWidth - POPOVER_WIDTH - 8));
				var top = pillRect.top - 420 - 8;
				if (top < 8) top = pillRect.bottom + 8;
				setPos({ left: left, top: top });
			}, []);

			useEffect(
				function () {
					if (!open) {
						setPos(null);
						return;
					}
					place();
					window.addEventListener("resize", place);
					return function () {
						window.removeEventListener("resize", place);
					};
				},
				[open, place]
			);

			// Post-render correction pass using the measured popover size.
			useLayoutEffect(
				function () {
					if (!open || pos === null || !popRef.current || !rootRef.current) return;
					var rect = popRef.current.getBoundingClientRect();
					var pillRect = rootRef.current.getBoundingClientRect();
					var nextLeft = Math.max(8, Math.min(pos.left, window.innerWidth - rect.width - 8));
					var idealTop = pillRect.top - rect.height - 8;
					var nextTop =
						idealTop >= 8
							? idealTop
							: Math.min(pillRect.bottom + 8, Math.max(8, window.innerHeight - rect.height - 8));
					if (nextLeft !== pos.left || nextTop !== pos.top) setPos({ left: nextLeft, top: nextTop });
				},
				[open, pos, record]
			);

			var value = record && record.ok ? record.value : null;
			var wb = value && value[provider] ? value[provider] : null;
			var transportError = messageOf(record);
			var wbReady = !!(wb && wb.configured !== false && !wb.error && wb.remainingText);
			var valueText;
			if (transportError !== null) valueText = t("pill.value.error");
			else if (record === null) valueText = t("pill.value.loading");
			else if (wbReady) {
				if (provider === "deepseek") {
					var dsRaw = typeof wb.remaining === "number" ? wb.remaining : Number(wb.remainingText);
					if (Number.isFinite(dsRaw)) {
						var dsSymbol = wb.currency === "CNY" ? "¥" : wb.currency === "USD" ? "$" : wb.currency ? wb.currency + " " : "";
						valueText = dsSymbol + String(Math.round(dsRaw)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
					} else {
						valueText = String(wb.remainingText || "--").replace(/(\.\d+)$/, "");
					}
				} else {
					var rawRemaining = typeof wb.remaining === "number" ? wb.remaining : Number(wb.remainingText);
					if (Number.isFinite(rawRemaining)) {
						valueText = String(Math.round(rawRemaining)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
					} else {
						valueText = String(wb.remainingText || "--").split(".")[0];
					}
				}
			} else valueText = t("pill.value.error");
			var titleText;
			if (provider === "deepseek") {
				titleText = wbReady
					? t("deepseek.pill.tooltip", { value: wb.remainingText })
					: record === null && transportError === null
						? t("deepseek.pill.tooltipLoading")
						: t("deepseek.pill.tooltipError");
			} else {
				titleText = wbReady
					? t("pill.tooltip", { value: wb.remainingText, account: accountName })
					: record === null && transportError === null
						? t("pill.tooltipLoading", { account: accountName })
						: t("pill.tooltipError", { account: accountName });
			}

			var LogoComponent = provider === "deepseek" ? DeepSeekLogo : WorkBuddyLogo;
			var pillKids = [h(LogoComponent, { key: "logo", size: wide ? 15 : 20 })];
			if (wide) pillKids.push(h("span", { key: "value", style: styles.pillText }, valueText));

			var popoverBody;
			if (transportError !== null) {
				popoverBody = h("div", { style: styles.error }, t("error.transport", { message: transportError }));
			} else if (provider === "deepseek") {
				popoverBody = h(
					"div",
					{ style: styles.body },
					h(
						"div",
						{ style: styles.sectionHead },
						h(DeepSeekLogo, { size: 18 }),
						h("span", { style: styles.sectionTitle }, t("deepseek.section.title"))
					),
					!wb
						? h("div", { style: styles.unconfigured }, t("state.loading"))
						: wb.configured === false
							? h(
									"div",
									{ style: styles.unconfigured },
									errorText(t, wb, provider) || t("state.unconfigured")
								)
							: wb.error
								? h("div", { style: styles.error }, errorText(t, wb, provider) || t("deepseek.error.unknown"))
								: h(
										React.Fragment,
										null,
										h("div", { style: styles.big }, wb.remainingText || "--"),
										h(
											"div",
											{ style: styles.row },
											h("span", { style: styles.key }, t("deepseek.row.available")),
											h(
												"span",
												{ style: styles.value },
												wb.isAvailable ? t("deepseek.available.true") : t("deepseek.available.false")
											)
										),
										h(
											"div",
											{ style: styles.row },
											h("span", { style: styles.key }, t("deepseek.row.currency")),
											h("span", { style: styles.value }, wb.currency || "—")
										),
										h(
											"div",
											{ style: styles.row },
											h("span", { style: styles.key }, t("deepseek.row.toppedUp")),
											h("span", { style: styles.value }, wb.toppedUpText || "--")
										),
										h(
											"div",
											{ style: styles.row },
											h("span", { style: styles.key }, t("deepseek.row.granted")),
											h("span", { style: styles.value }, wb.grantedText || "--")
										)
									)
				);
			} else {
				var groups = wb && Array.isArray(wb.groups) ? wb.groups : [];
				popoverBody = h(
					"div",
					{ style: styles.body },
					h(
						"div",
						{ style: styles.sectionHead },
						h(WorkBuddyLogo, { size: 18 }),
						h("span", { style: styles.sectionTitle }, t("section.title", { account: accountName }))
					),
					!wb
						? h("div", { style: styles.unconfigured }, t("state.loading"))
						: wb.configured === false
							? h(
									"div",
									{ style: styles.unconfigured },
									errorText(t, wb, provider) || t("state.unconfigured")
								)
							: wb.error
								? h("div", { style: styles.error }, errorText(t, wb, provider) || t("error.unknown"))
								: h(
										React.Fragment,
										null,
										h("div", { style: styles.big }, wb.remainingText || "--"),
										h(
											"div",
											{ style: styles.row },
											h("span", { style: styles.key }, t("row.total")),
											h("span", { style: styles.value }, wb.totalText || "--")
										),
										h(
											"div",
											{ style: styles.row },
											h("span", { style: styles.key }, t("row.used")),
											h("span", { style: styles.value }, wb.usedText || "--")
										),
										h(
											"div",
											{ style: styles.row },
											h("span", { style: styles.key }, t("row.plan")),
											h("span", { style: styles.value }, wb.plan || "—")
										),
										h(
											"div",
											{ style: styles.row },
											h("span", { style: styles.key }, t("row.account")),
											h("span", { style: styles.value }, wb.paid ? t("account.paid") : t("account.free"))
										),
										groups.length > 0
											? h(
													"div",
													{ style: styles.groups },
													h("div", { style: styles.groupsTitle }, t("groups.title")),
													groups.map(function (group, index) {
														return h(
															"div",
															{
																key: group.kind || group.name || index,
																style: styles.groupRow
															},
															h("span", { style: styles.key }, group.name || group.kind || "—"),
															h(
																"span",
																{ style: styles.groupValue },
																t("groups.value", {
																	remain: group.remainText || "--",
																	total: group.totalText || "--"
																})
															)
														);
													})
												)
											: null
									)
				);
			}

			var refreshDisabled = cooling || refreshing;
			var popoverNode = open && pos
				? h(
						"div",
						{
							ref: popRef,
							style: Object.assign({}, styles.popover, popoverSurface(), {
								left: pos.left,
								top: pos.top
							}),
							role: "dialog",
							"aria-label":
								provider === "deepseek"
									? t("deepseek.popover.title")
									: t("popover.title", { account: accountName })
						},
						h(
							"div",
							{ style: styles.head },
							h(
								"span",
								{ style: styles.title },
								provider === "deepseek"
									? t("deepseek.popover.title")
									: t("popover.title", { account: accountName })
							),
							h(
								"div",
								{ style: styles.headRight },
								h(
									"span",
									{ style: styles.srOnly, role: "status", "aria-live": "polite" },
									justRefreshed ? t("refresh.done") : ""
								),
								justRefreshed
									? h(
											"span",
											{ style: styles.check, role: "img", "aria-label": t("refresh.done") },
											h(
												"svg",
												{
													viewBox: "0 0 24 24",
													width: 13,
													height: 13,
													fill: "none",
													"aria-hidden": "true"
												},
												h("path", {
													d: "M4 12.5l5 5L20 6.5",
													stroke: "var(--dsw-alias-state-success-primary, #2f9e44)",
													strokeWidth: 3,
													strokeLinecap: "round",
													strokeLinejoin: "round"
												})
											)
										)
									: null,
								h(
									"button",
									{
										type: "button",
										style: Object.assign(
											{},
											styles.refresh,
											refreshDisabled ? styles.refreshDisabled : null
										),
										onClick: refresh,
										disabled: refreshDisabled,
										"aria-busy": refreshing || undefined,
										title: t("refresh.tooltip")
									},
									refreshing ? t("refresh.refreshing") : t("refresh.label")
								)
							)
						),
						popoverBody,
						value && value.fetchedAt
							? h(
									"div",
									{ style: styles.meta },
									h(
										"span",
										null,
										t("meta.updated", {
											time: new Date(value.fetchedAt).toLocaleTimeString([], {
												hour: "2-digit",
												minute: "2-digit",
												second: "2-digit",
												hour12: false
											})
										})
									),
									h("span", null, t("meta.auto"))
								)
							: null
					)
				: null;

			return h(
				"div",
				{ ref: rootRef, style: styles.root },
				h(
					"button",
					{
						ref: buttonRef,
						type: "button",
						style: Object.assign(
							{},
							styles.pillBase,
							wide ? styles.pillWide : styles.pillRail,
							hovered ? styles.pillHover : null
						),
						title: titleText,
						"aria-label": titleText,
						"aria-haspopup": "dialog",
						"aria-expanded": open,
						onPointerEnter: function (event) {
							if (!event || event.pointerType === "mouse" || event.pointerType === "pen") {
								setHovered(true);
							}
						},
						onPointerLeave: function () {
							setHovered(false);
						},
						onFocus: function () {
							setHovered(true);
						},
						onBlur: function () {
							setHovered(false);
						},
						onClick: function () {
							var next = !open;
							setOpen(next);
							if (next) runFetch(true);
						}
					},
					pillKids
				),
				popoverNode !== null ? createPortal(popoverNode, document.body) : null
			);
		}

		/**
		 * Client plugin body: register dictionaries and the capsule into the
		 * sidebar footer once that slot is declared (ui-sidebar).
		 */
		function registerPill(ctx, id, label, order, accountId, labelKey, provider, pillKey, accountLabel) {
			return ctx.slots.register(
				{
					name: "sidebar.footer.action",
					id: id,
					label: label,
					order: order,
					locale: NS,
					inject: function () {
						return {
							call: callHost,
							pillKey: pillKey || accountId,
							provider: provider || "workbuddy"
						};
					}
				},
				function WorkBuddyQuotaPillEntry(props) {
					var display = useDisplayState();
					if (!isPillVisible(display, props.pillKey, props.provider)) return null;
					return h(
						QuotaPill,
						Object.assign({}, props, {
							accountId: accountId,
							labelKey: labelKey,
							accountLabel: accountLabel || null,
							provider: provider || "workbuddy"
						})
					);
				}
			);
		}

		function apply(ctx) {
			ctx.effect(function () {
				return ctx.locale.register(NS, { zh: zh, en: en });
			}, "workbuddy-quota: dictionaries");
			ctx.slots.inject("settings.section", function () {
				return ctx.slots.register(
					{
						name: "settings.section",
						id: "workbuddy",
						order: 20,
						label: function () {
							return "dsh-workbuddy";
						},
						locale: NS,
						inject: function () {
							return {
								call: callHost,
								t:
									ctx.locale && typeof ctx.locale.bind === "function"
										? ctx.locale.bind(NS)
										: undefined
							};
						}
					},
					WorkBuddySettingsPage
				);
			});
			ctx.slots.inject("settings.section.icon", function () {
				return ctx.slots.register(
					{
						name: "settings.section.icon",
						id: "workbuddy",
						order: 20,
						locale: NS
					},
					function WorkBuddySettingsIcon(props) {
						return h(WorkBuddyLogo, { size: props && props.size ? props.size : 16 });
					}
				);
			});
			ctx.effect(function () {
				refreshDisplayState();
				var timer = setInterval(function () {
					refreshDisplayState();
				}, 30000);
				if (timer && typeof timer.unref === "function") timer.unref();
				return function () {
					clearInterval(timer);
				};
			}, "workbuddy-quota: display settings");
			ctx.slots.inject("sidebar.footer.action", function () {
				var disposers = [];
				var stopped = false;
				function disposeAll() {
					var current = disposers;
					disposers = [];
					current.forEach(function (dispose) {
						if (typeof dispose === "function") dispose();
					});
				}
				function renderPills(accounts) {
					if (stopped) return;
					disposeAll();
					var list = Array.isArray(accounts) ? accounts : [];
					list.forEach(function (account, index) {
						if (!account || typeof account.id !== "string") return;
						var label = account.label || account.nickname || "WorkBuddy";
						disposers.push(
							registerPill(
								ctx,
								"workbuddy-quota-" + account.id,
								label,
								100 + index,
								account.id,
								null,
								"workbuddy",
								account.id,
								label
							)
						);
					});
					disposers.push(
						registerPill(ctx, "deepseek-balance", "DeepSeek", 190, "deepseek", "label.deepseek", "deepseek", "deepseek", null)
					);
				}
				var offAccounts = subscribeAccounts(function (accounts) {
					renderPills(accounts);
				});
				refreshAccountsBrief().then(function (accounts) {
					if (!accounts && !accountsState.loaded && !stopped) {
						renderPills([
							{ id: "primary", label: "WorkBuddy" },
							{ id: "secondary", label: "WorkBuddy 2" }
						]);
					}
				});
				var poll = setInterval(function () {
					refreshAccountsBrief();
				}, 15000);
				if (poll && typeof poll.unref === "function") poll.unref();
				return function () {
					stopped = true;
					offAccounts();
					clearInterval(poll);
					disposeAll();
				};
			});
		}

		exports.inject = inject;
		exports.apply = apply;
		return module.exports;
	}
});
