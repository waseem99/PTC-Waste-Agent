import sqlite3

import pytest

from qa.p2_recovery import backup, fingerprint, restore, run_local, sha


@pytest.fixture
def example(tmp_path, monkeypatch):
    monkeypatch.setenv("APP_MODE", "synthetic")
    p = tmp_path / "source.db"
    with sqlite3.connect(p) as c:
        c.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT)")
        c.execute("INSERT INTO sample VALUES (1, 'before')")
    return p


def test_verified_backup_restore_and_full_content(example):
    out = example.with_name("copy.db")
    receipt = backup(example, out)
    with sqlite3.connect(example) as c:
        c.execute("UPDATE sample SET value='after'")
    assert fingerprint(example)["tables"]["sample"]["rows"] == 1
    assert fingerprint(example) != receipt["logical"]
    restored = example.with_name("restored.db")
    restore(out, restored, receipt)
    assert fingerprint(restored) == receipt["logical"]
    assert sha(out) == receipt["backup_sha256"]


def test_tampered_backup_refuses_restore(example):
    out = example.with_name("copy.db")
    receipt = backup(example, out)
    with sqlite3.connect(out) as c:
        c.execute("UPDATE sample SET value='tampered'")
    target = example.with_name("restore.db")
    with pytest.raises(RuntimeError, match="checksum"):
        restore(out, target, receipt)
    assert not target.exists()


def test_valid_checksum_wrong_logical_fingerprint(example):
    out = example.with_name("copy.db")
    receipt = backup(example, out)
    receipt["logical"]["tables"]["sample"]["sha256"] = "wrong"
    target = example.with_name("restore.db")
    with pytest.raises(RuntimeError, match="logical"):
        restore(out, target, receipt)
    assert not target.exists()


def test_missing_source_and_existing_destination(example):
    missing = example.with_name("missing.db")
    target = example.with_name("target.db")
    with pytest.raises(RuntimeError, match="source"):
        backup(missing, target)
    assert not missing.exists() and not target.exists()
    original = sha(example)
    with pytest.raises(FileExistsError):
        backup(example, example)
    assert sha(example) == original


def test_refuse_non_synthetic(example, monkeypatch):
    monkeypatch.setenv("APP_MODE", "private_dev")
    with pytest.raises(RuntimeError, match="synthetic"):
        backup(example, example.with_name("copy.db"))


def test_committed_wal_recovered(example):
    with sqlite3.connect(example) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("INSERT INTO sample VALUES (2, 'committed')")
        conn.commit()
        out = example.with_name("copy.db")
        receipt = backup(example, out)
        assert receipt["logical"]["tables"]["sample"]["rows"] == 2


def test_end_to_end_local_recovery(monkeypatch):
    monkeypatch.setenv("APP_MODE", "synthetic")
    receipt = run_local()
    assert receipt["status"] == "passed"
    assert receipt["candidate_retained"] and receipt["replay_idempotent"]
    assert receipt["production_authorized"] is False
