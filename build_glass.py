"""Build the standalone Next.js simulation without changing the console export."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

from policy import redact
from settings import CONFIG


def build(destination):
    root = Path(__file__).resolve().parent
    web = root / "web"
    target = Path(destination).resolve()
    target.mkdir()
    app = target / "app"
    shutil.copytree(web / "app/glass", app / "glass")
    for name in ("layout.tsx", "theme.css", "style.css", "Brand.tsx"):
        shutil.copy(web / "app" / name, app)
    for name in (
        "package.json",
        "package-lock.json",
        "tsconfig.json",
        "postcss.config.mjs",
        "next.config.mjs",
    ):
        shutil.copy(web / name, target)
    (target / "node_modules").symlink_to(web / "node_modules", target_is_directory=True)
    theme = app / "theme.css"
    theme.write_text(theme.read_text().replace("url(@fontsource", "url(~@fontsource"))
    (app / "icon.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#987aff"/></svg>'
    )
    (app / "page.tsx").write_text('export {default} from "./glass/Demo";\n')
    policy = CONFIG.model_dump(by_alias=True)
    policy["sample"] = redact("Contact alex@example.test about order AG-205")[0]
    engine = (root / "space/simulation.js").read_text()
    (target / "public").mkdir()
    (target / "public/engine.js").write_text(
        engine
        + "\nwindow.makeSession = () => simulation("
        + json.dumps(policy)
        + ");\n"
    )
    subprocess.run(["npm", "run", "build", "--", "--webpack"], cwd=target, check=True)
    out = target / "out"
    metadata = (
        (root / "space/README.md")
        .read_text()
        .replace("sdk: docker\napp_port: 7860", "sdk: static\napp_file: index.html")
    )
    (out / "README.md").write_text(metadata)
    for license_file in (root / "space/assets").glob("*LICENSE.txt"):
        shutil.copy(license_file, out)
    for path in (app / "glass").glob("*LICENSE.txt"):
        shutil.copy(path, target / "out")


if __name__ == "__main__":
    build(sys.argv[1])
