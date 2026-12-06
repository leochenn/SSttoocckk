# Web Stock Dashboard

独立的个人投资看板：静态 HTML/CSS/ES modules + Flask API + Waitress + SQLite。无前端构建依赖，不引用、修改或连接浏览器插件代码。

正式入口：https://zenglei.site/stock/dashboard 。已于 2026-12-05 发布，生产环境与本机虚构数据预览互相独立。生产维护、备份及回滚信息见 [DEPLOYMENT.md](DEPLOYMENT.md)。

## 功能

- 单用户密码登录，多台设备各自保留可撤销的长期会话；默认有效期一年，活跃使用按天续期。浏览器清除 Cookie、主动退出、密码重置或会话撤销后需要重新登录。
- 账户、持仓数量、总成本、可用现金、未成交买单冻结金额、自选证券与年初基准价。
- 总资产、持仓浮动盈亏、上期/年度基准变化、仓位、调整后净资产、投资笔记。
- 固定上游行情代理；页面可见时每 15 秒取行情，上游缓存 10 秒；不将行情视为实时交易数据。
- 主动更新上期基准，按北京时间日期保存历史快照，生成持仓变化和盘后总结；历史数据不自动裁剪。
- JSON 全量导出恢复，兼容原插件带明确市场代码的 JSON 备份；不自动读取插件或本地真实资产文件。
- 电脑与手机适配；长表格在容器内横向滚动。

数据以服务器为准。每次打开或点击“重新加载”读取最新组合，编辑后明确点击“保存修改”。无 WebSocket，无多端后台数据同步，无离线写入队列。一个整数版本号仅用于阻止旧页面意外覆盖已有新数据，冲突时导出当前修改再重新加载。

## 本地运行（Windows PowerShell）

```powershell
cd E:\caohuawork\workspace-git\SSttoocckk\chrome\web-stock-dashboard
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock
.\.venv\Scripts\python.exe manage.py init-user
.\.venv\Scripts\python.exe manage.py serve --local
```

访问 `http://127.0.0.1:8765/stock/dashboard`。本地数据库默认在忽略的 `data/dashboard.db`。`--local` 仅允许在本机 HTTP 调试时使用，正式环境必须使用 HTTPS 和 Secure Cookie。

初始化/重设账号通过终端交互输入密码，不将密码放进命令参数或仓库。运行 `init-user` 会撤销所有旧会话。只撤销设备会话可运行 `python manage.py revoke-sessions`。

## 工程划分

```text
public/                  页面入口与静态资源
  assets/api.js          同源 HTTP 客户端
  assets/model.js        纯计算和展示格式
  assets/app.js          页面状态、渲染、用户操作
server/domain.py         数据校验、资产计算、快照格式、总结
server/repository.py     SQLite 事务与版本检查
server/quotes.py         固定上游、短缓存、有界行情请求
server/app.py            HTTP、鉴权、CSRF、错误与资源响应
manage.py                账号初始化、运行、备份、会话撤销
deploy/                  Nginx 片段和 systemd 模板
tests/                   API 回归测试与计算测试
```

组合与设置保存为受校验的 JSON，历史快照按日期独立存表。结算事务同时更新组合基准与快照，避免部分写入。登录凭证使用 scrypt 密码哈希；随机设备令牌只保留 SHA-256 哈希。Cookie 使用 HttpOnly、Secure、SameSite=Strict 和 `/stock` 路径。写接口要求固定 Origin、JSON 和自定义请求头。

## 使用口径

- 总资产 = 持仓市值 + 可用现金 + 未成交买单冻结；最终合计 = 总资产 − 调整项目合计，正数调整表示扣减，负数表示增加。
- 持仓浮动盈亏 = 市值 − 总成本金额。年度变化、上期变化是相对手工基准的资产差额，出入金也会影响结果；不是已实现收益或剔除现金流后的收益率。
- 行情缺失时相关资产显示 `—`，服务器拒绝结算及总结，避免按零价格污染历史。
- 基准更新是人工操作，不会每天自动结算。当日重复结算覆盖当日快照，保留当日第一次结算前的上期基准用于总结。
- 总结通过持仓数量变化推断增减，不是成交账本。没有早于今天的快照时明确提示不能比较。
- 导入为组合和历史快照整体替换，先导出备份；导入校验失败不写入。旧快照缺少价格/现金等字段时保留现有字段，不虚构历史数据。
- 旧版仅六位证券代码且无市场字段时拒绝猜测（同号跨市场存在歧义），请补充 `market` 或完整 `symbol`。

## 验证

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
npm test
node --check public/assets/app.js
```

UI 验证可运行 `.\.venv\Scripts\python.exe tests/preview.py`。它仅绑定本机，使用临时数据库、虚构数据和模拟行情；预览账号 `preview`，密码 `local-preview-only`，只用于测试，不得用于正式部署。

自托管步骤和当前服务器评估见 [DEPLOYMENT.md](DEPLOYMENT.md)。

## 原版界面复刻

视觉依据为原插件 `InvestorDashboard/dashboard.html` 和最终实际生效的表格主题，采用同尺寸浏览器截图逐项对照。保留灰白背景、2px 圆角、原字体、五列概览、标签顺序、七列持仓表、独立现金与冻结表、账户合计、三组计算、五档双向网格、汇总与调整明细、备注和确认/总结弹窗。

前端 `views.js` 只负责纯模板，`model.js` 负责计算，`api.js` 负责 HTTP，`app.js` 负责页面状态和用户操作；样式仅保留一套有效主题，没有旧主题覆盖链。未复制原插件业务脚本。

与原版有意保留的差异：不显示插件提醒和 popup 勾选列；保存、历史快照、重新加载和退出位于备注后的状态区；登录页沿用相同表格主题。点击证券名称可编辑成本并查看浮动盈亏。基准、持仓数量和账户名直接行内编辑，现金、冻结金额及年初价修改时立即更新相应数值，之后点击保存写入服务器。

视觉验收见 [design-qa.md](design-qa.md)。测试参考服务仅在本机使用：`python tests/reference_server.py <原插件绝对目录>`。它只读提供原文件，并在测试 HTTP 响应中替换行情地址以提供固定的虚构行情；不修改原文件。`tests/visual-fixture.json` 可同时导入参考页和新版作等数据对比，不包含真实投资数据。
