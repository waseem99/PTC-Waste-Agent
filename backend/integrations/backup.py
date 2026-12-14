"""Local backup/restore rehearsal for synthetic SQLite; never overwrite a database."""
import sqlite3
from contextlib import closing
from pathlib import Path

def copy_database(source,destination):
    src,dst=Path(source).resolve(),Path(destination).resolve()
    if not src.is_file() or dst.exists() or src==dst:
        raise ValueError("source must exist; destination must be new")
    # Exclusive creation prevents accidental overwrite.
    dst.touch(exist_ok=False)
    try:
        with closing(sqlite3.connect(src.as_uri()+"?mode=ro",uri=True)) as a,closing(sqlite3.connect(dst)) as b:
            a.backup(b)
            if b.execute("PRAGMA integrity_check").fetchone()[0]!="ok" or b.execute("PRAGMA foreign_key_check").fetchone() is not None:
                raise RuntimeError("backup_integrity_failure")
    except BaseException:
        dst.unlink(missing_ok=True)
        raise
