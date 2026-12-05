"""从私有备份复制到独立临时数据库验证恢复，不改动生产数据库。"""
import json
import os
import shutil
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

directory = Path('/www/backups/stock-dashboard')
backups = sorted(directory.glob('stock-dashboard-*.db'))
assert backups, '没有可验证的备份'
os.umask(0o077)
with tempfile.TemporaryDirectory(prefix='stock-restore-check-') as folder:
    restored = Path(folder) / 'restored.db'
    shutil.copyfile(backups[-1], restored)
    with closing(sqlite3.connect(restored)) as db:
        assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
        portfolio = db.execute('SELECT revision,body FROM portfolio WHERE id=1').fetchone()
        assert portfolio and isinstance(json.loads(portfolio[1])['accounts'], list)
        assert db.execute('SELECT count(*) FROM credentials').fetchone()[0] == 1
        # 只在恢复副本中测试事务写入；原备份与正式数据均不修改。
        db.execute('UPDATE portfolio SET revision=revision+1 WHERE id=1')
        db.commit()
        assert db.execute('SELECT revision FROM portfolio').fetchone()[0] == portfolio[0] + 1
print(f'PASS independent backup restore/read/write: {backups[-1].name}')
