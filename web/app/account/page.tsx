"use client";
import { Masthead, FieldFooter, gearImage } from "../field";
import { openPayment } from "./razorpay";
import { useEffect, useState, type FormEvent } from "react";

type Customer = { name: string; email: string };
type Exchange = { id: number; unit_number: number; status: string; created_at: string; original_size: string; replacement_size: string };
type Item = { exchanges: Exchange[]; exchanged: number; variant_id: number; name: string; label: string; image_url: string; quantity: number; unit_price_cents: number };
type Order = { id: string; status: string; created_at: string; total_cents: number; currency: string; items: Item[] };
type Product = { id: number; currency: string; variant_id: number; name: string; label: string; image_url: string; available: number; price_cents: number };
const money = (value: number, currency = "INR") => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(value / 100);

function ExchangePreview({ item, order, products, updateOrder }: { updateOrder: (order: Order) => void; item: Item; order: Order; products: Product[] }) {
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const exchanged = item.exchanged;
  if (exchanged >= item.quantity) return null;

  async function confirm() {
    const unit = exchanged + 1;
    setPending(true);
    setError("");
    try {
      await api("exchanges/confirm", { order_id: order.id, variant_id: item.variant_id,
        replacement_id: Number(selectedId), unit_number: unit });
      updateOrder(await api(`orders/${order.id}`));
      setOpen(false);
      setSelectedId("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please retry the exchange.");
    } finally {
      setPending(false);
    }
  }

  const original = products.find(product => product.variant_id === item.variant_id);
  if (!original || !["paid", "confirmed"].includes(order.status)) return null;

  const sizes = products.filter(product =>
    product.id === original.id && product.label !== item.label &&
    product.currency === order.currency && product.price_cents === item.unit_price_cents &&
    product.available > 0
  );
  if (!sizes.length) return null;
  if (!open) return <button className="add" onClick={() => setOpen(true)}>Exchange size</button>;

  const replacement = sizes.find(size => String(size.variant_id) === selectedId);
  return <div>
    <label>Replacement size
      <select disabled={pending} value={selectedId} onChange={event => setSelectedId(event.target.value)}>
        <option value="">Choose a size</option>
        {sizes.map(size => <option key={size.variant_id} value={size.variant_id}>{size.label}</option>)}
      </select>
    </label>
    {replacement && <div role="status">
      <strong>Review exchange</strong>
      <p>1 × {item.name} · {item.label} → {replacement.label}</p>
      <p>Price difference: {money(0, order.currency)}</p>
      <button className="primary" disabled={pending} onClick={confirm}>{pending ? "Reserving…" : "Confirm exchange"}</button>
      {error && <p role="alert">{error}</p>}
    </div>}
    <button className="add" disabled={pending} onClick={() => { setError(""); setOpen(false); setSelectedId(""); }}>Close</button>
  </div>;
}

