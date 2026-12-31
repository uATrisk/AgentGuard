"""Build only the public, offline simulation into a new output directory."""

import json
import shutil
import sys
from pathlib import Path

from policy import redact
from settings import CONFIG


def build(out):
    source = Path(__file__).parent / "space"
    out.mkdir(exist_ok=False)
    assets = out / "assets"
    assets.mkdir()
    for name in (
        "demo.css",
        "dawn.webp",
        "eclipse.webp",
        "geist-latin-wght-normal.woff2",
        "geist-mono-latin-wght-normal.woff2",
        "michroma-latin-400-normal.woff2",
        "geist-LICENSE.txt",
        "geist-mono-LICENSE.txt",
        "michroma-LICENSE.txt",
    ):
        shutil.copyfile(source / "assets" / name, assets / name)
    html = (
        (source / "index.html")
        .read_text()
        .replace('src="/demo.js"', 'src="./demo.js"')
        .replace("Server simulation", "Browser simulation")
        .replace("Temporary server session", "Runs in this tab for ten minutes")
        .replace("Verify chain", "Verify browser chain")
    )
    (out / "index.html").write_text(html)
    data = CONFIG.model_dump(by_alias=True)
    data["sample"] = redact("Contact alex@example.test about order AG-205")[0]
    ui = (source / "demo.js").read_text()
    (out / "demo.js").write_text(
        (source / "simulation.js").read_text()
        + "\nconst demo = simulation("
        + json.dumps(data)
        + ");\n"
        + ui
    )
    metadata = (
        (source / "README.md")
        .read_text()
        .replace("sdk: docker\napp_port: 7860", "sdk: static\napp_file: index.html")
    )
    (out / "README.md").write_text(metadata)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
