"""Offline packaging checks. No dependency downloads or container startup."""
import re
import subprocess
from pathlib import Path


def test_api_bootstrap_is_hash_pinned_before_install():
    lock = Path("infra/api-bootstrap.txt").read_text().strip()
    assert re.fullmatch(r"pip==[0-9]+(?:\.[0-9]+){1,2} --hash=sha256:[0-9a-f]{64}", lock)
    for name in ("Dockerfile", "Dockerfile.private-dev"):
        dockerfile = Path(name).read_text()
        copy = dockerfile.index("COPY infra/api-bootstrap.txt /tmp/api-bootstrap.txt")
        pin = dockerfile.index("--require-hashes -r /tmp/api-bootstrap.txt")
        assert copy < pin < dockerfile.index("RUN pip install --no-cache-dir -r requirements")
        assert "USER 10001" in dockerfile


def test_functions_package_omits_local_caches(tmp_path):
    backend = tmp_path / "backend"
    cache = backend / "nested" / "__pycache__"
    cache.mkdir(parents=True)
    (cache / "module.cpython-312.pyc").write_bytes(b"stale")
    (backend / "old.pyc").write_bytes(b"stale")
    (backend / "nested" / "module.py").write_text("demo = 1")
    (tmp_path / "functions").mkdir()
    for name in ("functions/function_app.py", "functions/host.json", "requirements.txt", "alembic.ini"):
        (tmp_path / name).write_text("fixture")
    out = tmp_path / "output"
    script = Path("infra/package-functions.sh").resolve()
    subprocess.run(["sh", str(script), str(out)], cwd=tmp_path, check=True)
    assert (out / "backend/nested/module.py").read_text() == "demo = 1"
    assert not list(out.rglob("__pycache__")) and not list(out.rglob("*.pyc"))
    assert (backend / "old.pyc").exists()
