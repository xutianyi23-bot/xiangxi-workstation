"""Build self-contained application payloads for Windows x64 using .NET Framework or Mono."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
PAPER = ROOT / "paper-station"
WIN = ROOT / "windows"
BUILD = ROOT / "build"
PRODUCTS = {"main": ("相析", "1.0.9"), "paper": ("相析-论文工作站", "0.2.3")}
REFS = ["System.Xml", "System.Xml.Linq", "System", "System.Core", "System.Windows.Forms", "System.Drawing",
        "System.Web.Extensions", "System.Net.Http", "System.Security", "System.IO.Compression",
        "Microsoft.CSharp", "System.Data", "System.Speech"]
SDK_FILES = ["lib/net462/Microsoft.Web.WebView2.Core.dll", "lib/net462/Microsoft.Web.WebView2.WinForms.dll",
             "runtimes/win-x64/native/WebView2Loader.dll"]


def checked_package(args, name, settings):
    vendor = ROOT / "vendor"
    cache = args.packages or (vendor if vendor.is_dir() else BUILD / "windows-packages")
    cache.mkdir(parents=True, exist_ok=True)
    version = settings["version"]
    filename = f"{name}.{version}.nupkg"
    sdk = getattr(args, "sdk", None) if name == "microsoft.web.webview2" else None
    path = sdk or cache / filename
    if path.exists():
        body = path.read_bytes()
    elif args.offline or sdk:
        raise FileNotFoundError("缺少离线组件 " + str(path))
    else:
        url = f"https://api.nuget.org/v3-flatcontainer/{name}/{version}/{filename}"
        with urllib.request.urlopen(url, timeout=90) as req:
            body = req.read(32 * 1024 * 1024)
    if hashlib.sha256(body).hexdigest() != settings["sha256"]:
        raise ValueError("组件校验失败 " + filename)
    if not path.exists():
        path.write_bytes(body)
    return zipfile.ZipFile(io.BytesIO(body))


def compiler_path(args):
    if args.compiler:
        return args.compiler
    if os.name == "nt":
        native = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
        if native.is_file():
            return native
    compiler = shutil.which("mcs") or shutil.which("csc")
    if not compiler:
        raise SystemExit("需要 .NET Framework C# 编译器或 Mono。")
    return compiler


def prepare_framework(args, tmp):
    if args.framework:
        args.framework = Path(args.framework).resolve()
    else:
        metadata = json.loads((WIN / "framework.json").read_text(encoding="utf-8"))
        args.framework = tmp / "reference"
        args.framework.mkdir()
        with checked_package(args, *next(iter(metadata.items()))) as package:
            for ref in ["mscorlib", *REFS]:
                filename = ref + ".dll"
                data = package.read("build/.NETFramework/v4.8/" + filename)
                (args.framework / filename).write_bytes(data)
    for ref in ["mscorlib", *REFS]:
        if not (args.framework / (ref + ".dll")).is_file():
            raise FileNotFoundError("缺少 .NET Framework 4.8 引用程序集 " + ref)


def dependency_files(args, folder=WIN, subdir="Pdf"):
    packages = json.loads((folder / "packages.json").read_text(encoding="utf-8"))
    assets = {}
    for name, settings in packages.items():
        sdk = name == "microsoft.web.webview2"
        with checked_package(args, name, settings) as package:
            dlls = SDK_FILES if sdk else [p for p in package.namelist()
                if p.startswith("lib/" + settings["target"] + "/") and p.endswith(".dll")]
            if not dlls:
                raise ValueError("组件缺少 .NET Framework 文件 " + filename)
            for dll in dlls:
                assets[("WebView2/" if sdk else subdir + "/") + Path(dll).name] = package.read(dll)
    return assets


def mail_files(args, compiler, stage):
    assets = dependency_files(args, WIN / "mail", "Mail")
    for name, data in assets.items():
        path = stage / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    output = stage / "Mail/Xiangxi.Mail.dll"
    flags = ["-nologo", "-noconfig", "-langversion:5", "-target:library", "-optimize+", "-codepage:65001", "-out:" + str(output)]
    refs = ["System", "System.Core", "System.Xml"]
    if args.framework:
        flags.append("-nostdlib")
        refs.insert(0, "mscorlib")
    flags.extend("-r:" + str(Path(args.framework or "") / (ref + ".dll")) for ref in refs)
    flags.extend("-r:" + str(stage / "Mail" / (ref + ".dll")) for ref in
                 ["MailKit", "MimeKit.Core", "Microsoft.Bcl.AsyncInterfaces", "System.Threading.Tasks.Extensions", "System.Memory"])
    subprocess.run([str(compiler), *flags, str(WIN / "mail/Reader.cs")], check=True)
    assets["Mail/Xiangxi.Mail.dll"] = output.read_bytes()
    assets["Mail/packages.json"] = (WIN / "mail/packages.json").read_bytes()
    return assets


def resources(key, args):
    base = PAPER / "web" if key == "paper" else WEB
    title, version = PRODUCTS[key]
    index = (base / "index.html").read_text(encoding="utf-8")
    index = index.replace("</head>", f'<meta name="application-version" content="{version}"></head>')
    index = index.replace('<script src=', '<script src="windows-bridge.js"></script><script src=', 1)
    assets = {"web/index.html": index.encode("utf-8"), "web/windows-bridge.js": (WIN / "bridge.js").read_bytes()}
    for asset in set(re.findall(r'(?:src|href)="([\w.-]+)"', index)) | {"xiangxi.svg"}:
        if asset == "windows-bridge.js":
            continue
        path = base / asset
        if not path.exists():
            path = WEB / asset
        if asset == "interface-catalogue.js":
            head, data = path.read_text(encoding="utf-8").split("const interfaceCatalogue = ", 1)
            rows = json.loads(data.strip().rstrip(";"))
            if key == "paper":
                rows.extend(json.loads((PAPER / "interface-rows.json").read_text(encoding="utf-8")))
            # Only text in the locale catalogue is rewritten here. Keep accessOS and
            # platform guards intact in executable JavaScript.
            adapted = {}
            for row in rows:
                mapped = [v.replace("macOS", "Windows").replace("Mac App", "Windows 应用")
                          .replace("整台 Mac", "整台电脑").replace("Mac", "PC") for v in row]
                if any("钥匙串" in v or "Keychain" in v or "Windows 14+" in v for v in mapped):
                    continue
                adapted[mapped[0]] = mapped
            for row in json.loads((WIN / "interface-rows.json").read_text(encoding="utf-8")):
                if len(row) != 7 or not all(row):
                    raise ValueError("Windows 语言表不完整")
                adapted[row[0]] = row
            table = json.dumps(list(adapted.values()), ensure_ascii=False, separators=(",", ":"))
            assets["web/" + asset] = (head + "const interfaceCatalogue = " + table + ";\n").encode("utf-8")
        else:
            assets["web/" + asset] = path.read_bytes()
    # Keep the source UI shared with the Mac release. Adapt only displayed copy
    # and corresponding locale keys, never platform detection or RPC identifiers.
    labels = {"Mac App": "Windows 应用", "Mac 论文工作区": "论文工作区", "程序坞": "任务栏",
              "Mac 钥匙串": "当前 Windows 账户的加密存储", "本机钥匙串": "当前 Windows 账户的加密存储",
              "授权码已保存至钥匙串": "授权码已在当前账户加密保存", "Mac Keychain": "Windows protected storage"}
    for name, contents in list(assets.items()):
        if name.endswith((".html", ".js")):
            for before, after in labels.items():
                contents = contents.replace(before.encode("utf-8"), after.encode("utf-8"))
            assets[name] = contents
    for name in ("provider-page.js", "provider-session.js"):
        assets[name] = (WEB / name).read_bytes()
    for name in ("prompts.json", "使用说明.txt", "packages.json", "ReportBase.pptx", "WordRevision.schema.json"):
        assets[name] = (WIN / name).read_bytes()
    for file in (WIN / "licenses").glob("*.txt"):
        assets["licenses/" + file.name] = file.read_bytes()
    assets["LICENSE.md"] = (ROOT / "LICENSE.md").read_bytes()
    for path in list((ROOT / "tests").glob("*-smoke.js")) + [ROOT / "tests/webkit-helpers.js"]:
        if path.name.startswith("station") and key == "main":
            continue
        assets["tests/" + path.name] = path.read_bytes()
    for file in (WIN / "fixtures").glob("*"):
        if file.is_file():
            assets["tests/" + file.name] = file.read_bytes()
    return assets


def main(args):
    compiler = compiler_path(args)
    BUILD.mkdir(exist_ok=True)
    target = args.output or BUILD / "Windows-x64"
    target.mkdir(parents=True, exist_ok=True)
    shared = dependency_files(args)
    with tempfile.TemporaryDirectory(prefix="win-", dir=BUILD) as stage:
        tmp = Path(stage)
        prepare_framework(args, tmp)
        for key in (PRODUCTS if args.product == "both" else [args.product]):
            title, version = PRODUCTS[key]
            payload = tmp / "application.zip"
            contents = {**shared, **resources(key, args)}
            if key == "main":
                contents.update(mail_files(args, compiler, tmp))
            with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
                for name, data in sorted(contents.items()):
                    entry = zipfile.ZipInfo(name)
                    archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
            with zipfile.ZipFile(payload) as archive:
                if archive.testzip() or "web/index.html" not in archive.namelist():
                    raise ValueError("资源包校验失败")
            info = tmp / "Version.cs"
            info.write_text(''.join('[assembly: System.Reflection.Assembly'+k+'("'+v+'")]\n' for k, v in
                (("Title",title),("Product",title),("Version",version+".0"),("FileVersion",version+".0"))), encoding="utf-8")
            exe = tmp / (title + ".exe")
            flags = ["-nologo", "-noconfig", "-langversion:5", "-optimize+", "-platform:x64", "-target:winexe", "-codepage:65001",
                     "-win32icon:" + str(WIN / "xiangxi.ico"), "-out:" + str(exe), "-resource:" + str(payload) + ",Xiangxi.App"]
            if key == "paper":
                flags.append("-define:PAPER_STATION")
            refs = REFS[:]
            if args.framework:
                flags.append("-nostdlib")
                refs.insert(0, "mscorlib")
            for ref in refs:
                flags.append("-r:" + str(Path(args.framework or "") / (ref + ".dll")))
            subprocess.run([str(compiler), *flags, str(info), *map(str, sorted(WIN.glob("*.cs")))], check=True)
            if not exe.read_bytes().startswith(b"MZ"):
                raise ValueError("未生成 Windows 应用")
            path = target / exe.name
            # A caller can choose another volume for --output.
            with tempfile.TemporaryDirectory(prefix="publish-", dir=target) as publish:
                staged = Path(publish) / exe.name
                shutil.copyfile(exe, staged)
                os.replace(staged, path)
            print(version, path, hashlib.sha256(path.read_bytes()).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compiler")
    parser.add_argument("--framework")
    parser.add_argument("--sdk", type=Path)
    parser.add_argument("--packages", type=Path)
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--product", choices=["main","paper","both"], default="both")
    main(parser.parse_args())
