"""Build-time adaptation of the pinned NuGet tools folder. Run with -I -B."""
import base64
import csv
import hashlib
import sys
from pathlib import Path

import pip
from pip._vendor.distlib.scripts import ScriptMaker

home = Path(sys.executable).parent
site = home / "Lib" / "site-packages"
if sys.version_info[:3] != (3, 13, 17) or pip.__version__ != "26.2.2":
    raise RuntimeError("Unexpected bundled Python or pip version")

# The NuGet package ships pip without its console launchers. distlib resolves
# <launcher_dir> at execution time, including when the USB drive letter changes.
maker = ScriptMaker(None, str(home))
maker.variants = {""}
maker.executable = r"<launcher_dir>\python.exe"
for name in ("pip", "pip3"):
    maker.make(f"{name} = pip._internal.cli.main:main")

# Use that same relative launcher feature for new console scripts installed
# into the portable user scheme. Leave other install schemes untouched.
module = "pip/_internal/operations/install/wheel.py"
source = site / module
marker = "    maker = PipScriptMaker(None, scheme.scripts)"
text = source.read_text(encoding="utf-8")
if text.count(marker) != 1:
    raise RuntimeError("Unexpected pip launcher implementation")
extra = r'''
    # Pi Desktop Portable: resolve this user's scripts relative to App/Python.
    if script_executable is None and os.environ.get("PYTHONUSERBASE"):
        portable = Path(os.environ["PYTHONUSERBASE"]) / "Python313" / "Scripts"
        if Path(scheme.scripts) == portable and Path(sys.executable).parent == portable.parents[3] / "App" / "Python":
            script_executable = r"<launcher_dir>\..\..\..\..\App\Python\python.exe"
'''
source.write_text(text.replace(marker, marker + extra), encoding="utf-8", newline="\n")

# Keep the wheel's installation manifest consistent with the packaged files.
record = site / f"pip-{pip.__version__}.dist-info" / "RECORD"
with record.open(encoding="utf-8", newline="") as stream:
    rows = [row for row in csv.reader(stream) if row[0] != module and not row[0].startswith("../../bin/pip")]
for name in (module, "../../pip.exe", "../../pip3.exe"):
    data = (site / name).read_bytes()
    digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
    rows.append((name, f"sha256={digest}", len(data)))
with record.open("w", encoding="utf-8", newline="") as stream:
    csv.writer(stream).writerows(rows)
