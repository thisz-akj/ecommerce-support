from backend.config import load_environment
load_environment()

import os
import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path

from fastapi import FastAPI, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
import hashlib
import secrets
import time

from backend.database import connect
from backend.payments import router as payment_router, init_payments, expire_reservations
from backend.customers import router as customer_router, init_schema
PRODUCTS = [
 ("Trailhead Pack", "Bags", 8900, "A lightweight everyday pack with a padded laptop sleeve and room for the long way home.", "photo-1553062407-98eeb64c6a62", "22L", 18),
 ("Alpine Daypack", "Bags", 11900, "Built for mountain mornings. Adjustable straps and generous storage keep your essentials close.", "photo-1622260614153-03223fb72052", "30L", 12),
 ("Ridge Runner", "Footwear", 13500, "Comfortable trail shoes with a grippy sole for changing terrain.", "photo-1542291026-7eec264c27ff", "US 9", 8),
 ("Everyday Runner", "Footwear", 9500, "An easy, lightweight shoe for city walks and weekend escapes.", "photo-1549298916-b41d501d3772", "US 10", 23),
 ("Field Watch", "Accessories", 7900, "A clean, readable everyday watch with an adjustable strap.", "photo-1524805444758-089113d48a6d", "One size", 7),
 ("Summit Sunglasses", "Accessories", 4900, "Lightweight frames for brighter days outdoors. Includes a protective pouch.", "photo-1511499767150-a48a237f0083", "One size", 21),
 ("Weekend Duffel", "Bags", 9900, "Your grab-and-go bag for a few days away, with an easy-access main compartment.", "photo-1553062407-98eeb64c6a62", "40L", 4),
 ("Everyday Cap", "Accessories", 2900, "A comfortable cotton cap with an adjustable back closure.", "photo-1588850561407-ed78c282e89b", "Adjustable", 16),
]

