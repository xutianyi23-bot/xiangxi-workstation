"""Compile and run the Windows contracts without launching the application."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile

from build_windows import BUILD, ROOT, WIN, REFS, compiler_path, prepare_framework, mail_files


def test(args):
    compiler = compiler_path(args)
    BUILD.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="win-test-", dir=BUILD) as folder:
        prepare_framework(args, Path(folder))
        env = os.environ.copy()
        if args.with_mail:
            mail_files(args, compiler, Path(folder))
            env["XIANGXI_TEST_MAIL"] = folder
        exe = Path(folder) / "WindowsContracts.exe"
        flags = ["-nologo", "-noconfig", "-langversion:5", "-target:exe", "-main:WindowsContracts", "-codepage:65001", "-out:" + str(exe)]
        references = REFS[:]
        if args.framework:
            flags.append("-nostdlib")
            references.insert(0, "mscorlib")
        flags.extend("-r:" + str(Path(args.framework or "") / (ref + ".dll")) for ref in references)
        subprocess.run([str(compiler), *flags, str(ROOT / "tests/WindowsContracts.cs"),
                        *map(str, sorted(WIN.glob("*.cs")))], check=True)
        runner = [args.runner] if args.runner else ([] if os.name == "nt" else ["mono"])
        subprocess.run([*runner, str(exe)], check=True, cwd=ROOT, env=env)
        if args.public_catalog:
            flags[flags.index("-main:WindowsContracts")] = "-main:WindowsCatalog"
            subprocess.run([str(compiler), *flags, str(ROOT / "tests/WindowsCatalog.cs"),
                            *map(str, sorted(WIN.glob("*.cs")))], check=True)
            subprocess.run([*runner, str(exe)], check=True, cwd=ROOT, env=env)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compiler", help="Path to csc.exe or mcs")
    parser.add_argument("--framework", help="Directory containing .NET Framework reference assemblies")
    network = parser.add_mutually_exclusive_group()
    network.add_argument("--offline", action="store_true")
    network.add_argument("--public-catalog", action="store_true", help="Query public journal metadata using a fixed test ISSN")
    parser.add_argument("--packages", type=Path)
    parser.add_argument("--with-mail", action="store_true", help="Build and exercise the offline MIME reader")
    parser.add_argument("--runner", help="Optional Mono executable")
    test(parser.parse_args())
