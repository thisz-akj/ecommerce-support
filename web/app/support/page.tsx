"use client";
import { Masthead, FieldFooter } from "../field";
import { Radio, ArrowUpRight, Send, Compass } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Proposal = { order_id: string; variant_id: number; replacement_id: number; unit_number: number; name: string; original: string; replacement: string };
type Message = { role: "user" | "assistant"; text: string; proposals?: Proposal[]; sign_in?: boolean };

async function send(path: string, body: object) {
  const response = await fetch("/api/customer/" + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Please try again.");
  return data;
}

export default function Support() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (messages.length) end.current?.scrollIntoView({ block: "nearest" }); }, [messages]);

  async function ask(question: string) {
    const message = question.trim();
    if (!message || busy) return;
    setBusy(true);
    setError("");
    try {
      const history = messages.slice(-6).map(m => ({ role: m.role, content: m.text.slice(0, 2000) }));
      const reply = await send("chat", { message, history });
      setMessages(previous => [...previous, { role: "user", text: message }, { ...reply, role: "assistant" }]);
      setDraft("");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function confirm(p: Proposal) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { order_id, variant_id, replacement_id, unit_number } = p;
      const result = await send("exchanges/confirm", { order_id, variant_id, replacement_id, unit_number });
      setMessages(previous => [...previous.map(m => ({ ...m, proposals: m.proposals?.filter(other =>
        other.order_id !== order_id || other.variant_id !== variant_id || other.unit_number !== unit_number) })),
        { role: "assistant", text: `Exchange #${result.id} confirmed for ${order_id}. ${p.name}: ${p.original} → ${p.replacement}. Awaiting return.` }]);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return <><Masthead/><main className="desk-layout"><aside className="desk-cover">
      <p className="kicker"><Radio size={16}/> Outdoor supply / Support</p><h1>The field<br/><em>desk.</em></h1>
      <img alt="" src="/field/mesa.webp"/><p className="desk-mark"><Compass/> Field &amp; Trail</p></aside>
      <section className="support-shell"><p className="kicker"><i/> Store support</p><h2>How can we help?</h2>
      <p>Ask about gear, track an order, or find a different size.</p>
      <div className="order-actions">{["Browse products", "Exchange policy", "My orders", "Exchange a size"].map(q =>
        <button className="add" key={q} disabled={busy} onClick={() => ask(q)}>{q}<ArrowUpRight size={15}/></button>)}</div>
      <div role="log" aria-label="Support conversation">{messages.map((m, index) =>
        <section className={`account-card support-message ${m.role}`} key={index}>
          <strong>{m.role === "user" ? "You" : "Field & Trail support"}</strong><p>{m.text}</p>
          {m.sign_in && <a href="/account">Sign in to your account</a>}
          {m.proposals?.map(p => <div className="support-choice" key={[p.order_id,p.variant_id,p.replacement_id,p.unit_number].join("-")}>
            <strong>1 × {p.name} · {p.original} → {p.replacement}</strong>
            <p>{p.order_id} · Unit {p.unit_number} · No price difference</p>
            <button className="primary" disabled={busy} onClick={() => confirm(p)}>Confirm exchange</button>
          </div>)}
        </section>)}</div><div ref={end}/>
      <form onSubmit={e => { e.preventDefault(); ask(draft); }}>
        <label htmlFor="question">Your message</label>
        <input id="question" value={draft} maxLength={1000} onChange={e => setDraft(e.target.value)} required/>
        <button className="primary" disabled={busy || !draft.trim()}>{busy ? "Sending…" : "Send"} <Send size={15}/></button>
      </form>{error && <p role="alert">{error}</p>}
    </section></main><FieldFooter/></>;
}
