"use client";
import { Masthead, gearImage } from "../field";
import { useEffect, useState, type FormEvent } from "react";

type Item = { name: string; category: string; image_url: string; variant_id: number; sku: string; label: string; price_cents: number; currency: string; on_hand: number; reserved: number; available: number };
type History = { id: number; sku: string; previous_quantity: number; new_quantity: number; reason: string; created_at: string };
type Inventory = { items: Item[]; history: History[] };

export default function Staff() {
  const [data, setData] = useState<Inventory | null>(null);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");

  async function load() {
    try {
      const response = await fetch("/api/staff/inventory", { cache: "no-store" });
      if (response.status === 401) { setData(null); return; }
      if (!response.ok) throw new Error("Could not load inventory. Try refreshing.");
      setData(await response.json());
    } catch (error) { setMessage((error as Error).message); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  async function login(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/staff/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail);
      setPassword(""); await load();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  async function logout() {
    setBusy(true);
    try {
      const response = await fetch("/api/staff/logout", { method: "POST" });
      if (!response.ok && response.status !== 401) throw new Error("Could not sign out. Please retry.");
      setData(null); setEditing(null); setMessage("");
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!editing) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/staff/inventory/${editing.variant_id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on_hand: Number(quantity), expected_on_hand: editing.on_hand, reason }),
      });
      const result = await response.json();
      if (response.status === 401) { setData(null); setEditing(null); }
      if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "Check the quantity and reason.");
      setEditing(null); await load(); setMessage("Stock updated successfully.");
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  if (loading) return <main className="staff-shell"><p>Loading inventory…</p></main>;
  if (!data) return <><Masthead/><main className="staff-login"><p className="kicker"><i/> Store operations</p><h1>Staff sign-in</h1><p>Manage product stock and review adjustments.</p><form onSubmit={login}><label>Staff password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button></form><p role="status">{message}</p></main></>;
  const items = data.items.filter(item => `${item.name} ${item.sku}`.toLowerCase().includes(query.toLowerCase()) && (!lowOnly || item.available <= 5));
  return <><Masthead><button className="add" disabled={busy} onClick={logout}>Sign out</button></Masthead><main className="staff-shell"><p className="eyebrow">STORE OPERATIONS</p><h1>Inventory</h1><div className="stock-stats"><div><strong>{data.items.length}</strong><span>Product variants</span></div><div><strong>{data.items.reduce((sum,item)=>sum+item.available,0)}</strong><span>Available units</span></div><div><strong>{data.items.filter(item=>item.available<=5).length}</strong><span>Low-stock variants</span></div></div><div className="stock-toolbar"><input aria-label="Search inventory" placeholder="Search name or SKU" value={query} onChange={e=>setQuery(e.target.value)}/><label><input type="checkbox" checked={lowOnly} onChange={e=>setLowOnly(e.target.checked)}/> Low stock only</label><button className="add" onClick={()=>void load()}>Refresh</button></div><p role="status">{message}</p>
  {editing && <form className="stock-editor" onSubmit={save}><h2>Adjust {editing.name}</h2><p>{editing.sku} · {editing.reserved} reserved</p><label>On-hand quantity<input type="number" min={editing.reserved} max={1000000} step="1" required value={quantity} onChange={e=>setQuantity(e.target.value)}/></label><label>Reason<input required minLength={3} maxLength={200} placeholder="For example, received new shipment" value={reason} onChange={e=>setReason(e.target.value)}/></label><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save adjustment"}</button> <button type="button" className="add" disabled={busy} onClick={()=>setEditing(null)}>Cancel</button></form>}
  <div className="stock-table"><table><thead><tr><th>Product</th><th>Price</th><th>On hand</th><th>Reserved</th><th>Available</th><th>Action</th></tr></thead><tbody>{items.map(item=><tr key={item.variant_id}><td><div className="stock-product"><img src={gearImage(item)} alt=""/><div><strong>{item.name}</strong><small>{item.sku} · {item.label}</small></div></div></td><td>{new Intl.NumberFormat("en-IN", { style: "currency", currency: item.currency }).format(item.price_cents / 100)}</td><td>{item.on_hand}</td><td>{item.reserved}</td><td><span className={item.available<=5 ? "stock-low" : ""}>{item.available}</span></td><td><button className="add" onClick={()=>{setEditing(item);setQuantity(String(item.on_hand));setReason("");setMessage("");window.scrollTo({top:0,behavior:"smooth"});}}>Adjust stock</button></td></tr>)}</tbody></table>{items.length===0 && <p>No matching products.</p>}</div><h2>Recent adjustments</h2>{data.history.length===0 ? <p>Stock adjustments will appear here.</p> : <div className="stock-table"><table><thead><tr><th>SKU</th><th>Change</th><th>Reason</th><th>Time (UTC)</th></tr></thead><tbody>{data.history.map(entry=><tr key={entry.id}><td>{entry.sku}</td><td>{entry.previous_quantity} → {entry.new_quantity}</td><td>{entry.reason}</td><td>{entry.created_at}</td></tr>)}</tbody></table></div>}</main></>;
}
