"""Study-only safety boundary tests; image behavior is validated in CI."""
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("script,args", [
    ("azurelinux_trial.sh", ["synthetic-api"]),
    ("rehearse_trial_odbc.sh", ["sha256:" + "a" * 64]),
])
def test_trial_refuses_outside_ci(script, args, tmp_path):
    result = subprocess.run(
        ["bash", str(ROOT / "qa" / script), *args],
        cwd=tmp_path, env={"GITHUB_ACTIONS": "false", "APP_MODE": "synthetic"},
        capture_output=True, check=False,
    )
    assert result.returncode != 0
    assert not list(tmp_path.iterdir())


def test_trial_rejects_production_app_mode(tmp_path):
    result = subprocess.run(
        ["bash", str(ROOT / "qa/azurelinux_trial.sh"), "private-api"],
        cwd=tmp_path, env={"GITHUB_ACTIONS": "true", "APP_MODE": "production"},
        capture_output=True, check=False,
    )
    assert result.returncode != 0
    assert not list(tmp_path.iterdir())


def test_trial_rejects_unknown_role(tmp_path):
    result = subprocess.run(
        ["bash", str(ROOT / "qa/azurelinux_trial.sh"), "production"],
        cwd=tmp_path, env={"GITHUB_ACTIONS": "true", "APP_MODE": "synthetic"},
        capture_output=True, check=False,
    )
    assert result.returncode != 0
    assert not list(tmp_path.iterdir())
