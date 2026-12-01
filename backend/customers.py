"""Customer sessions and transactional sample orders."""
import hashlib
import json
import secrets
import time
import sqlite3
from contextlib import closing
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, field_validator
from backend.database import connect

router = APIRouter(prefix="/customer")
bearer = HTTPBearer(auto_error=False)


def init_schema(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS customer_sessions (
      token_hash TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id),
      expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS customer_auth_attempts (created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id),
      request_id TEXT NOT NULL, request_hash TEXT NOT NULL,
      total_cents INTEGER NOT NULL CHECK(total_cents >= 0),
      status TEXT NOT NULL DEFAULT 'confirmed', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(customer_id, request_id));
    CREATE TABLE IF NOT EXISTS order_items (
      order_id TEXT NOT NULL REFERENCES orders(id), variant_id INTEGER NOT NULL REFERENCES variants(id),
      name TEXT NOT NULL, label TEXT NOT NULL, image_url TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0), unit_price_cents INTEGER NOT NULL CHECK(unit_price_cents >= 0),
      PRIMARY KEY(order_id, variant_id));
    CREATE TABLE IF NOT EXISTS exchanges (
      id INTEGER PRIMARY KEY, order_id TEXT NOT NULL, variant_id INTEGER NOT NULL,
      unit_number INTEGER NOT NULL CHECK(unit_number > 0),
      replacement_id INTEGER NOT NULL REFERENCES variants(id),
      status TEXT NOT NULL DEFAULT 'awaiting_return', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(order_id, variant_id) REFERENCES order_items(order_id, variant_id),
      UNIQUE(order_id, variant_id, unit_number));
    """)

    if "currency" not in {row["name"] for row in db.execute("PRAGMA table_info(orders)")}:
        db.execute("ALTER TABLE orders ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD'")

class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value):
        value = value.strip().lower()
        parts = value.split("@")
        if len(parts) != 2 or not parts[0] or "." not in parts[1] or any(c.isspace() for c in value):
            raise ValueError("Enter a valid email address")
        return value

class Registration(Credentials):
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value):
        if not value.strip():
            raise ValueError("Enter your name")
        return value.strip()

class OrderLine(BaseModel):
    variant_id: int = Field(gt=0, strict=True)
    quantity: int = Field(gt=0, le=100, strict=True)

class Checkout(BaseModel):
    request_id: UUID
    items: list[OrderLine] = Field(min_length=1, max_length=50)


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 600000).hex()


def throttle_auth():
    now = int(time.time())
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("DELETE FROM customer_auth_attempts WHERE created_at < ?", (now - 60,))
        if db.execute("SELECT COUNT(*) FROM customer_auth_attempts").fetchone()[0] >= 20:
            raise HTTPException(429, "Please wait one minute before trying again")
        db.execute("INSERT INTO customer_auth_attempts VALUES (?)", (now,))


def new_session(db, customer_id):
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    db.execute("DELETE FROM customer_sessions WHERE expires_at <= ?", (now,))
    db.execute("INSERT INTO customer_sessions VALUES (?, ?, ?)",
               (hashlib.sha256(token.encode()).hexdigest(), customer_id, now + 28800))
    return {"token": token}


def require_customer(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
    if credentials is None:
        raise HTTPException(401, "Sign in to continue")
    digest = hashlib.sha256(credentials.credentials.encode()).hexdigest()
    with closing(connect()) as db:
        customer = db.execute("""
          SELECT c.id, c.name, c.email FROM customers c JOIN customer_sessions s ON s.customer_id=c.id
          WHERE s.token_hash=? AND s.expires_at > ?
        """, (digest, int(time.time()))).fetchone()
    if customer is None:
        raise HTTPException(401, "Your session expired. Sign in again")
    return {**dict(customer), "session_hash": digest}

@router.post("/register")
def register(data: Registration):
    throttle_auth()
    salt = secrets.token_hex(16)
    hashed = password_hash(data.password, salt)
    with closing(connect()) as db, db:
        try:
            result = db.execute("INSERT INTO customers (email,name,salt,password_hash) VALUES (?,?,?,?)",
                                (data.email,data.name,salt,hashed))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Unable to create this account. Try signing in")
        return new_session(db, result.lastrowid)

@router.post("/login")
def login(data: Credentials):
    throttle_auth()
    with closing(connect()) as db, db:
        customer = db.execute("SELECT * FROM customers WHERE email=?", (data.email,)).fetchone()
        salt = customer["salt"] if customer else "0" * 32
        hashed = password_hash(data.password, salt)
        if customer is None or not secrets.compare_digest(hashed, customer["password_hash"]):
            raise HTTPException(401, "Email or password is incorrect")
        return new_session(db, customer["id"])

@router.get("/me")
def me(customer=Depends(require_customer)):
    return {key: customer[key] for key in ("name", "email")}

@router.post("/logout")
def logout(customer=Depends(require_customer)):
    with closing(connect()) as db, db:
        db.execute("DELETE FROM customer_sessions WHERE token_hash=?", (customer["session_hash"],))
    return {"ok": True}


def read_order(db, order_id, customer_id):
    order = db.execute("SELECT id,total_cents,status,created_at,currency,payment_id,expires_at FROM orders WHERE id=? AND customer_id=?",
                       (order_id,customer_id)).fetchone()
    if order is None:
        raise HTTPException(404, "Order not found")
    items = [dict(row, exchanges=[]) for row in db.execute("""
        SELECT variant_id,name,label,image_url,quantity,unit_price_cents
        FROM order_items WHERE order_id=?
    """, (order_id,))]
    by_variant = {item["variant_id"]: item for item in items}
    for row in db.execute("""
        SELECT e.id,e.variant_id,e.unit_number,e.status,e.created_at,v.label AS replacement_size
        FROM exchanges e JOIN variants v ON v.id=e.replacement_id
        WHERE e.order_id=? ORDER BY e.variant_id,e.unit_number
    """, (order_id,)):
        item = by_variant[row["variant_id"]]
        item["exchanges"].append(dict(row, original_size=item["label"]))
    for item in items:
        item["exchanged"] = len(item["exchanges"])
    return {**dict(order), "items": items, "sample_order": True}

@router.get("/orders")
def orders(customer=Depends(require_customer)):
    with closing(connect()) as db:
        ids = db.execute("SELECT id FROM orders WHERE customer_id=? ORDER BY created_at DESC,id DESC LIMIT 100", (customer["id"],)).fetchall()
        return [read_order(db,row["id"],customer["id"]) for row in ids]

@router.get("/orders/{order_id}")
def order_detail(order_id: str, customer=Depends(require_customer)):
    with closing(connect()) as db:
        return read_order(db,order_id,customer["id"])

class ExchangeConfirmation(BaseModel):
    order_id: str
    variant_id: int = Field(gt=0, strict=True)
    replacement_id: int = Field(gt=0, strict=True)
    unit_number: int = Field(gt=0, le=100, strict=True)


@router.post("/exchanges/confirm")
def confirm_exchange(data: ExchangeConfirmation, customer=Depends(require_customer)):
    unit = (data.order_id, data.variant_id, data.unit_number)
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        item = db.execute("""
            SELECT o.status,o.currency,i.quantity,i.label,i.unit_price_cents,v.product_id
            FROM orders o JOIN order_items i ON i.order_id=o.id
            JOIN variants v ON v.id=i.variant_id
            WHERE o.id=? AND i.variant_id=? AND o.customer_id=?
        """, (data.order_id, data.variant_id, customer["id"])).fetchone()
        if item is None:
            raise HTTPException(404, "Order item not found")
        existing = db.execute("""
            SELECT id,replacement_id,status FROM exchanges
            WHERE order_id=? AND variant_id=? AND unit_number=?
        """, unit).fetchone()
        if existing:
            if existing["replacement_id"] != data.replacement_id:
                raise HTTPException(409, "An exchange already exists for this unit. Refresh your orders.")
            return dict(existing)
        count = db.execute("SELECT COUNT(*) FROM exchanges WHERE order_id=? AND variant_id=?", unit[:2]).fetchone()[0]
        if (item["status"] not in ("paid", "confirmed") or data.unit_number > item["quantity"]
                or data.unit_number != count + 1):
            raise HTTPException(409, "This unit is unavailable for exchange. Refresh your orders.")
        reserved = db.execute("""
            UPDATE inventory SET reserved=reserved+1 WHERE on_hand>reserved AND variant_id IN (
                SELECT id FROM variants WHERE id=? AND id<>? AND product_id=? AND label<>?
                  AND price_cents=? AND currency=?)
        """, (data.replacement_id, data.variant_id, item["product_id"], item["label"],
              item["unit_price_cents"], item["currency"]))
        if reserved.rowcount != 1:
            raise HTTPException(409, "This size is unavailable at the original price. Refresh your orders.")
        exchange = db.execute("""
            INSERT INTO exchanges (order_id,variant_id,unit_number,replacement_id) VALUES (?,?,?,?)
            RETURNING id,replacement_id,status
        """, (*unit, data.replacement_id)).fetchone()
        return dict(exchange)


def prepare_order(data: Checkout, customer):
    quantities = {}
    for item in data.items:
        quantities[item.variant_id] = quantities.get(item.variant_id, 0) + item.quantity
    if any(quantity > 100 for quantity in quantities.values()):
        raise HTTPException(422, "Maximum quantity per product is 100")
    request_hash = hashlib.sha256(json.dumps(sorted(quantities.items())).encode()).hexdigest()
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        existing = db.execute("SELECT id,request_hash FROM orders WHERE customer_id=? AND request_id=?",
                              (customer["id"],str(data.request_id))).fetchone()
        if existing:
            if existing["request_hash"] != request_hash:
                raise HTTPException(409, "This checkout request was already used for a different bag")
            return read_order(db,existing["id"],customer["id"])
        lines = []
        for variant_id, quantity in sorted(quantities.items()):
            row = db.execute("""SELECT v.*,p.name,p.image_url,i.on_hand,i.reserved
              FROM variants v JOIN products p ON p.id=v.product_id
              JOIN inventory i ON i.variant_id=v.id WHERE v.id=?""", (variant_id,)).fetchone()
            if row is None:
                raise HTTPException(409, "A product in your bag is no longer available")
            if quantity > row["on_hand"] - row["reserved"]:
                raise HTTPException(409, f"Insufficient stock for {row['name']}. Update your bag and try again")
            lines.append((row, quantity))
        order_id = "FT-" + secrets.token_hex(6).upper()
        currencies = {row["currency"] for row, _ in lines}
        if len(currencies) != 1:
            raise HTTPException(409, "Products must use the same currency")
        currency = currencies.pop()
        total = sum(row["price_cents"] * quantity for row, quantity in lines)
        db.execute("INSERT INTO orders (id,customer_id,request_id,request_hash,total_cents,currency,status,expires_at) VALUES (?,?,?,?,?,?,?,?)",
                   (order_id,customer["id"],str(data.request_id),request_hash,total,currency,"pending_payment",int(time.time()) + 900))
        for row, quantity in lines:
            db.execute("INSERT INTO order_items VALUES (?,?,?,?,?,?,?)",
                       (order_id,row["id"],row["name"],row["label"],row["image_url"],quantity,row["price_cents"]))
            db.execute("UPDATE inventory SET reserved=reserved+? WHERE variant_id=?", (quantity,row["id"]))
        return read_order(db,order_id,customer["id"])
