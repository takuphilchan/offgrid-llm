"""Make an offline add-on from a staged, locked native Windows runtime."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile


def pack(root: Path, output: Path, agent: str) -> Path:
    root = root.resolve(strict=True)
    if root.name != agent:
        raise ValueError(f"Expected the staged {agent} directory")
    if agent == "hermes":
        stamp = json.loads((root / "source/install-stamp.json").read_text())
        version = stamp["baseVersion"]
        required = ["python/python.exe", "source/uv.lock", "source/LICENSE"]
    else:
        version = json.loads((root / "node_modules/openclaw/package.json").read_text())["version"]
        required = ["node.exe", "NODE-LICENSE.txt", "package-lock.json", "node_modules/openclaw/openclaw.mjs"]
    for file in required:
        if not (root / file).is_file():
            raise ValueError(f"Missing {file}")
    output.mkdir(parents=True, exist_ok=True)
    brand = "Hermes" if agent == "hermes" else "OpenClaw"
    target = output / f"OffGrid-{brand}-{version}-windows-x64.zip"
    with tempfile.NamedTemporaryFile(dir=output, delete=False) as temp:
        staged = Path(temp.name)
    try:
        with ZipFile(staged, "w", ZIP_DEFLATED, compresslevel=3) as archive:
            for directory, dirs, files in os.walk(root):
                dirs[:] = sorted(name for name in dirs if name not in {".git", "__pycache__"})
                for name in sorted(files):
                    if name.endswith((".pyc", ".pyo")):
                        continue
                    path = Path(directory, name)
                    path.resolve(strict=True).relative_to(root)
                    archive.write(path, (Path(agent) / path.relative_to(root)).as_posix())
        with ZipFile(staged) as archive:
            failed = archive.testzip()
            if failed:
                raise ValueError(f"Archive readback failed for {failed}")
        with staged.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        staged.replace(target)
        target.with_suffix(".zip.sha256").write_text(f"{digest}  {target.name}\n", encoding="ascii")
        return target
    finally:
        staged.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("agent", choices=["hermes", "openclaw"])
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    print(pack(args.root, args.output, args.agent))
