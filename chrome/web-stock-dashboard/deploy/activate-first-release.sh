#!/usr/bin/env bash
set -euo pipefail
release_id=${1:?release id required}
[[ "$release_id" =~ ^[0-9]{8}-[0-9]{6}$ ]] || exit 20
[[ $(id -u) == 0 && $(hostname) == VM-0-2-ubuntu && ${SUDO_USER:-} == ubuntu ]] || exit 21
app=/opt/web-stock-dashboard
backup=/www/backups/stock-dashboard-release-${release_id}
extension=/www/server/panel/vhost/nginx/extension/118.89.62.149
conf=$extension/stock-dashboard.conf
pending=$extension/.stock-dashboard-${release_id}.pending
[[ -d "$backup" && ! -e "$conf" && ! -e "$pending" ]] || exit 22
sudo -u stockdashboard env STOCK_DATABASE=/var/lib/stock-dashboard/dashboard.db "$app/.venv/bin/python" -c 'import os,sqlite3; db=sqlite3.connect(os.environ["STOCK_DATABASE"]); assert db.execute("select count(*) from credentials").fetchone()[0] == 1; db.close()'
systemctl enable --now stock-dashboard.service
for attempt in {1..15}; do
  if curl -fsS --max-time 3 http://127.0.0.1:8765/stock/api/session | grep -q '"configured":true'; then break; fi
  sleep 1
done
curl -fsS --max-time 5 http://127.0.0.1:8765/stock/api/session | grep -q '"configured":true'
install -m 0644 "$app/deploy/nginx-stock.conf" "$pending"
mv "$pending" "$conf"
rollback_route() {
  if [[ -f "$conf" ]]; then mv "$conf" "$backup/stock-dashboard-disabled.conf"; fi
  /www/server/nginx/sbin/nginx -t && /www/server/nginx/sbin/nginx -s reload
  systemctl disable --now stock-dashboard.service
  printf 'New stock route rolled back; database retained.\n' >&2
}
if ! /www/server/nginx/sbin/nginx -t; then rollback_route; exit 30; fi
if ! /www/server/nginx/sbin/nginx -s reload; then rollback_route; exit 31; fi
sleep 1
status=$(curl -sS --max-time 12 -o /dev/null -w '%{http_code}' https://zenglei.site/stock/dashboard)
api_status=$(curl -sS --max-time 12 -o /dev/null -w '%{http_code}' https://zenglei.site/stock/api/portfolio)
home_status=$(curl -sS --max-time 12 -o /dev/null -w '%{http_code}' https://zenglei.site/)
file_status=$(curl -sS --max-time 12 -o /dev/null -w '%{http_code}' 'https://zenglei.site/filemanager/api.php?action=list')
if [[ "$status" != 302 || "$api_status" != 401 || "$home_status" != 200 || "$file_status" != 401 ]]; then rollback_route; exit 32; fi
curl -fsS --max-time 12 https://zenglei.site/ | sha256sum | cut -d' ' -f1 > "$backup/home-after.hash"
[[ $(cut -d' ' -f1 "$backup/home-before.sha256") == $(cat "$backup/home-after.hash") ]] || { rollback_route; exit 33; }
curl -fsS --max-time 8 http://127.0.0.1:8080/v1/health | grep -q '"healthy":true' || { rollback_route; exit 34; }
systemctl start stock-dashboard-backup.service
systemctl enable --now stock-dashboard-backup.timer
systemctl is-active stock-dashboard.service stock-dashboard-backup.timer
systemctl list-timers stock-dashboard-backup.timer --no-pager
printf 'ACTIVATED release=%s dashboard=%s api=%s home=%s filemanager=%s\n' "$release_id" "$status" "$api_status" "$home_status" "$file_status"
