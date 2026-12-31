"""Offline browser fixture. Every view uses the same invented geometry."""

import json
from pathlib import Path
import sys
from zipfile import ZipFile


def sample_image(size=1254):
    raw = Path(__file__).with_name("equipment").joinpath("fixture.webp").read_bytes()
    return raw[:21] + ((size - 1) | ((size - 1) << 14)).to_bytes(4, "little") + raw[25:]


def fixture(path):
    with ZipFile(path, "w") as archive:
        views = []
        for i, key in enumerate(
            (
                "front",
                "front-left",
                "front-right",
                "elevated",
                "right-end",
                "rear",
                "wireframe",
            )
        ):
            views.append(
                [
                    key,
                    key.replace("-", " ").capitalize(),
                    [
                        ["Indicator", 300, 525],
                        ["Door", 600, 380],
                        ["Window", 974, 470],
                        ["Cover", 923, 810],
                    ],
                ]
            )
            archive.writestr("assets/" + key + ".webp", sample_image())
        archive.writestr(
            "anchors.json",
            json.dumps(
                {
                    "views": views,
                    "reviewAreas": [["Dial", 485, 330, 305, 310]],
                    "referenceOnly": [["Fake sample", "100 units"]],
                }
            ),
        )
        archive.writestr("index.html", "Never serve me")


if __name__ == "__main__":
    fixture(sys.argv[1])