async function api(path: string, body?: object) {
  const response = await fetch(`/api/customer/${path}`, {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Please check your details and try again.");
  return data;
}

export default function Account() {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [register, setRegister] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [bag, setBag] = useState<Record<number, number>>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [requestId, setRequestId] = useState("");

  useEffect(() => {
    async function initialize() {
      try {
        const stored = JSON.parse(localStorage.getItem("field-trail-bag") ?? "{}");
        const response = await fetch("/api/catalog", { cache: "no-store" });
        if (!response.ok) throw new Error("The catalog is temporarily unavailable.");
        const catalog: Product[] = await response.json();
        const restored: Record<number, number> = {};
        for (const product of catalog) {
          const quantity = stored?.[product.variant_id];
          if (Number.isInteger(quantity) && quantity > 0) restored[product.variant_id] = quantity;
        }
        setBag(restored); setProducts(catalog);
        const fingerprint = JSON.stringify(restored);
        const pending = JSON.parse(localStorage.getItem("field-trail-checkout") ?? "null");
        const id = pending?.fingerprint === fingerprint && typeof pending.id === "string" ? pending.id : crypto.randomUUID();
        localStorage.setItem("field-trail-checkout", JSON.stringify({ fingerprint, id }));
        setRequestId(id);
      } catch { setMessage("Could not restore your bag. Check browser storage or return to the store."); }
      try { setCustomer(await api("me")); setOrders(await api("orders")); }
      catch { /* An unsigned visitor can sign in below. */ }
      finally { setLoading(false); }
    }
    void initialize();
  }, []);

  async function authenticate(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      await api(register ? "register" : "login", { email, password, ...(register ? { name } : {}) });
      setPassword(""); setCustomer(await api("me")); setOrders(await api("orders"));
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  async function logout() {
    setBusy(true);
    try { await api("logout", {}); setCustomer(null); setOrders([]); setMessage(""); }
    catch(error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  function updateOrder(order: Order) {
    setOrders(previous => [order, ...previous.filter(existing => existing.id !== order.id)]);
  }
  function clearCheckout() {
    setBag({});
    try { localStorage.removeItem("field-trail-bag"); localStorage.removeItem("field-trail-checkout"); } catch { /* Keep confirmed order visible. */ }
  }
  async function pay(orderId?: string) {
    setBusy(true); setMessage("");
    try {
      const prepared = orderId
        ? await api("payments/resume", { order_id: orderId })
        : await api("payments/start", { request_id: requestId, items: Object.entries(bag).map(([id, quantity]) => ({ variant_id: Number(id), quantity })) });
      updateOrder(prepared.order);
      if (!orderId) clearCheckout();
      if (!prepared.checkout) { setMessage(`Order status: ${prepared.order.status}.`); return; }
      const result = await openPayment(prepared.checkout);
      if (!result) { setMessage("Payment window closed. You can resume or cancel the pending order below."); return; }
      const order: Order = await api("payments/verify", { order_id: prepared.order.id, ...result });
      updateOrder(order);
      setMessage(order.status === "paid" ? `Test payment confirmed for ${order.id}.` : "Payment is awaiting capture. Use Check payment status shortly.");
    } catch(error) {
      setMessage((error as Error).message);
      try { setOrders(await api("orders")); } catch { /* Preserve the error and existing orders. */ }
    } finally { setBusy(false); }
  }
  async function orderAction(orderId: string, action: "status" | "cancel") {
    setBusy(true); setMessage("");
    try {
      const order: Order = await api(`payments/${action}`, { order_id: orderId });
      updateOrder(order); setMessage(`Order status: ${order.status.replaceAll("_", " ")}.`);
    } catch(error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  const lines = products.filter(product => bag[product.variant_id] > 0);
  const total = lines.reduce((sum, product) => sum + product.price_cents * bag[product.variant_id], 0);
  const stockProblem = lines.some(product => bag[product.variant_id] > product.available);
  return <><Masthead>{customer && <button className="add" disabled={busy} onClick={logout}>Sign out</button>}</Masthead><main className="account-shell"><p className="eyebrow">ACCOUNT &amp; ORDERS</p><h1>{customer ? `Welcome, ${customer.name}` : "Your account"}</h1><p role="status" className="account-message">{message}</p>{loading ? <p>Loading your account…</p> : <div className="account-grid"><section>{!customer ? <div className="account-card"><h2>{register ? "Create your account" : "Welcome back"}</h2><p>Sign in to place an order and view your order history.</p><form onSubmit={authenticate}>{register && <label>Name<input autoComplete="name" required maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>}<label>Email<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Password<input type="password" minLength={12} maxLength={128} autoComplete={register ? "new-password" : "current-password"} required value={password} onChange={e=>setPassword(e.target.value)}/></label><small>Use at least 12 characters.</small><br/><button className="primary" disabled={busy}>{busy ? "Please wait…" : register ? "Create account" : "Sign in"}</button></form><button className="account-switch" onClick={()=>{setRegister(!register);setMessage("");}}>{register ? "Already have an account? Sign in" : "New here? Create an account"}</button></div> : <><h2>Your orders</h2>{orders.length===0 && <div className="account-card"><p>Your order history will appear here after checkout.</p></div>}{orders.map(order=><article className="account-card order-card" key={order.id}><div className="order-heading"><strong>{order.id}</strong><span>{order.status.replaceAll("_", " ")}</span></div><p className="muted">{order.created_at} UTC · Test environment</p>{order.items.map(item=><div className="cart-item" key={item.variant_id}><img src={gearImage(item)} alt=""/><div><h3>{item.name}</h3><p>{item.label} · Quantity {item.quantity}</p><strong>{money(item.unit_price_cents*item.quantity, order.currency)}</strong>{item.exchanges.map(exchange => <div key={exchange.id}>
  <p><strong>Exchange #{exchange.id}</strong> · {exchange.status === "awaiting_return" ? "Awaiting return" : exchange.status.replaceAll("_", " ")}</p>
  <p>1 × {item.name} · {exchange.original_size} → {exchange.replacement_size}</p>
  <small>Unit {exchange.unit_number} of {item.quantity} · Requested {exchange.created_at} UTC</small>
</div>)}<ExchangePreview item={item} order={order} products={products} updateOrder={updateOrder}/></div></div>)}<div className="subtotal"><span>Total</span><strong>{money(order.total_cents, order.currency)}</strong></div>{order.status === "pending_payment" && <div className="order-actions"><button className="primary" disabled={busy} onClick={()=>pay(order.id)}>Resume payment</button><button className="add" disabled={busy} onClick={()=>orderAction(order.id,"cancel")}>Cancel order</button></div>}{["pending_payment","expired","cancelled"].includes(order.status) && <button className="add" disabled={busy} onClick={()=>orderAction(order.id,"status")}>Check payment status</button>}{order.status === "paid_needs_review" && <p>Payment received after stock became unavailable. Contact support to arrange a refund or replacement.</p>}</article>)}</>}</section><aside className="account-card checkout-card"><h2>Review your bag</h2>{lines.length===0 ? <p>Your bag is empty. <a href="/#collection">Explore the collection</a></p> : <>{lines.map(product=><div className="cart-item" key={product.variant_id}><img src={gearImage(product)} alt=""/><div><h3>{product.name}</h3><p>{product.label} · Quantity {bag[product.variant_id]}</p><strong>{money(product.price_cents*bag[product.variant_id])}</strong>{bag[product.variant_id]>product.available && <p>Only {product.available} available. Please update your bag.</p>}</div></div>)}<div className="subtotal"><span>Total</span><strong>{money(total)}</strong></div><p>Razorpay test mode. No real money is charged and no goods will be shipped. Stock is held for 15 minutes.</p><button className="primary" disabled={!customer || busy || stockProblem || !requestId} onClick={()=>pay()}>{busy ? "Please wait…" : "Pay with Razorpay"}</button>{!customer && <p>Sign in to complete checkout.</p>}<p><a href="/">Edit bag in the store</a></p></>}</aside></div>}</main><FieldFooter/></>;
}
