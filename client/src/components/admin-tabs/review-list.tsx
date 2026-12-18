import { appFetch } from "@/lib/app-access";
import { useState, type FormEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { entryKey, reasons, type ReviewedEntry, type ReviewReport } from '@shared/checklist-reviews';
import { noAutofillProps } from '@/lib/no-autofill';
import { accessHeaders } from '@/lib/review-access';
import { useToast } from '@/hooks/use-toast';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';

const shifts: Record<string,string> = {
  frühschicht_schichtanfang:'Frühschicht – Anfang', frühschicht_schichtende:'Frühschicht – Ende',
  spätschicht_schichtanfang:'Spätschicht – Anfang', spätschicht_schichtende:'Spätschicht – Ende',
  keine_schicht:'Tagesliste',
};
const statuses = [
  {label:'Offen', color:'text-red-800 bg-red-50 border-red-200'},
  {label:'In Bearbeitung',color:'text-amber-900 bg-amber-50 border-amber-300'},
  {label:'Abgeschlossen',color:'text-green-800 bg-green-50 border-green-200'},
];
function status(entry: ReviewedEntry) {
  return !entry.history.length ? 0 : entry.history[0].followUp ? 1 : 2;
}
function when(value:string) {
  return new Date(value).toLocaleString('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'});
}
type Props = {report:ReviewReport; author?:string; refresh:()=>Promise<unknown>};
export function ReviewList(props:Props) {
  const {missing} = props.report;
  const groups = new Map<string,ReviewedEntry[]>();
  for (const entry of missing) {
    const group = groups.get(entry.categoryId) ?? [];
    group.push(entry);
    groups.set(entry.categoryId,group);
  }
  return <div className="space-y-4">
    <div className="grid grid-cols-3 gap-1.5">
      {statuses.map(({label,color},i)=><div key={label} className={`rounded-lg border p-2 text-xs font-medium ${color}`}>
        <strong className="block text-xl">{missing.filter(e=>status(e)===i).length}</strong>{label}
      </div>)}
    </div>
    {Array.from(groups,([key,entries])=><section key={key}>
      <h3 className="mb-1.5 text-sm font-semibold">{entries[0].categoryName}</h3>
      <div className="divide-y rounded-lg border bg-white">
        {entries.map(entry=><details key={entryKey(entry)} className="group">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
            <span className="flex-1 min-w-[135px]"><b>{entry.store}</b> · {shifts[entry.shiftType] ?? entry.shiftType}</span>
            <span className={`rounded-full border px-2 py-1 text-xs font-medium ${statuses[status(entry)].color}`}>{statuses[status(entry)].label}</span>
            <ChevronDown size={16} className="group-open:rotate-180" />
          </summary>
          <ReviewForm {...props} entry={entry} key={entry.history.length}/>
        </details>)}
      </div>
    </section>)}
  </div>;
}
function ReviewForm({entry,report,author,refresh}:Props & {entry:ReviewedEntry}) {
  const latest = entry.history[0];
  const [editing,setEditing] = useState(!latest);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const {toast} = useToast();
  const others = report.missing.filter(e=>!latest && e.store===entry.store && e.shiftType===entry.shiftType && e.categoryId!==entry.categoryId && !e.history.length);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const targets = [entry,...others.filter(e=>form.getAll('additional').includes(e.categoryId))]
      .map(e=>({categoryId:e.categoryId,revision:e.history[0]?.revision ?? 0}));
    setBusy(true); setError('');
    try {
      const response = await appFetch('/api/checklist-reviews',{method:'POST',headers:{...accessHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify({date:report.date,store:entry.store,shiftType:entry.shiftType,targets,employee:form.get('person'),
          author:form.get('editor'),reason:form.get('reason'),action:form.get('action'),followUp:form.get('follow')==='yes'})});
      if (!response.ok) {
        setError((await response.json()).message || 'Speichern fehlgeschlagen.'); return;
      }
      toast({title:targets.length===1?'Stellungnahme gespeichert':`${targets.length} Stellungnahmen gespeichert`});
      await refresh();
    } catch { setError('Keine Verbindung. Bitte prüfe den Speicherstand vor einem erneuten Versuch.'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3 border-t bg-slate-50 p-3 text-sm">
    <h4 className="font-semibold">Stellungnahme der Betriebsleitung</h4>
    {entry.history.map((note,i)=><article key={note.revision} className="space-y-1 break-words rounded-md border bg-white p-3">
      <p className="text-xs text-slate-600">{i===0?'Aktuell':'Verlauf'} · {when(note.createdAt)} · {note.author}</p>
      <p><b>{note.employee}</b> · {note.reason}</p>
      <p className="whitespace-pre-wrap">{note.action}</p>
      <p className="text-xs font-medium">{note.followUp?'Nachkontrolle erforderlich':'Abgeschlossen'}</p>
    </article>)}
    {!editing ? <Button variant="outline" size="sm" onClick={()=>setEditing(true)}>Stellungnahme aktualisieren</Button> :
      <form onSubmit={submit} className="grid gap-3" autoComplete="off">
        <label>Zuständiger Mitarbeiter<Input {...noAutofillProps} name="person" required maxLength={100} defaultValue={latest?.employee}/></label>
        <label>Grund<select name="reason" required defaultValue={latest?.reason ?? ''} className="block h-10 w-full rounded-md border bg-white px-2">
          <option value="" disabled>Bitte auswählen</option>{reasons.map(r=><option key={r}>{r}</option>)}
        </select></label>
        <label>Welche Maßnahmen wurden ergriffen?<Textarea name="action" required maxLength={2000} defaultValue={latest?.action}/></label>
        <label>Nachkontrolle erforderlich?<select name="follow" required defaultValue={!latest?'':latest.followUp?'yes':'no'} className="block h-10 w-full rounded-md border bg-white px-2">
          <option value="" disabled>Bitte auswählen</option><option value="yes">Ja – in Bearbeitung</option><option value="no">Nein – abgeschlossen</option>
        </select></label>
        <label>Bearbeitet durch<Input {...noAutofillProps} required maxLength={100} name="editor" defaultValue={author} readOnly={!!author}/></label>
        {others.length>0 && <fieldset className="space-y-1"><legend className="font-medium">Auch übernehmen für:</legend>
          {others.map(e=><label key={e.categoryId} className="flex items-center gap-2 py-1"><input type="checkbox" name="additional" value={e.categoryId}/>{e.categoryName} · {e.store}</label>)}
        </fieldset>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy?'Speichert …':'Stellungnahme speichern'}</Button>
          {latest && <Button type="button" variant="outline" disabled={busy} onClick={()=>setEditing(false)}>Abbrechen</Button>}
        </div>
      </form>}
  </div>;
}