@asynccontextmanager
async def lifespan(app):
    with closing(connect()) as db, db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS products (
          id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
          description TEXT NOT NULL, image_url TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS variants (
          id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
          sku TEXT NOT NULL UNIQUE, label TEXT NOT NULL,
          price_cents INTEGER NOT NULL CHECK(price_cents >= 0),
          currency TEXT NOT NULL DEFAULT 'USD');
        CREATE TABLE IF NOT EXISTS inventory (
          variant_id INTEGER PRIMARY KEY REFERENCES variants(id),
          on_hand INTEGER NOT NULL CHECK(on_hand >= 0),
          reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved >= 0 AND reserved <= on_hand));
        """)
        db.executescript("""
        CREATE TABLE IF NOT EXISTS staff_sessions (
          token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS inventory_history (
          id INTEGER PRIMARY KEY, variant_id INTEGER NOT NULL REFERENCES variants(id),
          previous_quantity INTEGER NOT NULL, new_quantity INTEGER NOT NULL,
          reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        """)
        init_schema(db)
        init_payments(db)
        for index, (name, category, price, description, photo, label, stock) in enumerate(PRODUCTS, 1):
            db.execute("INSERT OR IGNORE INTO products VALUES (?, ?, ?, ?, ?)",
                       (index, name, category, description, f"https://images.unsplash.com/{photo}?auto=format&fit=crop&w=700&q=80"))
            db.execute("INSERT OR IGNORE INTO variants VALUES (?, ?, ?, ?, ?, ?)",
                       (index, index, f"FIELD-{index:03}", label, price, "USD"))
            db.execute("INSERT OR IGNORE INTO inventory VALUES (?, ?, 0)", (index, stock))
        db.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)")
        if not db.execute("SELECT 1 FROM schema_migrations WHERE name='inr_catalog'").fetchone():
            prices = [349900, 499900, 599900, 399900, 299900, 149900, 449900, 79900]
            for index, price in enumerate(prices, 1):
                db.execute("UPDATE variants SET currency='INR', price_cents=? WHERE sku=?", (price, f"FIELD-{index:03}"))
            db.execute("INSERT INTO schema_migrations VALUES ('inr_catalog')")

        # Give the two seeded footwear products a second purchasable size.
        for index, label in [(3, "US 10"), (4, "US 9")]:
            sku = f"FIELD-{index:03}-ALT"
            db.execute("""
                INSERT OR IGNORE INTO variants (product_id, sku, label, price_cents, currency)
                SELECT product_id, ?, ?, price_cents, currency FROM variants WHERE sku=?
            """, (sku, label, f"FIELD-{index:03}"))
            db.execute("""
                INSERT OR IGNORE INTO inventory (variant_id, on_hand)
                SELECT id, 5 FROM variants WHERE sku=?
            """, (sku,))

    yield

app = FastAPI(title="E-commerce Support API", lifespan=lifespan)
from backend.support import router as support_router
app.include_router(support_router)
app.include_router(customer_router)
app.include_router(payment_router)

@app.get("/health")
def health():
    return {"status": "ok"}

@app.get("/products")
def products():
    expire_reservations()
    with closing(connect()) as db:
        return [dict(row) for row in db.execute("""
          SELECT p.*, v.id AS variant_id, v.sku, v.label, v.price_cents, v.currency,
                 i.on_hand - i.reserved AS available
          FROM products p JOIN variants v ON v.product_id = p.id
          JOIN inventory i ON i.variant_id = v.id ORDER BY p.id
        """)]


bearer = HTTPBearer(auto_error=False)
login_attempts = []

class Login(BaseModel):
    password: str = Field(min_length=1, max_length=256)

class StockChange(BaseModel):
    on_hand: int = Field(ge=0, le=1000000, strict=True)
    expected_on_hand: int = Field(ge=0, strict=True)
    reason: str = Field(min_length=3, max_length=200)


def require_staff(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
    if credentials is None:
        raise HTTPException(401, "Please sign in")
    digest = hashlib.sha256(credentials.credentials.encode()).hexdigest()
    with closing(connect()) as db:
        session = db.execute("SELECT expires_at FROM staff_sessions WHERE token_hash = ?", (digest,)).fetchone()
    if session is None or session["expires_at"] <= time.time():
        raise HTTPException(401, "Session expired. Please sign in again")
    return digest

@app.post("/staff/login")
def login(data: Login):
    now = time.time()
    login_attempts[:] = [stamp for stamp in login_attempts if now - stamp < 60]
    if len(login_attempts) >= 10:
        raise HTTPException(429, "Too many attempts. Wait one minute")
    login_attempts.append(now)
    password = os.getenv("STAFF_PASSWORD")
    if not password:
        raise HTTPException(503, "Staff access has not been configured")
    if not secrets.compare_digest(data.password.encode(), password.encode()):
        raise HTTPException(401, "Incorrect password")
    token = secrets.token_urlsafe(32)
    with closing(connect()) as db, db:
        db.execute("DELETE FROM staff_sessions WHERE expires_at <= ?", (int(now),))
        db.execute("INSERT INTO staff_sessions VALUES (?, ?)",
                   (hashlib.sha256(token.encode()).hexdigest(), int(now) + 28800))
    return {"token": token}

@app.post("/staff/logout")
def logout(digest: str = Depends(require_staff)):
    with closing(connect()) as db, db:
        db.execute("DELETE FROM staff_sessions WHERE token_hash = ?", (digest,))
    return {"ok": True}

@app.get("/staff/inventory")
def inventory(digest: str = Depends(require_staff)):
    with closing(connect()) as db:
        items = [dict(row) for row in db.execute("""
          SELECT p.name, p.image_url, p.category, v.id AS variant_id, v.sku, v.label,
                 v.price_cents, v.currency, i.on_hand, i.reserved, i.on_hand-i.reserved AS available
          FROM products p JOIN variants v ON v.product_id=p.id
          JOIN inventory i ON i.variant_id=v.id ORDER BY p.id
        """)]
        history = [dict(row) for row in db.execute("""
          SELECT h.*, v.sku FROM inventory_history h JOIN variants v ON v.id=h.variant_id
          ORDER BY h.id DESC LIMIT 30
        """)]
    return {"items": items, "history": history}

@app.patch("/staff/inventory/{variant_id}")
def update_stock(variant_id: int, data: StockChange, digest: str = Depends(require_staff)):
    reason = data.reason.strip()
    if len(reason) < 3:
        raise HTTPException(422, "Provide a reason for this stock adjustment")
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM inventory WHERE variant_id = ?", (variant_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "Product variant not found")
        if data.on_hand < row["reserved"]:
            raise HTTPException(409, "Quantity cannot be below reserved stock")
        if data.on_hand == row["on_hand"]:
            return {"ok": True}
        if data.expected_on_hand != row["on_hand"]:
            raise HTTPException(409, "Stock changed since you opened this page. Refresh and try again")
        db.execute("UPDATE inventory SET on_hand = ? WHERE variant_id = ?", (data.on_hand, variant_id))
        db.execute("INSERT INTO inventory_history (variant_id, previous_quantity, new_quantity, reason) VALUES (?, ?, ?, ?)",
                   (variant_id, row["on_hand"], data.on_hand, reason))
    return {"ok": True}
