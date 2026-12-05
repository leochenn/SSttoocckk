# Leo 腾讯云服务器资料

资料整理于 2026-12-05，供连接和定位配置使用。不是固定部署模板；目标域名、运行实例、路径及权限仍需结合本次任务核验。若现场与记录不符，先查明差异，不按旧记录强行操作。

## 连接参数

| 项目 | 已知值 |
|---|---|
| SSH 主机 / 端口 | `118.89.62.149` / `22` |
| SSH 用户 | `ubuntu` |
| 预期主机名 | `VM-0-2-ubuntu` |
| 私钥位置 | `C:\Users\Administrator\.ssh\leo-tencent-cloud-ssh.pem` |

本机已建立主机密钥信任记录，保留校验；写入前核对远程身份。非交互连接可用 `BatchMode=yes` 和合理超时。私钥路径仅传给 SSH 客户端。

## 进一步资料入口

```text
E:\leo-github\chmw-channel-integration-agent-showcase\doc\server-doc
```

按需读取 `腾讯云服务器访问说明.md`、`服务器系统配置信息.md`、`服务器首页维护说明.md`、`文件管理器项目维护说明.md`。不读取同目录 `pwd.txt` 或私钥正文；资料不可访问时，可在已授权范围内只读调查，不臆造配置。

## 已知 Web 环境

| 项目 | 已知位置或情况 |
|---|---|
| 默认发布域名 | `zenglei.site`，默认使用 HTTPS；用户另有指定时遵从用户要求 |
| 其他既有域名 | `leochen3155.site` 及相应 `www` 域名，仅供识别现有配置 |
| 现有站点根目录 | `/www/wwwroot/myweb` |
| 已用备份目录 | `/www/backups`，不在公开站点根目录下 |
| 宝塔站点配置 | `/www/server/panel/vhost/nginx/118.89.62.149.conf` |
| 站点扩展配置目录 | `/www/server/panel/vhost/nginx/extension/118.89.62.149/` |
| 已知运行中的 Nginx | `/www/server/nginx/sbin/nginx` |
| 对应主配置 | `/www/server/nginx/conf/nginx.conf` |

多个域名共用站点配置。新项目默认使用 `zenglei.site`，具体访问路径按项目选择；更新已有项目时保留其已确定入口，除非用户要求迁移。部署目录由项目需要决定，部署前核验实际路由、证书覆盖及已有路径占用。

这里由宝塔 Nginx 提供服务；不要误用 `/usr/sbin/nginx` 或未经核实的 `systemctl reload nginx` 管理该站点。操作实际运行实例，配置检查通过后再平滑重载；独立项目路由与共享配置的授权边界见主指引。

## 已知保护对象与检查线索

除本次明确授权的目标外，保护现有首页、其他站点和服务，特别留意：

- 文件管理器入口 `/filemanager/`、目录 `/www/wwwroot/myweb/filemanager/`，以及私有目录 `/www/wwwroot/myweb/.filemanager-private/`；其中 `files/`、`texts/`、`markdown/`、`file-shares/` 等为业务数据。
- ntfy Docker 服务，健康检查入口 `http://127.0.0.1:8080/v1/health`。
- 宝塔、PHP、其他应用进程及扩展配置；上述清单并不完整，项目专属服务和数据位置以对应项目说明及现场为准。

按本次影响范围选择检查，不要求每次遍历。既往观察：主站 HTTPS 首页为 `200`，未登录的 `/filemanager/api.php?action=list` 为 `401`，ntfy 健康结果为 `{"healthy":true}`。这些仅是基线线索，不能代替当次核验或要求所有入口都返回 `200`。
