import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from server.backup import backup_database
from server.repository import Repository


class BackupTest(unittest.TestCase):
    def test_wal_database_restores_without_live_sidecars(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            repo = Repository(root / 'source.db')
            portfolio = repo.load()['data']
            portfolio['notes'] = '一致性备份测试'
            repo.save(portfolio, 0)
            target = backup_database(root / 'source.db', root / 'backups')
            with closing(sqlite3.connect(target.as_uri() + '?mode=ro', uri=True)) as restored:
                self.assertEqual(restored.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
                row = restored.execute('SELECT revision,body FROM portfolio').fetchone()
                self.assertEqual(row[0], 1)
                self.assertEqual(json.loads(row[1])['notes'], '一致性备份测试')
            self.assertTrue(target.is_file())

    def test_missing_source_does_not_create_empty_database(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'missing.db'
            with self.assertRaises(ValueError):
                backup_database(source, Path(folder) / 'backups')
            self.assertFalse(source.exists())
