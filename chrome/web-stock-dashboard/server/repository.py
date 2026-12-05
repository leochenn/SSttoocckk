"""SQLite 持久化边界；组合和快照在同一事务提交。"""
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from .domain import empty_portfolio


class Conflict(Exception):
    pass


class Repository:
    def __init__(self, path):
        self.path = str(path)
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript('''
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS credentials (id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL, password_hash TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT PRIMARY KEY, count INTEGER NOT NULL, expires REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS portfolio (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, body TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS snapshots (date TEXT PRIMARY KEY, body TEXT NOT NULL);
            ''')
            db.execute('INSERT OR IGNORE INTO portfolio VALUES (1,0,?)', (json.dumps(empty_portfolio()),))

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def load(self):
        with self.connect() as db:
            row = db.execute('SELECT * FROM portfolio WHERE id=1').fetchone()
            return {'revision': row['revision'], 'data': json.loads(row['body'])}

    def save(self, data, revision, snapshots=(), replace_history=False):
        with self.connect() as db:
            changed = db.execute('UPDATE portfolio SET body=?,revision=revision+1 WHERE id=1 AND revision=?',
                                 (json.dumps(data, ensure_ascii=False), revision)).rowcount
            if not changed:
                raise Conflict('数据已在其他页面更新，请导出当前修改后重新加载')
            if replace_history:
                db.execute('DELETE FROM snapshots')
            for snapshot in snapshots:
                db.execute('INSERT INTO snapshots VALUES (?,?) ON CONFLICT(date) DO UPDATE SET body=excluded.body',
                           (snapshot['date'], json.dumps(snapshot, ensure_ascii=False)))
        return revision + 1

    def snapshots(self):
        with self.connect() as db:
            return [json.loads(row[0]) for row in db.execute('SELECT body FROM snapshots ORDER BY date DESC')]
