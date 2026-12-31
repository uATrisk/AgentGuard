"""Build only the public, offline simulation into a new output directory."""

import json
import sys
from pathlib import Path

from policy import redact
from settings import CONFIG


def build(out):
    source = Path(__file__).parent / "space"
    out.mkdir(exist_ok=False)
    html = (
        (source / "index.html")
        .read_text()
        .replace('src="/demo.js"', 'src="./demo.js"')
        .replace("SYNTHETIC CASE LAB", "BROWSER SIMULATION")
        .replace(
            "Follow a duplicate charge",
            "This simulation runs entirely in this tab. No server authentication or live database is involved. Follow a duplicate charge",
        )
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
