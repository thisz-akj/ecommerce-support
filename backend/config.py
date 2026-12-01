import os
from pathlib import Path

def load_environment():
    root = Path(__file__).resolve().parent.parent
    for name in (".env", ".env.staff", ".env.payments"):
        path = root / name
        if not path.exists():
            continue
        for line in path.read_text().splitlines():
            if "=" not in line or line.lstrip().startswith("#"):
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))
