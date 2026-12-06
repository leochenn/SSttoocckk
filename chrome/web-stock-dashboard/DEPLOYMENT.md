# 投资看板生产部署记录

状态：已上线。日期：2026-12-05（Asia/Shanghai）。首次发布标识：`20261205-223527`；当前更新标识：`20261206-amount-display`。

## 正式入口与目录

| 项目 | 已验证配置 |
|---|---|
| URL | https://zenglei.site/stock/dashboard |
| 登录名 | leo（密码由用户指定，本文不记录） |
| 应用目录 | /opt/web-stock-dashboard |
| 数据库 | /var/lib/stock-dashboard/dashboard.db |
| 数据备份 | /www/backups/stock-dashboard |
| 发布及配置备份 | /www/backups/stock-dashboard-release-20261205-223527 |
| Nginx 路由文件 | /www/server/panel/vhost/nginx/extension/118.89.62.149/stock-dashboard.conf |
| 应用服务 | stock-dashboard.service |
| 备份任务 | stock-dashboard-backup.service / stock-dashboard-backup.timer |
| API 监听 | 127.0.0.1:8765，仅回环地址 |
| 服务用户 | stockdashboard，系统账号，无交互登录 shell |

现有站点同时绑定多个域名，本次新增路由只允许 zenglei.site 的 /stock/。未更改 DNS、TLS 证书、防火墙或其他站点路由。宝塔 Nginx 已通过检查并平滑重载。

正式数据库初始化为空账户，没有导入虚构数据或自动读取插件。本次浏览器通过一条临时备注验证保存和重新读取，随后恢复空备注；数据版本因此为 2。用户可通过“导入数据”手动迁移原插件 JSON。

## 运行与认证

- Python 3.12.3，Flask + Waitress，生产依赖按 requirements.lock 安装。
- 服务器缺少 ensurepip。为避免连带升级系统 Python，使用项目内无 pip 虚拟环境，再从本机准备的 Linux wheels 离线安装。
- pip 使用本机 Python 官方安装自带的 25.1.1 wheel；业务依赖由包索引下载，唯一平台扩展为 CPython 3.12 / manylinux x86_64 的 MarkupSafe。
- 密码在终端隐藏输入，数据库保存 scrypt 哈希，未放在源码、命令参数、发布包或本文中。
- 默认账号初始化仍要求至少 12 位密码；本次按用户明确选择使用 --allow-short-password。以后重设账号可默认使用更强密码。
- Cookie 为 Secure、HttpOnly、SameSite=Strict、Path=/stock，有效期一年，活跃使用按天续期。退出只撤销当前设备会话。
- systemd 已配置开机启动、故障重启、专用运行用户、只读代码及限定数据目录写权限。

## 数据备份与恢复

每天北京时间 03:30 执行备份，附带最多 60 秒随机延迟；错过时会补执行。当前保留全部备份，未安排自动删除历史备份。

已手动成功执行两次。使用 SQLite Backup API 生成独立 .db 文件，并验证 integrity_check。另复制最新备份到临时目录，完成恢复后的查询与事务写入验证；没有用恢复副本覆盖生产数据库。

- 数据与备份目录：0700，stockdashboard 所有。
- 数据库与备份文件：0600。
- 发布配置备份目录：0700，root 所有。
- 源码和虚拟环境：root 所有，运行用户只读。
- 备份包含私有业务数据和认证哈希，不得放入公开 Web 根目录。
- SQLite 只读连接可能使用 WAL/SHM 锁文件，备份服务允许访问数据目录，但通过 mode=ro 打开源数据库。

查看状态：

```sh
sudo systemctl status stock-dashboard.service --no-pager
sudo systemctl list-timers stock-dashboard-backup.timer --no-pager
sudo journalctl -u stock-dashboard.service -u stock-dashboard-backup.service -n 30 --no-pager
```

立即备份：

```sh
sudo systemctl start stock-dashboard-backup.service
```

重设账号（交互输入）：

```sh
sudo -u stockdashboard env STOCK_DATABASE=/var/lib/stock-dashboard/dashboard.db /opt/web-stock-dashboard/.venv/bin/python /opt/web-stock-dashboard/manage.py init-user
```

此操作会撤销所有旧设备会话。不应把密码写进命令行。

## 发布与校验

运行包共 20 个文件，不含测试、预览账号、数据、私钥、.codex、.venv 或缓存。上传包与服务端 SHA-256 相符；安装后再次逐文件校验，全部通过。

- 代码包 SHA-256：d3f85dcee47d3aef1e4c53f4bfc749e70faf55f342c3bb033764be5a7e975fef
- wheels 包 SHA-256：6b6fc5b71e16abf216d8df81b41c591afac4e6599f01373663c40b7ef836b72d
- 服务端校验清单：/opt/web-stock-dashboard/runtime.sha256
- 私有发布备份保留 release-code.tar.gz、runtime.sha256、原 Nginx 主配置与扩展配置、首页基线及新路由副本。
- 本机 SSH 私钥的过宽 CodexSandboxUsers 读取授权已移除；未读取、复制、转换或上传私钥内容。

## 线上验收结果

