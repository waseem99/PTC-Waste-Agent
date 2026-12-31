from release.rehearse import run,backup
import pytest

def test_migration_restore_and_reupgrade():
    result=run()
    assert result["status"]=="passed"
    assert result["before"]==result["restored"]
    assert result["reupgraded"]==result["upgraded"]
    assert not result["production_restore_validated"]

def test_rehearsal_refuses_live(monkeypatch):
    monkeypatch.setenv("APP_MODE","live")
    with pytest.raises(RuntimeError,match="synthetic"):
        run()

def test_backup_refuses_existing_destination(tmp_path):
    target=tmp_path/"existing.db"
    target.write_bytes(b"keep")
    with pytest.raises(RuntimeError,match="overwrite"):
        backup(tmp_path/"source.db",target)
    assert target.read_bytes()==b"keep"
