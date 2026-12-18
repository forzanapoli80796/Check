import { appFetch } from "@/lib/app-access";
import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { STORES } from '@/lib/types';
import { accessHeaders } from '@/lib/review-access';
import { todayBerlin, type DoughReport } from '@shared/checklist-reviews';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { noAutofillProps } from '@/lib/no-autofill';
import { Textarea } from '@/components/ui/textarea';

const url = '/api/checklist-reviews/dough';
export function useDoughCheck(store?: string) {
  return useQuery<DoughReport>({
    queryKey: ['/api/checklist-reviews', 'dough', store ?? 'all'],
    queryFn: async () => {
      const res = await appFetch(store ? `${url}?store=${encodeURIComponent(store)}` : url,
        {headers: accessHeaders(), cache: 'no-store'});
      if (!res.ok) throw new Error('Teigkontrolle konnte nicht geladen werden.');
      return res.json();
    },
    gcTime: 0, staleTime: 0, retry: false, refetchInterval: 30000, refetchOnWindowFocus: true,
  });
}

type Props = { query: ReturnType<typeof useDoughCheck>; management?: {store:string; author:string} };
export function DoughCheck({ query, management }: Props) {
  const { data, isError, refetch } = query;
  const date = data?.date ?? todayBerlin();
  return <Card className="mb-4 space-y-3 border-amber-200 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-amber-700">
          <path d="M2 3h20a6 6 0 0 1-6 6H8a6 6 0 0 1-6-6Z" />
          <path d="M7 9 4 19a1.5 1.5 0 0 0 1.5 2h13a1.5 1.5 0 0 0 1.5-2L17 9" />
          <circle cx="12" cy="15" r="3.5" />
          <path d="m12 15 2-2" />
        </svg>
        Teigkontrolle {management?.store}
      </h2>
      <span className="text-sm text-slate-600">Heute · {date.split('-').reverse().join('.')}</span>
    </div>
    <p className="text-sm font-medium">Wurde die Teigmenge heute kontrolliert?</p>
    {isError ? <p role="alert" className="text-sm text-red-800">Laden fehlgeschlagen. <button className="underline" onClick={()=>refetch()}>Erneut versuchen</button> oder <a className="underline" href={management?'/betriebsleitung-login':'/admin-login'}>neu anmelden</a>.</p>
      : !data ? <p className="text-sm">Wird geladen …</p> :
      <div className={management ? '' : 'grid gap-2 sm:grid-cols-3'}>
        {(management ? [management.store] : STORES).map(store => {
          const check = data.checks.find(c=>c.store===store);
          if (!check && management) return <DoughForm key={`${store}-${date}`} {...management} date={date} refresh={refetch}/>;
          if (!check) return <details key={`${store}-${date}`} className="rounded-lg border bg-slate-50 p-3 text-sm">
            <summary className="cursor-pointer font-semibold">{store} <span className="float-right rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-900">Offen · Antworten</span></summary>
            <div className="mt-4"><DoughForm store={store} date={date} refresh={refetch}/></div>
          </details>;
          return <div key={store} className="space-y-1 rounded-lg border bg-slate-50 p-3 text-sm">
            <div className="flex items-center justify-between"><strong>{store}</strong>
              <span className={`rounded-full px-2 py-1 text-xs font-semibold ${check.checked?'bg-green-100 text-green-900':'bg-red-100 text-red-800'}`}>{check.checked?'Ja':'Nein'}</span>
            </div>
            {check.adjustment && <p className="whitespace-pre-wrap break-words"><b>{check.checked?'Anpassung':'Grund'}:</b> {check.adjustment}</p>}
            {check && <p className="break-words text-xs text-slate-600">{check.author} · {new Date(check.createdAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})} Uhr</p>}
          </div>;
        })}
      </div>}
  </Card>;
}

function DoughForm({date, store, author, refresh}: {date:string; store:string; author?:string; refresh:()=>Promise<unknown>}) {
  const [editor,setEditor] = useState('');
  const [answer,setAnswer] = useState('');
  const [note,setNote] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (busy || !answer || !note.trim() || !(author || editor.trim())) return;
    setBusy(true); setError('');
    try {
      const res = await appFetch(url,{method:'POST',headers:{...accessHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify({date,store,author:author || editor.trim(),checked:answer==='Ja',adjustment:note.trim()})});
      if (res.status===401) return setError('Bitte erneut anmelden.');
      if (!res.ok && res.status!==409) throw new Error();
      await refresh();
    } catch { setError('Speichern fehlgeschlagen. Bitte erneut versuchen.'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="space-y-3 text-sm">
    <fieldset className="flex gap-2" disabled={busy}>
      <legend className="sr-only">Teigmenge kontrolliert?</legend>
      {['Ja','Nein'].map(value=><label key={value} className={`flex flex-1 cursor-pointer items-center gap-2 rounded-md border p-3 ${answer===value?'border-blue-600 bg-blue-50':''}`}>
        <input type="radio" name="dough" required checked={answer===value} onChange={()=>{ setAnswer(value); setNote(''); }}/>{value}
      </label>)}
    </fieldset>
    {answer && <label className="block font-medium">{answer==='Ja' ? 'Was wurde genau angepasst?' : 'Warum wurde die Teigmenge nicht kontrolliert?'}
      <Textarea className="mt-1" required maxLength={2000} value={note} onChange={e=>setNote(e.target.value)} placeholder={answer==='Ja' ? 'z. B. 20 Teiglinge mehr oder keine Anpassung nötig' : 'Bitte den Grund angeben'}/>
    </label>}
    {author ? <p>Betriebsleiter: {author}</p> : <label className="block font-medium">Name des Betriebsleiters
      <Input {...noAutofillProps} required maxLength={200} value={editor} onChange={e=>setEditor(e.target.value)}/>
    </label>}
    <p className="text-xs text-slate-600">Nur eine Antwort pro Filiale und Tag möglich.</p>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <Button className="w-full" type="submit" disabled={busy || !answer || !note.trim() || !(author || editor.trim())}>{busy?'Speichert …':'Antwort speichern'}</Button>
  </form>;
}