- 未登录看板返回 302 到登录页，未登录组合 API 返回 401。
- 正式账号 HTTPS 登录成功，Cookie 标志及一年有效期通过检查。
- 浏览器保存后，新页面读取到相同数据；恢复空备注后重新加载仍保持登录。
- 通过两个独立 CookieJar 模拟两台设备，均可读取服务器数据；退出第一台不影响第二台。测试会话已退出。
- 真实行情通过已认证 HTTPS API 获取有效价格。
- 总结、历史快照读取与导出接口正常。
- JS/CSS 返回 200 且 MIME 正确；CSP、nosniff、no-store、HSTS 正常。
- 浏览器错误日志没有应用错误。
- 应用和备份 timer 均为 enabled / active。
- 主站保持 200，首页 SHA-256 与发布前一致；filemanager 未登录 API 保持 401；ntfy 健康检查保持 healthy=true。
- 本地 12 项 Python 回归（含备份恢复）和 7 项 Node 回归通过。
- 原插件目录没有变更。

systemd-analyze verify 曾提示服务器既有 tat_agent.service 使用旧 /var/run PIDFile 路径，这是已有单元的提示，本次未修改该服务。

## 临时文件清理

本次 /tmp 下的代码包、依赖包、wheels 解压目录、安装/激活/备份验证脚本，以及未完成的 get-pip 下载均已移除。正式代码、数据库、发布备份和数据库备份保留。

本地递归清理被自动安全检查拦截，已改为将临时发布包和 wheelhouse 可恢复地移至 C:/Users/Administrator/AppData/Local/Temp/stock-dashboard-release-artifacts-20261205-223527，未删除这些本地副本。私有服务器备份中仍保留可追溯的代码包。

## 更新与回滚

deploy/install-first-release.sh 和 deploy/activate-first-release.sh 仅用于首次发布，检测到已有应用或服务会拒绝执行，不能直接拿来覆盖更新。

后续更新先备份数据库、代码和将修改的配置；新版本在独立暂存目录校验后替换代码。数据库保持在 /var/lib/stock-dashboard，不得用发布包覆盖。创建虚拟环境时注意路径，不能移动已生成脚本 shebang 指向旧路径的虚拟环境。

本次首次发布的回滚只需撤下新增 stock-dashboard.conf、用宝塔 Nginx 绝对路径检查后重载，并停止/禁用新看板服务与备份 timer。保留数据库和备份；数据库回退必须另行明确授权。不要恢复整个旧扩展目录去覆盖发布后其他站点的正常改动。

Nginx 只使用 /www/server/nginx/sbin/nginx 检查与重载，不使用系统 /usr/sbin/nginx 或 systemctl reload nginx。

实际发布已经完成，不需要再次执行本文件中的首次安装流程。

## 2026-12-05 概览默认隐藏更新

仅更新 `/opt/web-stock-dashboard/public/assets/app.js` 和 `/opt/web-stock-dashboard/public/index.html`：首次打开看板时概览数值默认遮罩，按钮初始文案为“显示”。未修改数据库、依赖、Nginx 或服务配置；静态文件替换后无需重启服务。

替换前确认线上两文件哈希与仓库原版一致。旧文件备份在 `/www/backups/stock-dashboard-release-20261205-overview-default-hidden/`，目录权限 0700；如需回滚，将其中的 `app.js` 和 `index.html` 分别恢复到上述原路径，核对备份哈希后再检查公网资源。数据库无需回退。

更新后两个文件的 SHA-256 分别为 `71604750a9073efdb134ff5b347f3c054ea84e8e1ef5868cc8da6c059f2d5903` 和 `10e9bf88da5203938419b09f426215c847d542eaab6b0e7d1960132f0fc717b2`。公网 `app.js` 与部署文件哈希相同，包含 `private: true`；未登录看板跳转登录页，登录页 200，未登录 API 401，主站首页 200，应用服务 active。本地 7 项 Node 测试、`node --check` 与 `git diff --check` 通过。未使用生产账号登录进行页面内交互检查。

## 2026-12-06 金额显示与调整规则更新

发布标识：`20261206-amount-display`。本次更新 `/opt/web-stock-dashboard/public/assets/` 中的 `app.js`、`views.js`、`model.js`、`style.css`，以及 `/opt/web-stock-dashboard/server/domain.py`。当前合计显示并双击复制无分隔符整数；最终合计改为合计金额减调整项目合计；汇总页三项金额在隐私模式下逐项悬停显示。新快照使用同一扣减规则。现有历史快照和组合数据没有重写。

替换前确认线上五个文件与仓库基线 SHA-256 一致。旧文件和 `old.sha256`、`new.sha256` 保存在 `/www/backups/stock-dashboard-release-20261206-amount-display/`，目录权限 0700；两份清单均已逐文件校验。回滚时以旧文件覆盖对应路径并重启 `stock-dashboard.service`，无需回退数据库。发布时只重启该项目服务，未修改依赖、Nginx 或其他服务。

本地 8 项 Node 测试、12 项 Python 测试、`node --check` 与 `git diff --check` 通过。本地虚构数据页面验证了双击复制、隐私遮罩和逐项悬停显示，正数 50 的调整使最终合计由 120,000.00 变为 119,950.00。线上四个前端资源与发布包 SHA-256 一致，部署目录五个文件与 `new.sha256` 一致，应用服务 active；未登录看板 302、登录页 200、未登录 API 401、主站首页 200。未使用生产账号登录做页面内交互。
