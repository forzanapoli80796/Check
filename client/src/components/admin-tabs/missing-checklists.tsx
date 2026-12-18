import { appFetch } from "@/lib/app-access";
import { DoughCheck, useDoughCheck } from './dough-check';
import { todayBerlin } from '@shared/checklist-reviews';
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { MANAGEMENT_MISSING_SETTING_KEY } from "@shared/management";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Calendar } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ReviewList } from './review-list';
import { accessHeaders } from '@/lib/review-access';
import { yesterdayBerlin, type ReviewReport } from '@shared/checklist-reviews';
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
}

type Management = { store: string; author: string; proceed: () => void };
export default function MissingChecklists({ management }: { management?: Management }) {
  const dough = useDoughCheck(management?.store);
  const doughAnswered = !dough.isError && dough.data?.date === todayBerlin() && dough.data.checks.some(c=>c.store===management?.store);
  const [expanded, setExpanded] = useState(true);
  const yesterday = yesterdayBerlin();
  const [selectedDate, setSelectedDate] = useState(yesterday);
  const { data, isLoading, isError, refetch, isFetching } = useQuery<ReviewReport>({
    queryKey: ['/api/checklist-reviews',selectedDate,management?.store ?? 'all'],
    queryFn: async () => {
      const params = new URLSearchParams({date:selectedDate});
      if (management) params.set('store',management.store);
      const res = await appFetch(`/api/checklist-reviews?${params}`,{headers:accessHeaders(),cache:'no-store'});
      if (!res.ok) throw new Error('Fehler beim Laden');
      return res.json();
    },
    retry:false, gcTime:0, staleTime:0, enabled:!!selectedDate,
  });

  const { toast } = useToast();
  const settingUrl = `/api/settings/${MANAGEMENT_MISSING_SETTING_KEY}`;
  const { data: managementSetting, isLoading: managementSettingLoading } = useQuery<{ value: boolean } | null>({
    enabled: !management,
    queryKey: [settingUrl],
    queryFn: async () => {
      const res = await appFetch(settingUrl);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to load setting");
      return res.json();
    },
  });
  const reportManagement = managementSetting ? managementSetting.value : true;
  const toggleManagement = useMutation({
    mutationFn: (value: boolean) =>
      apiRequest("PUT", settingUrl, {
        value,
        description: "Betriebsleitung unter Fehlende Checklisten melden",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [settingUrl] });
      queryClient.invalidateQueries({ queryKey: ["/api/checklist-reviews"] });
    },
    onError: () => {
      toast({ title: "Fehler", description: "Einstellung konnte nicht gespeichert werden.", variant: "destructive" });
    },
  });

  const open = data?.missing.filter(e => !e.history.length).length ?? 0;
  const hasMissing = (data?.totalMissing ?? 0) > 0;

  return (<>
    <DoughCheck query={dough} management={management}/>
    <Card className={`mb-4 border-2 ${!data || isError ? "border-gray-200" : hasMissing ? "border-red-200 bg-red-50/40" : "border-green-200 bg-green-50"}`}>
      <CardHeader className="py-3 px-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            {hasMissing ? (
              <AlertTriangle className="text-red-500 shrink-0" size={20} />
            ) : (
              <CheckCircle2 className="text-green-500 shrink-0" size={20} />
            )}
            <CardTitle className="text-base font-semibold">
              Fehlende Checklisten {management?.store}
              {data && (
                <span className={`ml-2 text-sm font-normal ${hasMissing ? "text-red-600" : "text-green-600"}`}>
                  {hasMissing
                    ? `${data.totalMissing} fehlend`
                    : "Alle vollständig"}
                </span>
              )}
            </CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 text-sm text-gray-600">
              <Calendar size={14} />
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-7 w-36 text-xs px-2"
                max={yesterday}
              />
            </div>
            {!management && <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </Button>}
          </div>
        </div>
      </CardHeader>

      {expanded && (
        <CardContent className="pt-0 px-4 pb-3">
          {!management && <div className="flex items-center gap-2 mb-3 pb-3 border-b border-gray-200">
            <Switch
              id="missing-include-management"
              checked={reportManagement}
              disabled={managementSettingLoading || toggleManagement.isPending}
              onCheckedChange={(checked) => toggleManagement.mutate(checked)}
              data-testid="switch-missing-include-management"
            />
            <Label htmlFor="missing-include-management" className="text-sm text-gray-700 cursor-pointer">
              Betriebsleitung melden
            </Label>
          </div>}
          {isError ? <p role="alert" className="text-sm text-red-800">Laden fehlgeschlagen. <button onClick={()=>refetch()} className="underline">Erneut versuchen</button> oder <a className="underline" href={management?'/betriebsleitung-login':'/admin-login'}>neu anmelden</a>.</p> : isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-5 w-1/2" />
            </div>
          ) : data && hasMissing ? (
            <>
              <p className="text-xs text-gray-500 mb-3">
                {formatDate(selectedDate)} – {data.submittedCount} eingereicht, {data.totalMissing} fehlend
              </p>
              <ReviewList report={data} author={management?.author} refresh={refetch} key={selectedDate}/>
            </>
          ) : data ? (
            <p className="text-sm text-green-700">
              Alle erwarteten Checklisten wurden am {formatDate(selectedDate)} eingereicht.
            </p>
          ) : null}
          {management && <div className="mt-4 space-y-2">
            {selectedDate!==yesterday ? <Button className="w-full" onClick={()=>setSelectedDate(yesterday)}>Zurück zum Vortag</Button> : <>
              {!doughAnswered && <p className="text-sm font-medium">Bitte zuerst die heutige Teigkontrolle oben beantworten.</p>}
              {open>0 && <p className="text-sm">Bitte für alle offenen Listen des Vortags eine Stellungnahme speichern. Nachkontrollen können später abgeschlossen werden.</p>}
              <Button className="w-full" disabled={!doughAnswered || !data || isFetching || isError || open>0} onClick={()=>{
                if (dough.data?.date !== todayBerlin()) { void dough.refetch(); return; }
                management.proceed();
              }}>Weiter zur Betriebsleiter-Checkliste</Button>
            </>}
          </div>}
        </CardContent>
      )}
    </Card>
  </>);
}
