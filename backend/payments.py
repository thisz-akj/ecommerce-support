"""Razorpay test checkout. Only captured, matching payments can settle orders."""
import base64
import hashlib
import hmac
import json
import os
import time
import urllib.error
import urllib.request
from contextlib import closing

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from backend.database import connect
from backend.customers import Checkout, prepare_order, require_customer, read_order

router = APIRouter()


def init_payments(db):
    columns = {row["name"] for row in db.execute("PRAGMA table_info(orders)")}
    for name, declaration in {
        "razorpay_order_id": "TEXT", "payment_id": "TEXT", "expires_at": "INTEGER",
    }.items():
        if name not in columns:
            db.execute(f"ALTER TABLE orders ADD COLUMN {name} {declaration}")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS gateway_order_unique ON orders(razorpay_order_id)")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS gateway_payment_unique ON orders(payment_id)")


def credentials():
    key = os.getenv("RAZORPAY_KEY_ID", "")
    secret = os.getenv("RAZORPAY_KEY_SECRET", "")
    if not key.startswith("rzp_test_") or not secret:
        raise HTTPException(503, "Test payments have not been configured")
    return key, secret


def gateway(path, payload=None):
    key, secret = credentials()
    auth = base64.b64encode(f"{key}:{secret}".encode()).decode()
    request = urllib.request.Request(
        "https://api.razorpay.com/v1/" + path,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"Authorization": "Basic " + auth, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=12) as response:
            return json.load(response)
    except (urllib.error.URLError, TimeoutError, ValueError):
        raise HTTPException(502, "Payment provider is temporarily unavailable. Retry or check the order status")


def release(db, order, status):
    if order["status"] != "pending_payment":
        return
    for line in db.execute("SELECT variant_id,quantity FROM order_items WHERE order_id=?", (order["id"],)).fetchall():
        db.execute("UPDATE inventory SET reserved=reserved-? WHERE variant_id=?", (line["quantity"],line["variant_id"]))
    db.execute("UPDATE orders SET status=? WHERE id=?", (status,order["id"]))


def expire_reservations():
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        for order in db.execute("SELECT * FROM orders WHERE status='pending_payment' AND expires_at<=?", (int(time.time()),)).fetchall():
            release(db, order, "expired")


class OrderReference(BaseModel):
    order_id: str = Field(pattern=r"^FT-[A-F0-9]{12}$")

class Verification(OrderReference):
    razorpay_payment_id: str = Field(pattern=r"^pay_[A-Za-z0-9]+$")
    razorpay_signature: str = Field(pattern=r"^[a-f0-9]{64}$")


def owned_order(order_id, customer):
    with closing(connect()) as db:
        row = db.execute("SELECT * FROM orders WHERE id=? AND customer_id=?", (order_id,customer["id"])).fetchone()
    if row is None:
        raise HTTPException(404, "Order not found")
    return row


def checkout_options(order_id, customer):
    key, _ = credentials()
    expire_reservations()
    # Serialize provider order creation so simultaneous retries reuse the same order.
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM orders WHERE id=? AND customer_id=?", (order_id,customer["id"])).fetchone()
        if row is None:
            raise HTTPException(404, "Order not found")
        if row["status"] != "pending_payment":
            return {"order": read_order(db,order_id,customer["id"])}
        gateway_id = row["razorpay_order_id"]
        if not gateway_id:
            provider_order = gateway("orders", {"amount": row["total_cents"], "currency": row["currency"], "receipt": order_id})
            gateway_id = provider_order.get("id", "")
            if not gateway_id.startswith("order_") or provider_order.get("amount") != row["total_cents"] or provider_order.get("currency") != row["currency"]:
                raise HTTPException(502, "Unexpected payment provider response")
            db.execute("UPDATE orders SET razorpay_order_id=? WHERE id=?", (gateway_id,order_id))
        return {"order": read_order(db,order_id,customer["id"]), "checkout": {
            "key": key, "order_id": gateway_id, "amount": row["total_cents"], "currency": row["currency"],
        }}

@router.post("/customer/payments/start")
def start(data: Checkout, customer=Depends(require_customer)):
    credentials()
    expire_reservations()
    order = prepare_order(data,customer)
    return checkout_options(order["id"],customer)

@router.post("/customer/payments/resume")
def resume(data: OrderReference, customer=Depends(require_customer)):
    return checkout_options(data.order_id,customer)


