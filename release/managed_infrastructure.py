"""Check the compiled review template. No login, provisioning or live claims."""

SITE = "Microsoft.Web/sites"
POLICY = SITE + "/basicPublishingCredentialsPolicies"
ASSIGNMENT = "Microsoft.Authorization/roleAssignments"
API = "app,linux,container"
FUNCTIONS = "functionapp,linux"
ACR_PULL = "7f951dda-4ed3-4680-a7ca-43fe172d538d"
BLOB_DATA_OWNER = "b7e6dc6d-f1e8-4753-8033-0f276bb0955b"


def identity_resource(role):
    return ("resourceId('Microsoft.ManagedIdentity/userAssignedIdentities', "
            "format('{0}-" + role + "', variables('name')))")


def check_template(template):
    if "functionsImageDigestPath" in template["parameters"]:
        raise ValueError("Custom Functions image input forbidden")
    resources = template["resources"]
    sites = [r for r in resources if r["type"] == SITE]
    if len(sites) != 2 or {r.get("kind") for r in sites} != {API, FUNCTIONS}:
        raise ValueError("Expected an API and managed Linux Functions")
    policies = [r for r in resources if r["type"] == POLICY]
    if any(r["type"].lower().startswith("microsoft.web/sites/") and r["type"] != POLICY
           for r in resources):
        raise ValueError("Unreviewed site override")
    # The Jobs alternative omits the entire host. Conditional denial policies
    # are safe only when they exactly follow their parent site's condition.
    expected_policies = {}
    condition = None
    if "includeFunctions" in template["parameters"]:
        if template["parameters"]["includeFunctions"].get("defaultValue") is not True:
            raise ValueError("Unexpected managed template default")
        condition = "[parameters('includeFunctions')]"
    for site in sites:
        fn = site["kind"] == FUNCTIONS
        if site.get("condition") != (condition if fn else None):
            raise ValueError("Host guard mismatch")
        role = "ingest" if fn else "api"
        identity = identity_resource(role)
        key = "[format('{0}', " + identity + ")]"
        if site.get("identity") != {"type": "UserAssigned", "userAssignedIdentities": {key: {}}}:
            raise ValueError("Unexpected site identity")
        props = site["properties"]
        config = props["siteConfig"]
        if (props.get("httpsOnly") is not True or props.get("publicNetworkAccess") != "Disabled"
                or config.get("remoteDebuggingEnabled") is not False
                or config.get("minTlsVersion") != "1.2" or config.get("scmMinTlsVersion") != "1.2"
                or config.get("ftpsState") != "Disabled"):
            raise ValueError("Site transport, debugging or public access policy failed")
        entries = config["appSettings"]
        settings = {entry["name"].casefold(): entry["value"] for entry in entries}
        if len(settings) != len(entries) or settings.get("app_mode") != "disabled":
            raise ValueError("Duplicate settings or enabled application")
        if fn:
            required = {"azurewebjobs.poll.disabled": "true", "connector_mode": "disabled",
                        "functions_worker_runtime": "python", "functions_extension_version": "~4",
                        "azurewebjobsstorage__credential": "managedidentity"}
            if (config.get("linuxFxVersion") != "Python|3.12"
                    or any(k.lower().startswith("acr") for k in config)
                    or any(k.startswith(("docker_", "acr_")) for k in settings)
                    or "azurewebjobsstorage" in settings
                    or any(settings.get(k) != v for k, v in required.items())):
                raise ValueError("Managed runtime, storage identity or polling policy failed")
        elif settings.get("demo_write_enabled") != "0":
            raise ValueError("Demo writes must remain disabled")
        for channel in ("ftp", "scm"):
            expected_policies["[format('{0}/{1}', " + site["name"][1:-1] + ", '" + channel + "')]"] = site.get("condition")
    if (len(policies) != 4 or {r["name"] for r in policies} != set(expected_policies)
            or any(r["properties"].get("allow") is not False or r.get("condition") != expected_policies[r["name"]] for r in policies)):
        raise ValueError("Both sites must deny FTP and SCM publishing credentials")

    # Bind the two grants to the exact scope, principal and built-in role.
    grants = [r for r in resources if r["type"].casefold() == ASSIGNMENT.casefold()]
    allowed = set()
    for scope, role, guid in (
        ("Microsoft.ContainerRegistry/registries", "api", ACR_PULL),
        ("Microsoft.Storage/storageAccounts", "ingest", BLOB_DATA_OWNER),
    ):
        principal = "[reference(" + identity_resource(role) + ", '2023-01-31').principalId]"
        allowed.add(("[resourceId('" + scope + "', variables('compact'))]", principal,
                     "[subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '" + guid + "')]"))
    actual = {(r.get("scope"), r["properties"]["principalId"], r["properties"]["roleDefinitionId"])
              for r in grants}
    if len(grants) != 2 or actual != allowed:
        raise ValueError("Unexpected role assignments")
