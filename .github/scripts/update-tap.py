"""Generate only the ToolAtlas cask and register it with the public tap."""
import json
import re
import sys
from pathlib import Path

tag = sys.argv[1]
if not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", tag):
    sys.exit("Invalid tag")
release = json.load(sys.stdin)
if release["draft"] or release["prerelease"] or release["tag_name"] != tag:
    sys.exit("Expected the latest public release")
asset = f"ToolAtlas-{tag}-macos-arm64.dmg"
matches = [a for a in release["assets"] if a["name"] == asset and a["state"] == "uploaded"]
if len(matches) != 1 or not re.fullmatch(r"sha256:[a-f0-9]{64}", matches[0].get("digest") or ""):
    sys.exit("Missing published DMG or invalid SHA-256")
checksum = matches[0]["digest"].split(":")[1]
cask = Path("Casks/toolatlas.rb")
if cask.exists():
    previous = re.search(r'^  version "([0-9.]+)"$', cask.read_text(), re.M)
    if not previous or tuple(map(int, previous[1].split("."))) > tuple(map(int, tag.split("."))):
        sys.exit("Refusing to downgrade or replace an unknown cask")
description = "Manage Homebrew packages, global tools and developer utilities"
cask.write_text(f'''cask "toolatlas" do
  version "{tag}"
  sha256 "{checksum}"

  url "https://github.com/Joynik/ToolAtlas/releases/download/#{{version}}/ToolAtlas-#{{version}}-macos-arm64.dmg"
  name "ToolAtlas"
  desc "{description}"
  homepage "https://github.com/Joynik/ToolAtlas"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on arch: :arm64
  depends_on macos: ">= :sequoia"

  app "ToolAtlas.app"

  postflight_steps do
    run "/usr/bin/xattr", args: ["-dr", "com.apple.quarantine", "{{{{appdir}}}}/ToolAtlas.app"]
  end
end
''')

# The tap's daily updater handles only third-party projects.
updater = Path("update-packages/update.sh")
script = updater.read_text()
if str(cask) not in script:
    marker = "    Casks/diycat.rb|"
    if script.count(marker) != 1:
        sys.exit("Review the daily updater exclusions")
    updater.write_text(script.replace(marker, marker + str(cask) + "|"))

readme = Path("README.md")
text = readme.read_text()
if "joynik/tap/toolatlas" not in text:
    marker = "| [virustotal]("
    if text.count(marker) != 1:
        sys.exit("Review the public cask table")
    row = f"| [toolatlas](https://github.com/Joynik/ToolAtlas) | {description} | `brew install --cask joynik/tap/toolatlas` |"
    readme.write_text(text.replace(marker, row + "\n" + marker))
