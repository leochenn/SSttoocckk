"""独立执行数据库一致性备份，不启动 HTTP，也不向公开目录写入。"""
import os
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo


def backup_database(source, directory):
    source, directory = Path(source).resolve(), Path(directory).resolve()
    if not source.is_file():
        raise ValueError('源数据库不存在')
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    stamp = datetime.now(ZoneInfo('Asia/Shanghai')).strftime('%Y%m%d-%H%M%S-%f')
    target = directory / f'stock-dashboard-{stamp}.db'
    # 备份名唯一，拒绝覆盖已存在文件；只打开现有源数据库。
    descriptor = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    os.close(descriptor)
    with closing(sqlite3.connect(source.as_uri() + '?mode=ro', uri=True)) as src, closing(sqlite3.connect(target)) as dest:
        src.backup(dest)
        if dest.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise RuntimeError('备份完整性校验失败')
    return target


if __name__ == '__main__':
    os.umask(0o077)
    path = backup_database(os.environ['STOCK_DATABASE'], os.environ['STOCK_BACKUP_DIR'])
    print(f'Backup verified: {path.name}')
