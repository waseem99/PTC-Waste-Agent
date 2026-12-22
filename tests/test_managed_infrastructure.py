import json
from pathlib import Path

import pytest

from release.managed_infrastructure import check_template


def test_managed_only_template():
    source = Path("infra/main.bicep").read_text()
    assert "functionsImageDigestPath" not in source
    assert "ingestPull" not in source
    assert "functionapp,linux,container" not in source
    assert source.count("basicPublishingCredentialsPolicies@") == 4
    assert source.count("scmMinTlsVersion: '1.2'") == 2


@pytest.mark.parametrize("change", [
    "image", "input", "pull", "access", "poll", "override", "identity", "duplicate",
    "publishing", "missing_policy", "tls", "debug", "password", "ftp", "role",
])
def test_mutated_compiled_template_is_rejected(change):
    arm = json.loads(Path(__file__).with_name("managed-arm.fixture.json").read_text())
    check_template(arm)
    resources = arm["resources"]
    fn = next(r for r in resources if r.get("kind") == "functionapp,linux")
    config = fn["properties"]["siteConfig"]
    policies = [r for r in resources if r["type"].endswith("CredentialsPolicies")]
    if change == "image":
        config["linuxFxVersion"] = "DOCKER|example.invalid/image"
    elif change == "input":
        arm["parameters"]["functionsImageDigestPath"] = {}
    elif change == "pull":
        config["acrUseManagedIdentityCreds"] = True
    elif change == "access":
        fn["properties"]["publicNetworkAccess"] = "Enabled"
    elif change == "poll":
        next(e for e in config["appSettings"] if e["name"] == "AzureWebJobs.poll.Disabled")["value"] = "false"
    elif change == "override":
        resources.append({"type": "Microsoft.Web/sites/config"})
    elif change == "identity":
        fn["identity"]["type"] = "SystemAssigned"
    elif change == "duplicate":
        config["appSettings"].append({"name": "app_mode", "value": "disabled"})
    elif change == "publishing":
        policies[0]["properties"]["allow"] = True
    elif change == "missing_policy":
        resources.remove(policies[-1])
    elif change == "tls":
        config["scmMinTlsVersion"] = "1.0"
    elif change == "debug":
        config["remoteDebuggingEnabled"] = True
    elif change == "password":
        config["appSettings"].append({"name": "AzureWebJobsStorage", "value": "invented"})
    elif change == "ftp":
        config["ftpsState"] = "AllAllowed"
    elif change == "role":
        grant = next(r for r in resources if "ContainerRegistry" in r.get("scope", ""))
        grant["properties"]["principalId"] = grant["properties"]["principalId"].replace("-api", "-ingest")
    with pytest.raises(ValueError):
        check_template(arm)
