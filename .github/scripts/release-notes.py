"""Validate the version and extract only this tag's public changelog section."""
import json
import re
import sys
from pathlib import Path

tag = sys.argv[1]
if not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", tag):
    sys.exit("Expected MAJOR.MINOR.PATCH without a prefix")
config = json.loads(Path("src-tauri/tauri.conf.json").read_text())
if config["version"] != tag:
    sys.exit("Tag and Tauri version differ")
manifest = Path("src-tauri/Cargo.toml").read_text().split("[package]", 1)[1].split("\n[", 1)[0]
if not re.search(rf'^version\s*=\s*"{re.escape(tag)}"\s*$', manifest, re.M):
    sys.exit("Tag and Cargo version differ")
sections = re.split(r"^## ", Path("CHANGELOG.md").read_text(), flags=re.M)
releases = [s for s in sections[1:] if not s.startswith("Unreleased\n")]
if not releases or not re.match(rf"{re.escape(tag)} — \d{{4}}-\d{{2}}-\d{{2}}\n", releases[0]):
    sys.exit("Expected the newest dated changelog entry to match the tag")
notes = releases[0].partition("\n")[2].strip()
if not notes:
    sys.exit("Empty release notes")
print(notes)
