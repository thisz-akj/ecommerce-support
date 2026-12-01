"""Read-only support tools. Stock changes use the customer confirmation endpoint."""
import json
import os
import re
import urllib.request
from contextlib import closing
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from backend.customers import bearer, orders, order_detail, require_customer
from backend.database import connect
from backend.payments import expire_reservations

router = APIRouter(prefix="/customer")
POLICIES = {
    "exchange": "For a paid or confirmed item, you can exchange one unit for an available size of the same product at the original price and currency. Confirming reserves the replacement. Track it under Account & orders.",
    "payment": "Checkout uses Razorpay test mode. Inventory is held for 15 minutes. In Account & orders you can resume payment, check its status, or cancel an unpaid order. Captured payments that need review are handled manually.",
    "shipping": "This is a demo storefront. Test orders do not ship and no real money moves.",
}


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)


class Chat(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    history: list[Turn] = Field(default_factory=list, max_length=6)


def local_route(message):
    query = message.lower()
    if re.search(r"polic|how .*exchange|refund|shipping|delivery|payment|return policy", query):
        return "policy", query
    if re.search(r"exchange|swap|change .*size", query):
        return "exchange", query
    if re.search(r"order|tracking|ft-[a-f0-9]+", query):
        return "orders", query
    return "catalog", query


def route_chat(chat):
    key = os.getenv("GROQ_API_KEY")
    if key:
        names = ["catalog", "policy", "orders", "exchange"]
        tool = {"type": "function", "function": {"name": "lookup", "description": "Choose the store support lookup",
                "parameters": {"type": "object", "properties": {
                    "topic": {"type": "string", "enum": names},
                    "query": {"type": "string", "description": "Standalone English search terms. Preserve explicit order reference, product or size."}},
                    "required": ["topic", "query"]}}}
        messages = [{"role": "system", "content": "Use lookup. Use policy for general rules, orders for private order status, exchange for replacement options and catalog for products."},
                    *[turn.model_dump() for turn in chat.history], {"role": "user", "content": chat.message}]
        payload = {"model": os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile"), "messages": messages,
                   "tools": [tool], "tool_choice": "required", "temperature": 0, "max_tokens": 150}
        request = urllib.request.Request("https://api.groq.com/openai/v1/chat/completions", json.dumps(payload).encode(),
                                         {"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=7) as response:
                call = json.load(response)["choices"][0]["message"]["tool_calls"][0]["function"]
            args = json.loads(call["arguments"])
            if call["name"] == "lookup" and args["topic"] in names and isinstance(args["query"], str):
                return args["topic"], args["query"][:1000].lower()
        except (OSError, ValueError, IndexError, KeyError, TypeError):
            pass
    return local_route(chat.message)


@router.post("/chat")
def chat(data: Chat, credentials=Depends(bearer)):
    topic, query = route_chat(data)
    if topic == "policy":
        if re.search(r"ship|deliver", query):
            key = "shipping"
        elif re.search(r"pay|refund|cancel", query):
            key = "payment"
        else:
            key = "exchange"
        return {"text": POLICIES[key]}
    if topic in ("orders", "exchange"):
        if credentials is None:
            return {"text": "Sign in to look up your orders and available exchanges.", "sign_in": True}
        customer = require_customer(credentials)
        reference = re.search(r"\bFT-[A-F0-9]+\b", data.message.upper()) or re.search(r"\bFT-[A-F0-9]+\b", query.upper())
        owned = [order_detail(reference[0], customer)] if reference else orders(customer)
        if topic == "orders":
            lines = [f"{o['id']} · {o['status'].replace('_', ' ')} · " +
                     ", ".join(f"{i['quantity']} × {i['name']}" for i in o["items"]) for o in owned[:10]]
            return {"text": "\n".join(lines) or "Your order history is empty."}

    expire_reservations()
    with closing(connect()) as db:
        catalog = [dict(r) for r in db.execute("""
            SELECT v.id,v.product_id,v.label,v.price_cents,v.currency,p.name,p.category,p.description,
                   i.on_hand-i.reserved AS available FROM variants v JOIN products p ON p.id=v.product_id
                   JOIN inventory i ON i.variant_id=v.id ORDER BY p.name,v.label
        """)]
    if topic == "exchange":
        by_id = {p["id"]: p for p in catalog}
        proposals = []
        for order in owned:
            if order["status"] not in ("paid", "confirmed"):
                continue
            for item in order["items"]:
                if item["exchanged"] >= item["quantity"]:
                    continue
                for p in catalog:
                    if (p["product_id"] == by_id[item["variant_id"]]["product_id"] and p["label"] != item["label"]
                            and p["currency"] == order["currency"] and p["price_cents"] == item["unit_price_cents"]
                            and p["available"] > 0):
                        proposals.append({"order_id": order["id"], "variant_id": item["variant_id"],
                            "replacement_id": p["id"], "unit_number": item["exchanged"] + 1,
                            "name": item["name"], "original": item["label"], "replacement": p["label"]})
        return {"text": "Choose a same-price exchange to confirm." if proposals else "No eligible replacement sizes are currently available for these orders.", "proposals": proposals}
    terms = set(re.findall(r"[a-z0-9]+", query)) - set("a an do you have the for can i me show what are is in stock of any products all your and".split())
    if terms & {"shoes", "shoe", "sneakers"}:
        terms.add("footwear")
    matches = []
    for p in catalog:
        words = set(re.findall(r"[a-z0-9]+", " ".join(p[k] for k in ("name", "category", "label", "description")).lower()))
        score = len(terms & words)
        if score or not terms or terms & {"catalog", "gear", "browse"}:
            matches.append((score, p))
    matches.sort(key=lambda pair: -pair[0])
    lines = [f"{p['name']} ({p['label']}) · {p['currency']} {p['price_cents']/100:,.2f} · {p['available']} available"
             for _, p in matches[:10]]
    return {"text": "\n".join(lines) or "Try a product name or category, ask about store policies, or look up your order."}
