"""Optional read-only equipment illustrations for the synthetic review gateway."""

from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import re
import zipfile
import zlib
from fastapi import APIRouter, HTTPException, Request, Response
from backend.microsoft.config import strict_json

VIEWS = (
    "front",
    "front-left",
    "front-right",
    "elevated",
    "right-end",
    "rear",
    "wireframe",
)
SIDE = 1254


def label(value):
    if not isinstance(value, str) or not re.fullmatch(
        r"[A-Za-z][A-Za-z0-9 -]{0,39}", value
    ):
        raise ValueError("Invalid label")
    return value


def label_key(text):
    return re.sub(r"[- ]+", " ", text.strip().lower())


def member(book, name, limit):
    item = book.getinfo(name)
    if (
        item.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
        or item.flag_bits & 1
        or not 0 < item.file_size <= limit
    ):
        raise ValueError("Invalid archive member")
    with book.open(item) as f:
        data = f.read(limit + 1)
    if len(data) != item.file_size:
        raise ValueError("Short read")
    return data


def dimensions(buf):
    # Single-frame WebP only. Confirm the decoded canvas size before serving.
    if (
        len(buf) < 30
        or buf[:4] != b"RIFF"
        or buf[8:12] != b"WEBP"
        or int.from_bytes(buf[4:8], "little") + 8 != len(buf)
    ):
        return None
    size = int.from_bytes(buf[16:20], "little")
    if size + 20 + size % 2 != len(buf):
        return None
    if buf[12:16] == b"VP8 " and buf[23:26] == b"\x9d\x01\x2a":
        return int.from_bytes(buf[26:28], "little"), int.from_bytes(
            buf[28:30], "little"
        )
    if buf[12:16] == b"VP8L" and buf[20] == 47:
        n = int.from_bytes(buf[21:25], "little")
        return (n & 16383) + 1, ((n >> 14) & 16383) + 1
    return None


def bounds(box):
    if (
        not isinstance(box, list)
        or len(box) != 4
        or any(type(n) is not int for n in box)
    ):
        raise ValueError("Invalid area")
    x, y, width, height = box
    if not (0 <= x < x + width <= SIDE and 0 <= y < y + height <= SIDE):
        raise ValueError("Invalid area")
    return dict(x=x / SIDE, y=y / SIDE, width=width / SIDE, height=height / SIDE)


def attach_components(book, views, images):
    """Bind the optional, private overlay to exactly one drawing. Never infer points."""
    raw = strict_json(member(book, "component-map.json", 32768).decode("utf-8"))
    if not isinstance(raw, dict) or set(raw) != {
        "version",
        "view",
        "imageSha256",
        "machines",
        "components",
    }:
        raise ValueError("Unexpected component map")
    key, machines, components = raw["view"], raw["machines"], raw["components"]
    if (
        type(raw["version"]) is not int
        or raw["version"] != 1
        or key not in VIEWS
        or sha256(images[key]).hexdigest() != raw["imageSha256"]
        or not isinstance(machines, list)
        or not 1 <= len(machines) <= 32
        or len({label(m).strip().lower() for m in machines}) != len(machines)
        or not isinstance(components, list)
        or not 1 <= len(components) <= 32
    ):
        raise ValueError("Invalid component map")
    names = set()
    entries = []
    for row in components:
        if not isinstance(row, dict) or set(row) - {"name", "aliases", "status", "box"}:
            raise ValueError("Unexpected component")
        name, aliases, status = row["name"], row.get("aliases", []), row["status"]
        if (
            not isinstance(aliases, list)
            or len(aliases) > 8
            or status not in ("area", "shared", "provisional", "unmarked")
            or ("box" in row) != (status != "unmarked")
        ):
            raise ValueError("Invalid component")
        for alternate in [name, *aliases]:
            normalized = label_key(label(alternate))
            if normalized in names:
                raise ValueError("Ambiguous component label")
            names.add(normalized)
        item = dict(name=name, aliases=aliases, status=status)
        if "box" in row:
            item["area"] = bounds(row["box"])
        entries.append(item)
    view = next(v for v in views if v["key"] == key)
    view["componentMap"] = dict(machines=machines, components=entries)


def load(path):
    """Read once at startup. Never extract the archive or serve arbitrary paths."""
    views = []
    images = {}
    with Path(path).open("rb") as f:
        if os.fstat(f.fileno()).st_size > 16 * 1024 * 1024:
            raise ValueError("Archive too large")
        data = f.read(16 * 1024 * 1024 + 1)
    with zipfile.ZipFile(BytesIO(data)) as book:
        if len(book.namelist()) > 32 or len(set(book.namelist())) != len(
            book.namelist()
        ):
            raise ValueError("Unexpected archive")
        manifest = strict_json(member(book, "anchors.json", 32768).decode("utf-8"))
        rows = manifest["views"]
        if not isinstance(rows, list) or len(rows) != len(VIEWS):
            raise ValueError("Incomplete view set")
        for key, title, marks in rows:
            if (
                key not in VIEWS
                or key in images
                or not isinstance(marks, list)
                or len(marks) != 4
            ):
                raise ValueError("Unexpected view")
            features = []
            for name, x, y in marks:
                if any(type(v) is not int or v < 0 or v >= SIDE for v in (x, y)):
                    raise ValueError("Invalid point")
                features.append(dict(name=label(name), x=x / SIDE, y=y / SIDE))
            if len({label_key(m["name"]) for m in features}) != len(features):
                raise ValueError("Ambiguous view")
            img = member(book, "assets/" + key + ".webp", 1024 * 1024)
            if dimensions(img) != (SIDE, SIDE):
                raise ValueError("Unexpected image")
            views.append(dict(key=key, title=label(title), features=features))
            images[key] = img
        # Area labels are illustrative. Never promote an approximate area to a point.
        boxes = manifest.get("reviewAreas", [])
        if not isinstance(boxes, list) or len(boxes) > 32:
            raise ValueError("Unexpected area count")
        areas = []
        names = {label_key(f["name"]) for v in views for f in v["features"]}
        for name, x, y, width, height in boxes:
            key = label_key(label(name))
            if not key or key in names:
                raise ValueError("Invalid review area")
            names.add(key)
            areas.append(dict(name=name, **bounds([x, y, width, height])))
        if areas:
            next(v for v in views if v["key"] == "wireframe")["reviewAreas"] = areas
        if "component-map.json" in book.namelist():
            attach_components(book, views, images)
    return sorted(views, key=lambda row: VIEWS.index(row["key"])), images


def router(engine):
    api = APIRouter(prefix="/studio/equipment-views", include_in_schema=False)
    path = os.getenv("EQUIPMENT_REVIEW_ZIP")
    views, images = [], {}
    if (
        path
        and engine.dialect.name == "sqlite"
        and os.getenv("APP_MODE") == "synthetic"
    ):
        try:
            views, images = load(path)
        except (
            OSError,
            ValueError,
            TypeError,
            KeyError,
            RuntimeError,
            RecursionError,
            EOFError,
            zipfile.BadZipFile,
            zlib.error,
        ):
            pass  # Invalid packs leave the original training schematic available.

    def check(request):
        if request.headers.get("sec-fetch-site", "same-origin") not in (
            "same-origin",
            "none",
        ):
            raise HTTPException(404)

    @api.get("")
    def overview(request: Request):
        check(request)
        return {"views": views}

    @api.get("/{key}")
    def view(key: str, request: Request):
        check(request)
        if key not in images:
            raise HTTPException(404)
        return Response(
            images[key],
            media_type="image/webp",
            headers={"Cross-Origin-Resource-Policy": "same-origin"},
        )

    return api
