#!/usr/bin/env bash
# 首次安装：只准备代码、运行用户和服务文件；账号初始化后再开放 Nginx 路由。
set -euo pipefail
release_id=${1:?release id required}
[[ "$release_id" =~ ^[0-9]{8}-[0-9]{6}$ ]] || exit 20
[[ $(id -u) == 0 && $(hostname) == VM-0-2-ubuntu && ${SUDO_USER:-} == ubuntu ]] || exit 21
app=/opt/web-stock-dashboard
stage=/opt/.web-stock-dashboard-${release_id}
backup=/www/backups/stock-dashboard-release-${release_id}
archive=/tmp/stock-dashboard-${release_id}.tar.gz
site=/www/server/panel/vhost/nginx/118.89.62.149.conf
extension=/www/server/panel/vhost/nginx/extension/118.89.62.149
[[ -d /www/wwwroot/myweb && -f "$site" && -d "$extension" && -f "$archive" ]] || exit 22
for target in "$app" "$stage" "$backup" /var/lib/stock-dashboard "$extension/stock-dashboard.conf" /etc/systemd/system/stock-dashboard.service /etc/systemd/system/stock-dashboard-backup.service /etc/systemd/system/stock-dashboard-backup.timer; do
  [[ ! -e "$target" ]] || { printf 'Target already exists: %s\n' "$target"; exit 23; }
done
! getent passwd stockdashboard >/dev/null || exit 24
! ss -lntH 'sport = :8765' | grep -q . || exit 25
/www/server/nginx/sbin/nginx -t
install -d -m 0700 "$backup"
install -m 0600 "$site" "$backup/nginx-main.conf"
cp -a "$extension" "$backup/nginx-extension-before"
printf 'First release: app, database, stock route and units absent before installation.\n' > "$backup/before-state.txt"
curl -fsS --max-time 12 https://zenglei.site/ -o "$backup/home-before.html"
sha256sum "$backup/home-before.html" > "$backup/home-before.sha256"
curl -sS --max-time 12 -o /dev/null -w 'filemanager-before=%{http_code}\n' 'https://zenglei.site/filemanager/api.php?action=list'
curl -fsS --max-time 8 http://127.0.0.1:8080/v1/health
printf '\n'
tar -tzf "$archive" | python3 -c 'import pathlib,sys; names=sys.stdin.read().splitlines(); assert names; assert all(not pathlib.PurePosixPath(n).is_absolute() and ".." not in pathlib.PurePosixPath(n).parts for n in names)'
install -d -m 0755 "$stage"
tar -xzf "$archive" --no-same-owner -C "$stage"
cd "$stage"
sha256sum -c runtime.sha256
[[ -f public/index.html && -f server/app.py && -f requirements.lock ]]
find "$stage" -type d -exec chmod 0755 {} +
find "$stage" -type f -exec chmod 0644 {} +
chown -R root:root "$stage"
mv "$stage" "$app"
useradd --system --home-dir /var/lib/stock-dashboard --no-create-home --shell /usr/sbin/nologin stockdashboard
install -d -m 0700 -o stockdashboard -g stockdashboard /var/lib/stock-dashboard /www/backups/stock-dashboard
wheel_dir=/tmp/stock-dashboard-wheels-${release_id}
if ! python3 -m venv "$app/.venv"; then
  # 某些 Ubuntu 精简镜像缺少 ensurepip，项目内安装 pip，避免升级系统 Python。
  python3 -m venv --without-pip "$app/.venv"
  if [[ -d "$wheel_dir" ]]; then
    pip_wheels=("$wheel_dir"/pip-*.whl)
    [[ ${#pip_wheels[@]} == 1 && -f ${pip_wheels[0]} ]]
    PYTHONPATH=${pip_wheels[0]} "$app/.venv/bin/python" -m pip install --no-index --find-links "$wheel_dir" pip
  else
    curl -fsS --connect-timeout 10 --max-time 60 https://bootstrap.pypa.io/get-pip.py -o "/tmp/stock-dashboard-get-pip-${release_id}.py"
    "$app/.venv/bin/python" "/tmp/stock-dashboard-get-pip-${release_id}.py" --disable-pip-version-check --timeout 30 --retries 1
  fi
fi
if [[ -d "$wheel_dir" ]]; then
  "$app/.venv/bin/python" -m pip install --no-index --find-links "$wheel_dir" -r "$app/requirements.lock"
else
  "$app/.venv/bin/python" -m pip install --disable-pip-version-check --timeout 30 --retries 1 -r "$app/requirements.lock"
fi
"$app/.venv/bin/python" -m pip check
python3 -m compileall -q "$app/server" "$app/manage.py"
install -m 0644 "$app/deploy/stock-dashboard.service" /etc/systemd/system/stock-dashboard.service
install -m 0644 "$app/deploy/stock-dashboard-backup.service" /etc/systemd/system/stock-dashboard-backup.service
install -m 0644 "$app/deploy/stock-dashboard-backup.timer" /etc/systemd/system/stock-dashboard-backup.timer
systemd-analyze verify /etc/systemd/system/stock-dashboard.service /etc/systemd/system/stock-dashboard-backup.service /etc/systemd/system/stock-dashboard-backup.timer
systemctl daemon-reload
printf 'INSTALL_READY release=%s app=%s backup=%s; no public stock route enabled yet.\n' "$release_id" "$app" "$backup"
