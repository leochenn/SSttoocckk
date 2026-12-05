"""python manage.py init-user | serve | backup TARGET"""
import argparse
import getpass
import os
import sqlite3
from contextlib import closing
from pathlib import Path
from werkzeug.security import generate_password_hash
from server.app import create_app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=['init-user', 'serve', 'backup', 'revoke-sessions'])
    parser.add_argument('target', nargs='?')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--local', action='store_true', help='仅在本机 HTTP 调试时关闭 Secure Cookie')
    parser.add_argument('--allow-short-password', action='store_true', help='明确选择时允许 6–11 位密码；默认仍要求至少 12 位')
    args = parser.parse_args()
    os.umask(0o077)
    if args.local:
        os.environ['STOCK_COOKIE_SECURE'] = '0'
        os.environ['STOCK_PUBLIC_ORIGIN'] = f'http://127.0.0.1:{args.port}'
    app = create_app()
    repo = app.extensions['repo']
    if args.command == 'init-user':
        username = input('登录用户名: ').strip()
        minimum = 6 if args.allow_short_password else 12
        password = getpass.getpass(f'密码（至少{minimum}位）: ')
        if not username or len(username) > 100 or len(password) < minimum or len(password) > 1024:
            raise SystemExit(f'用户名不能为空，密码长度为 {minimum}–1024 位')
        if password != getpass.getpass('再次输入密码: '):
            raise SystemExit('两次密码不同')
        with repo.connect() as db:
            db.execute('INSERT INTO credentials VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET username=excluded.username,password_hash=excluded.password_hash',
                       (username, generate_password_hash(password)))
            db.execute('DELETE FROM sessions')
        print('账号已保存；旧设备登录已撤销。')
    elif args.command == 'revoke-sessions':
        with repo.connect() as db:
            db.execute('DELETE FROM sessions')
        print('所有设备已退出。')
    elif args.command == 'backup':
        if not args.target:
            raise SystemExit('请提供非公开目录下的备份目标')
        target = Path(args.target).resolve()
        if target.exists():
            raise SystemExit('目标已存在，请使用新的备份文件名')
        target.parent.mkdir(parents=True, exist_ok=True)
        with repo.connect() as source, closing(sqlite3.connect(target)) as destination:
            source.backup(destination)
        print('数据库一致性备份完成。')
    else:
        from waitress import serve
        print(f'投资看板：http://127.0.0.1:{args.port}/stock/dashboard', flush=True)
        proxy = {'trusted_proxy': '127.0.0.1', 'trusted_proxy_headers': {'x-forwarded-for', 'x-forwarded-proto'}} if os.environ.get('STOCK_TRUST_PROXY') == '1' else {}
        serve(app, host='127.0.0.1', port=args.port, threads=4, clear_untrusted_proxy_headers=True, **proxy)


if __name__ == '__main__':
    main()
