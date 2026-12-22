"""Smoke the read-only synthetic API on the exact packaged image before inventory."""
import json
from urllib.parse import urlencode
from urllib.request import urlopen


def read(path, **params):
    url = "http://127.0.0.1:8000/api/v1/" + path
    with urlopen(url + "?" + urlencode(params), timeout=15) as response:
        return json.load(response)


def check():
    workspace = read("workspace")
    if workspace["mode"] != "synthetic" or workspace["write_enabled"] is not False:
        raise ValueError("Expected read-only synthetic mode")
    expected = {"DEMO-01": (1500, 70), "DEMO-02": (1800, 54),
                "DEMO-03": (2000, 110), "DEMO-04": (2400, 60)}
    if [m["id"] for m in read("equipment")] != list(expected):
        raise ValueError("Unexpected synthetic equipment")
    evidence = {}
    for key, totals in expected.items():
        params = dict(equipment_id=key, start="2020-01-01T00:00:00Z", end="2020-01-01T16:00:00Z")
        k = read("kpis", **params)
        q = read("quality", **params)
        if not (k["equipment_id"] == q["equipment_id"] == key and k["complete"]
                and (k["production"], k["waste"]) == totals and len(k["reports"]) == 16
                and q["quality"]["observations"] == 64 and q["machine"]["coverage_complete"]):
            raise ValueError("Incomplete synthetic data for " + key)
        evidence[key] = dict(production=k["production"], waste=k["waste"], percent=k["waste_percent"],
                             reports=len(k["reports"]), observations=q["quality"]["observations"],
                             mtbf_hours=q["machine"]["mtbf_hours"])
    return evidence


if __name__ == "__main__":
    print(json.dumps(check(), indent=2))
