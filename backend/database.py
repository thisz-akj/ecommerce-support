import os
import sqlite3
from pathlib import Path

DB = Path(os.getenv("STORE_DB_PATH", str(Path(__file__).parent / "store.sqlite3")))

def connect():
    connection = sqlite3.connect(DB, timeout=30)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection

