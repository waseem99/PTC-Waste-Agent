"""Only generated shapes. No site references."""

import json
import zipfile
import pytest
from fastapi.testclient import TestClient
from backend.main import create_app
from qa.equipment_fixture import fixture, sample_image

URL = "/api/v1/studio/equipment-views"


@pytest.fixture
def pack(tmp_path, monkeypatch):
    file = tmp_path / "review.zip"
    fixture(file)
    monkeypatch.setenv("APP_MODE", "synthetic")
    monkeypatch.setenv("EQUIPMENT_REVIEW_ZIP", str(file))
    return file


def app(pack):
    return TestClient(
        create_app("sqlite:///" + str(pack.parent / "review.db"), "no-ui"),
        base_url="http://localhost:8000",
    )


def test_views_are_scoped_read_only_and_bounded(pack):
    with app(pack) as api:
        result = api.get(URL)
        assert result.status_code == 200
        assert result.json()["views"][0]["features"][0]["name"] == "Indicator"
        assert len(result.json()["views"]) == 7
        assert "referenceOnly" not in result.text and "zip" not in result.text
        key = result.json()["views"][0]["key"]
        response = api.get(URL + "/" + key)
        assert response.content == sample_image()
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["content-type"] == "image/webp"
        for name in ("index.html", "anchors.json", "unused", "logo.svg", "else.webp"):
            assert api.get(URL + "/" + name).status_code == 404
        assert (
            api.get(
                URL + "/" + key, headers={"Sec-Fetch-Site": "cross-site"}
            ).status_code
            == 404
        )
        assert api.post(URL).status_code == 405


def test_absent_and_incompatible_view_archive(pack, monkeypatch):
    monkeypatch.delenv("EQUIPMENT_REVIEW_ZIP")
    with app(pack) as api:
        assert api.get(URL).json() == {"views": []}
    monkeypatch.setenv("EQUIPMENT_REVIEW_ZIP", str(pack))
    pack.write_bytes(b"broken")
    with app(pack) as api:
        assert api.get(URL).json() == {"views": []}


@pytest.mark.parametrize(
    "issue",
    [
        "coordinate",
        "traversal",
        "duplicate",
        "missing",
        "html",
        "zip",
        "wrong_size",
        "foreign",
    ],
)
def test_reject_invalid_views(pack, issue):
    with zipfile.ZipFile(pack) as z:
        files = {k: z.read(k) for k in z.namelist()}
    views = json.loads(files["anchors.json"])["views"]
    if issue == "coordinate":
        views[0][2][0][1] = -1
    if issue == "traversal":
        views[0][0] = "../escape"
    if issue == "duplicate":
        views[1][0] = views[0][0]
    if issue == "foreign":
        views[0][2][0][0] = "<script>"
    path = "assets/" + views[-1][0] + ".webp"
    if issue == "html":
        files[path] = b"<html/>"
    if issue == "wrong_size":
        files[path] = sample_image(128)
    if issue == "missing":
        del files[path]
    if issue == "zip":
        files["anchors.json"] = b"x" * 90000
    else:
        files["anchors.json"] = json.dumps(dict(views=views)).encode()
    with zipfile.ZipFile(pack, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    with app(pack) as api:
        assert api.get(URL).json() == {"views": []}


def test_verified_gateway_excludes_equipment_pack(pack):
    # The verified API builds its read list from flat dashboard routes.
    # A mounted pack must never enter that list, even in a synthetic sandbox.
    with TestClient(
        create_app(
            "sqlite:///" + str(pack.parent / "verified.db"), "no-ui", verifier=object()
        ),
        base_url="http://localhost:8000",
    ) as api:
        assert api.get(URL).status_code == 404
        assert api.get(URL + "/front").status_code == 404


@pytest.mark.parametrize(
    "issue",
    [
        "valid",
        "negative",
        "overflow",
        "boolean",
        "duplicate",
        "label",
        "conflict",
        "count",
    ],
)
def test_optional_review_areas_are_bounded_and_distinct(pack, issue):
    with zipfile.ZipFile(pack) as z:
        files = {k: z.read(k) for k in z.namelist()}
    manifest = json.loads(files["anchors.json"])
    area = ["Dial", 250, 260, 360, 500]
    areas = [area]
    if issue == "negative":
        area[2] = -2
    if issue == "overflow":
        area[3] = 1254
    if issue == "boolean":
        area[1] = True
    if issue == "duplicate":
        areas.append(["DIAL", 260, 300, 300, 250])
    if issue == "label":
        area[0] = "<html>"
    if issue == "conflict":
        area[0] = "Indicator"
    if issue == "count":
        areas = [["Test " + str(n), 100, 100, 200, 200] for n in range(33)]
    manifest["reviewAreas"] = areas
    files["anchors.json"] = json.dumps(manifest).encode()
    with zipfile.ZipFile(pack, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    with app(pack) as api:
        views = api.get(URL).json()["views"]
        if issue == "valid":
            wire = next(v for v in views if v["key"] == "wireframe")
            assert len(wire["features"]) == 4
            assert wire["reviewAreas"] == [
                dict(
                    name="Dial",
                    x=250 / 1254,
                    y=260 / 1254,
                    width=360 / 1254,
                    height=500 / 1254,
                )
            ]
            assert all("reviewAreas" not in v for v in views if v is not wire)
        else:
            assert not views
