"""Fail closed if an Azure Linux scan omits installed RPM names or its vendor feed."""
import argparse
import json
from pathlib import Path


def verify_coverage(scan, sbom, inventory):
    distro = scan.get("distro", {})
    if distro.get("name") != "azurelinux" or distro.get("version") != "3.0":
        raise ValueError("Expected Azure Linux 3.0 scanner distribution")
    db = scan.get("descriptor", {}).get("db", {})
    if db.get("status", {}).get("valid") is not True or not db.get("providers", {}).get("mariner", {}).get("captured"):
        raise ValueError("Missing valid Azure Linux OVAL feed")
    names = {x.strip() for x in inventory.splitlines() if x.strip()} - {"gpg-pubkey"}
    packages = {c["name"] for c in sbom.get("components", []) if c.get("purl", "").startswith("pkg:rpm/")}
    if not names or not packages:
        raise ValueError("Missing native RPM inventory or SBOM package coverage")
    missing = names - packages
    if missing:
        raise ValueError("Missing RPM SBOM names: " + ", ".join(sorted(missing)))
    return {
        "distribution": distro,
        "installed_rpm_names": len(names),
        "sbom_rpm_names": len(packages),
        "missing_rpm_names": [],
        "vendor_feed_valid": True,
        "production_authorized": False,
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("scan", type=Path)
    p.add_argument("sbom", type=Path)
    p.add_argument("rpm_names", type=Path)
    p.add_argument("out", type=Path)
    a = p.parse_args()
    result = verify_coverage(json.loads(a.scan.read_text()), json.loads(a.sbom.read_text()), a.rpm_names.read_text())
    a.out.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
