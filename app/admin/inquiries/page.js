"use client";

import { useEffect, useMemo, useState } from "react";

const statuses = ["new", "in_progress", "replied", "closed"];
function normalizeStatus(status) {
  const value = String(status || "new").toLowerCase();
  if (value === "pending") return "new";
  if (value === "contacted" || value === "in progress") return "in_progress";
  if (value === "closed") return "closed";
  return statuses.includes(value) ? value : "new";
}

function replyHref(item) {
  const product = item.product || "General inquiry";
  const source = item.inquiry_type || "contact";
  const subject = `CottonRose inquiry: ${product} (${source})`;
  const body = `Hello ${item.name},\n\nThank you for your inquiry about ${product}.\n\n`;
  return `mailto:${encodeURIComponent(item.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export default function InquiriesPage() {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState("All");
  const [selected, setSelected] = useState(null);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const response = await fetch("/api/admin/inquiries", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Inquiries could not be loaded.");
    setItems(result);
  }
  useEffect(() => { load().catch((error) => setMessage(error.message)); }, []);
  const visible = useMemo(() => filter === "All" ? items : items.filter((item) => normalizeStatus(item.status) === filter), [filter, items]);

  async function update(id, values) {
    const isNote = Object.prototype.hasOwnProperty.call(values, "notes");
    const response = await fetch(isNote ? `/api/admin/inquiries/${id}/notes` : "/api/admin/inquiries", { method: isNote ? "POST" : "PATCH", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(isNote ? { note: values.notes.split("\n").pop() } : { id, ...values }) });
    const result = await response.json();
    if (!response.ok) { setMessage(result.message || "Inquiry could not be updated."); return false; }
    const updatedValues = isNote ? { notes: result.notes } : values;
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...updatedValues } : item));
    setSelected((current) => current?.id === id ? { ...current, ...updatedValues } : current);
    setMessage("");
    return true;
  }
  async function remove(id) {
    if (!window.confirm("Delete this inquiry permanently?")) return;
    const response = await fetch(`/api/admin/inquiries?id=${id}`, { method: "DELETE", cache: "no-store" });
    const result = await response.json();
    if (!response.ok) { setMessage(result.message || "Inquiry could not be deleted."); return; }
    setMessage("");
    setItems((current) => current.filter((item) => item.id !== id));
    setSelected((current) => current?.id === id ? null : current);
  }
  async function saveNote(event) {
    event.preventDefault();
    if (!note.trim() || !selected) return;
    if (await update(selected.id, { notes: `${selected.notes ? `${selected.notes}\n` : ""}${note.trim()}` })) { setNote(""); }
  }

  return <div className="admin-content">
    <header className="admin-page-header"><div><p className="section-label">Buyer relations</p><h1>Inquiries</h1><p className="admin-muted">Respond to sourcing requests and keep follow-up status current.</p></div><div className="admin-filter"><label htmlFor="inquiry-filter">Filter</label><select id="inquiry-filter" value={filter} onChange={(event) => setFilter(event.target.value)}><option>All</option>{statuses.map((status) => <option key={status}>{status}</option>)}</select></div></header>
    {message && <p className="admin-alert" role="alert">{message}</p>}
    <section className="admin-panel"><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Received</th><th>Buyer</th><th>Product</th><th>Source</th><th>Destination</th><th>Status</th><th /></tr></thead><tbody>
      {visible.map((item) => <tr key={item.id}><td>{new Date(item.created_at).toLocaleDateString()}</td><td><button className="admin-name" onClick={() => { setSelected({ ...item, status: normalizeStatus(item.status) }); setNote(""); }}>{item.name}</button><br /><a className="admin-email" href={replyHref(item)} title={`Reply to ${item.name} about ${item.product || "their inquiry"}`} aria-label={`Email ${item.name} about ${item.product || "their inquiry"}`}>{item.email}</a></td><td>{item.product || "General inquiry"}</td><td>{item.inquiry_type || "contact"}</td><td>{item.destination || "—"}</td><td><select className={`admin-status admin-status--${normalizeStatus(item.status).replace("_", "-")}`} value={normalizeStatus(item.status)} onChange={(event) => update(item.id, { status: event.target.value })}>{statuses.map((status) => <option key={status} value={status}>{status.replace("_", " ")}</option>)}</select></td><td className="admin-actions"><button className="admin-delete" onClick={() => remove(item.id)}>Delete</button></td></tr>)}
    </tbody></table>{!visible.length && <p className="admin-empty">No inquiries match this filter.</p>}</div></section>
    {selected && <div className="admin-modal-backdrop" onClick={() => setSelected(null)}><section className="admin-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><button className="admin-modal__close" onClick={() => setSelected(null)} aria-label="Close">×</button><p className="section-label">Inquiry #{selected.id}</p><h2>{selected.name}</h2><p><a className="admin-email" href={replyHref(selected)} title={`Reply to ${selected.name} about ${selected.product || "their inquiry"}`}>{selected.email}</a></p><dl className="admin-details"><dt>Phone Number</dt><dd>{selected.phone || "—"}</dd><dt>Source</dt><dd>{selected.inquiry_type || "contact"}</dd><dt>Product</dt><dd>{selected.product || "General inquiry"}</dd><dt>Estimated Quantity</dt><dd>{selected.quantity || "—"}</dd><dt>Destination</dt><dd>{selected.destination || "—"}</dd><dt>Required Delivery Date</dt><dd>{selected.delivery_date || "—"}</dd><dt>Sourcing Requirement</dt><dd>{selected.message || "—"}</dd></dl><label className="admin-field">Status<select className="admin-status" value={normalizeStatus(selected.status)} onChange={(event) => update(selected.id, { status: event.target.value })}>{statuses.map((status) => <option key={status} value={status}>{status.replace("_", " ")}</option>)}</select></label><form className="admin-note-form" onSubmit={saveNote}><label>Add internal note<textarea rows="3" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Record your follow-up..." /></label><button className="btn btn--gold">Save note</button></form>{selected.notes && <div className="admin-note-history"><strong>Notes</strong><p>{selected.notes}</p></div>}<button type="button" className="admin-delete" onClick={() => remove(selected.id)}>Delete inquiry</button></section></div>}
  </div>;
}
