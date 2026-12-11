import React, { useEffect, useState } from 'react';
import { useFetch, useToast } from '../core.jsx';
import { put } from '../api.js';
import { Field, Loading, ErrorNote, PageHead } from '../ui.jsx';

export default function Settings() {
  const toast = useToast();
  const { data, error, reload } = useFetch('/settings/company');
  const [v, setV] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { if (data) setV(data); }, [data]);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!v) return <Loading />;
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      const saved = await put('/settings/company', { ...v, default_tax_rate: Number(v.default_tax_rate) || 0, invoice_due_days: Number(v.invoice_due_days) || 0, quote_valid_days: Number(v.quote_valid_days) || 15 });
      setV(saved); setErr(''); toast('Settings saved');
    } catch (e2) { setErr(e2.message); }
  };
  return (
    <>
      <PageHead title="Company settings" sub="These details print on every invoice and quotation." />
      <form className="form panel" onSubmit={submit}>
        <div className="g2">
          <Field label="Company name" required><input required value={v.name} onChange={set('name')} /></Field>
          <Field label="GSTIN"><input value={v.gstin} onChange={set('gstin')} maxLength={15} /></Field>
          <Field label="Phone"><input value={v.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input type="email" value={v.email} onChange={set('email')} /></Field>
          <Field label="Website"><input value={v.website} onChange={set('website')} /></Field>
          <Field label="Address" wide><textarea rows={3} value={v.address} onChange={set('address')} /></Field>
          <Field label="Bank / UPI details" wide hint="Printed under the invoice so customers know where to pay"><textarea rows={4} value={v.bank_details} onChange={set('bank_details')} placeholder={'A/c name: …\nA/c no: …\nIFSC: …\nUPI: …'} /></Field>
          <Field label="Invoice number prefix" hint="e.g. INV → INV-2026-0001"><input value={v.invoice_prefix} onChange={set('invoice_prefix')} maxLength={10} /></Field>
          <Field label="Default GST %"><input type="number" min="0" max="100" step="0.01" value={v.default_tax_rate} onChange={set('default_tax_rate')} /></Field>
          <Field label="Payment due in (days)"><input type="number" min="0" max="120" value={v.invoice_due_days} onChange={set('invoice_due_days')} /></Field>
          <Field label="Invoice footer" wide><input value={v.invoice_footer} onChange={set('invoice_footer')} /></Field>
          <Field label="Quotation number prefix" hint="e.g. QT → QT-2026-0001"><input value={v.quote_prefix || ''} onChange={set('quote_prefix')} maxLength={10} /></Field>
          <Field label="Quotations valid for (days)"><input type="number" min="1" max="365" value={v.quote_valid_days ?? 15} onChange={set('quote_valid_days')} /></Field>
          <Field label="Default quotation terms" wide hint="Pre-filled on every new quotation; can be changed per quote"><textarea rows={4} value={v.quote_terms || ''} onChange={set('quote_terms')} /></Field>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><button className="btn red">Save settings</button></div>
      </form>
    </>
  );
}
