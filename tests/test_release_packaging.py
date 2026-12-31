"""Offline packaging checks. No dependency downloads or container startup."""
import json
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


def test_ui_builds_use_the_reviewed_lock():
    manifest = json.loads(Path("frontend/package.json").read_text())
    lock = json.loads(Path("frontend/package-lock.json").read_text())
    assert lock["lockfileVersion"] == 3
    packages = lock["packages"]
    for section in ("dependencies", "devDependencies"):
        assert packages[""][section] == manifest[section]
        for name, version in manifest[section].items():
            assert packages["node_modules/" + name]["version"] == version
    for name, info in packages.items():
        if name:
            assert info["resolved"].startswith("https://registry.npmjs.org/")
            assert info["integrity"].startswith("sha512-")

    for name in ("Dockerfile", "Dockerfile.private-dev", "qa/Dockerfile.azurelinux-trial"):
        source = Path(name).read_text()
        assert source.index("frontend/package-lock.json") < source.index("RUN npm ci ")
    for name in ("release/build.sh", "release/private-build.sh", "qa/azurelinux_trial.sh"):
        script = Path(name).read_text()
        assert "npm install" not in script
        assert 'cp "$root/context/frontend/package-lock.json" "$out/package-lock.json"' in script
        assert "npm audit --package-lock-only" in script
