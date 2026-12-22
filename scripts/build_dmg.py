"""Package and verify the two previously built universal macOS apps."""
import argparse
import filecmp
import os
from pathlib import Path
import plistlib
import re
import subprocess
import tempfile

from dmgbuild import build_dmg
from ds_store import DSStore

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
PRODUCTS = {
    "main": ("macos", "相析", BUILD),
    "paper": ("paper-station", "相析-论文工作站", BUILD / "paper-station")
}


def run(*args):
    subprocess.run(list(map(str, args)), check=True)


def check_app(app, expected):
    run("codesign", "--verify", "--deep", "--strict", "--all-architectures", app)
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    for key in ["CFBundleIdentifier", "CFBundleExecutable", "CFBundleShortVersionString", "CFBundleVersion"]:
        if info[key] != expected[key]:
            raise ValueError("Application metadata mismatch: " + key)
    program = app / "Contents/MacOS" / info["CFBundleExecutable"]
    run("lipo", program, "-verify_arch", "arm64", "x86_64")
    web = app / "Contents/Resources/web"
    page = (web / "index.html").read_text(encoding="utf-8")
    if f'content="{info["CFBundleShortVersionString"]}"' not in page:
        raise ValueError("Missing version in the UI")
    for asset in re.findall(r'(?:src|href)="([^"]+)"', page):
        if not (web / asset).is_file():
            raise FileNotFoundError(asset)


def check_dmg(image, source, info, positions, temporary):
    run("hdiutil", "verify", "-quiet", image)
    volume = temporary / "volume"
    volume.mkdir()
    run("hdiutil", "attach", "-quiet", "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", volume, image)
    try:
        if os.readlink(volume / "Applications") != "/Applications":
            raise ValueError("Invalid destination link")
        with DSStore.open(str(volume / ".DS_Store"), "r") as layout:
            for item, pos in positions.items():
                if tuple(layout[item]["Iloc"]) != pos:
                    raise ValueError("Unexpected icon position: " + item)
        if not (volume / ".background.tiff").is_file():
            raise FileNotFoundError("Missing Retina background")
        app = volume / source.name
        check_app(app, info)
        # Model the Finder copy in a disposable directory, never in /Applications.
        installed = temporary / "install" / source.name
        run("ditto", app, installed)
        check_app(installed, info)
        for file in source.rglob("*"):
            if file.is_file() and not filecmp.cmp(file, installed / file.relative_to(source), shallow=False):
                raise ValueError("File changed during installation: " + str(file))
    finally:
        run("hdiutil", "detach", "-quiet", volume)


def package(key, output, art):
    base, title, built = PRODUCTS[key]
    info = plistlib.loads((ROOT / base / "Info.plist").read_bytes())
    version = info["CFBundleShortVersionString"]
    app = built / version / (title + ".app")
    check_app(app, info)
    positions = {app.name: (165, 194), "Applications": (515, 194)}
    with tempfile.TemporaryDirectory(prefix="dmg-", dir=output) as folder:
        temporary = Path(folder)
        run(art, temporary, title, version)
        image = temporary / f"{title}-{version}-macOS-通用版.dmg"
        build_dmg(str(image), title + " " + version, settings={
            "format": "UDZO", "filesystem": "HFS+", "files": [str(app)],
            "symlinks": {"Applications": "/Applications"},
            "icon": str(app / "Contents/Resources/Workspace.icns"),
            "background": str(temporary / "installer.png"),
            "icon_locations": positions, "window_rect": ((130, 130), (680, 398)),
            "icon_size": 112, "text_size": 14, "default_view": "icon-view",
            "show_toolbar": False, "show_sidebar": False, "show_status_bar": False,
        })
        check_dmg(image, app, info, positions, temporary)
        result = output / image.name
        image.replace(result)
        print(f"镜像、快捷方式、双架构签名和模拟安装校验通过  {result}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--product", choices=[*PRODUCTS, "both"], default="both")
    parser.add_argument("--output", type=Path, default=BUILD / "macOS")
    args = parser.parse_args()
    target = args.output.resolve()
    target.mkdir(parents=True, exist_ok=True)
    (BUILD / "swift-cache").mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="art-", dir=BUILD) as tools:
        executable = Path(tools) / "InstallerArt"
        run("swiftc", "-module-cache-path", BUILD / "swift-cache", ROOT / "scripts/InstallerArt.swift", "-o", executable)
        for product in (PRODUCTS if args.product == "both" else [args.product]):
            package(product, target, executable)