def settle(payment):
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        order = db.execute("SELECT * FROM orders WHERE razorpay_order_id=?", (payment.get("order_id"),)).fetchone()
        if order is None:
            raise HTTPException(404, "Payment order not found")
        if payment.get("amount") != order["total_cents"] or payment.get("currency") != order["currency"]:
            raise HTTPException(409, "Payment amount or currency does not match")
        if payment.get("status") != "captured" or payment.get("captured") is not True:
            return read_order(db,order["id"],order["customer_id"])
        if payment.get("amount_refunded", 0) != 0:
            raise HTTPException(409, "This payment has a refund and requires review")
        if order["payment_id"]:
            if order["payment_id"] != payment["id"]:
                raise HTTPException(409, "Order already has a different payment")
            return read_order(db,order["id"],order["customer_id"])
        lines = db.execute("SELECT l.*,i.on_hand,i.reserved FROM order_items l JOIN inventory i ON i.variant_id=l.variant_id WHERE l.order_id=?", (order["id"],)).fetchall()
        held = order["status"] == "pending_payment"
        available = all(line["quantity"] <= line["on_hand"] - line["reserved"] for line in lines)
        # A delayed capture after expiry must not oversell stock allocated elsewhere.
        status = "paid" if held or available else "paid_needs_review"
        if status == "paid":
            for line in lines:
                db.execute("UPDATE inventory SET on_hand=on_hand-?,reserved=reserved-? WHERE variant_id=?",
                           (line["quantity"],line["quantity"] if held else 0,line["variant_id"]))
                db.execute("INSERT INTO inventory_history (variant_id,previous_quantity,new_quantity,reason) VALUES (?,?,?,?)",
                           (line["variant_id"],line["on_hand"],line["on_hand"]-line["quantity"],"Paid order " + order["id"]))
        db.execute("UPDATE orders SET status=?,payment_id=? WHERE id=?", (status,payment["id"],order["id"]))
        return read_order(db,order["id"],order["customer_id"])

@router.post("/customer/payments/verify")
def verify(data: Verification, customer=Depends(require_customer)):
    row = owned_order(data.order_id,customer)
    _, secret = credentials()
    expected = hmac.new(secret.encode(), f"{row['razorpay_order_id']}|{data.razorpay_payment_id}".encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected,data.razorpay_signature):
        raise HTTPException(400, "Payment signature is invalid")
    payment = gateway("payments/" + data.razorpay_payment_id)
    if payment.get("order_id") != row["razorpay_order_id"] or payment.get("id") != data.razorpay_payment_id:
        raise HTTPException(409, "Payment does not belong to this order")
    return settle(payment)

@router.post("/customer/payments/status")
def status(data: OrderReference, customer=Depends(require_customer)):
    row = owned_order(data.order_id,customer)
    if row["razorpay_order_id"] and row["status"] not in ("paid", "paid_needs_review"):
        payments = gateway(f"orders/{row['razorpay_order_id']}/payments")
        for payment in payments.get("items", []):
            if payment.get("order_id") == row["razorpay_order_id"] and payment.get("status") == "captured":
                return settle(payment)
    expire_reservations()
    with closing(connect()) as db:
        return read_order(db,data.order_id,customer["id"])

@router.post("/customer/payments/cancel")
def cancel(data: OrderReference, customer=Depends(require_customer)):
    current = status(data,customer)
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM orders WHERE id=? AND customer_id=?", (data.order_id,customer["id"])).fetchone()
        release(db,row,"cancelled")
        return read_order(db,data.order_id,customer["id"])

@router.post("/payments/webhook")
async def webhook(request: Request):
    secret = os.getenv("RAZORPAY_WEBHOOK_SECRET", "")
    if not secret:
        raise HTTPException(503, "Webhook is not configured")
    raw = await request.body()
    if len(raw) > 1000000:
        raise HTTPException(413, "Payload too large")
    expected = hmac.new(secret.encode(),raw,hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected,request.headers.get("x-razorpay-signature", "")):
        raise HTTPException(400, "Invalid webhook signature")
    try:
        event = json.loads(raw)
        if event.get("event") in ("payment.captured", "order.paid"):
            entity = event["payload"]["payment"]["entity"]
            with closing(connect()) as db:
                known = db.execute("SELECT 1 FROM orders WHERE razorpay_order_id=?", (entity.get("order_id"),)).fetchone()
            if known:
                settle(entity)
    except (ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(400, "Invalid webhook payload")
    return {"ok": True}
