import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { MANAGEMENT_MISSING_SETTING_KEY } from "@shared/management";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Calendar } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";

interface MissingEntry {
  categoryId: string;
  categoryName: string;
  store: string;
  shiftType: string;
}

interface MissingChecklistsResponse {
  date: string;
  totalMissing: number;
  missing: MissingEntry[];
  submittedCount: number;
}

const SHIFT_LABELS: Record<string, string> = {
  frühschicht_schichtanfang: "Frühschicht – Anfang",
  frühschicht_schichtende: "Frühschicht – Ende",
  spätschicht_schichtanfang: "Spätschicht – Anfang",
  spätschicht_schichtende: "Spätschicht – Ende",
  keine_schicht: "Einfache Checkliste",
};

function getYesterday(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().split("T")[0];
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
}

export default function MissingChecklists() {
  const [expanded, setExpanded] = useState(true);
  const [selectedDate, setSelectedDate] = useState<string>(getYesterday());

  const { data, isLoading } = useQuery<MissingChecklistsResponse>({
    queryKey: ["/api/missing-checklists", selectedDate],
    queryFn: async () => {
      const res = await fetch(`/api/missing-checklists?date=${selectedDate}`);
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
  });

  const { toast } = useToast();
  const settingUrl = `/api/settings/${MANAGEMENT_MISSING_SETTING_KEY}`;
  const { data: managementSetting, isLoading: managementSettingLoading } = useQuery<{ value: boolean } | null>({
    queryKey: [settingUrl],
    queryFn: async () => {
      const res = await fetch(settingUrl);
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
      queryClient.invalidateQueries({ queryKey: ["/api/missing-checklists"] });
    },
    onError: () => {
      toast({ title: "Fehler", description: "Einstellung konnte nicht gespeichert werden.", variant: "destructive" });
    },
  });

  // The backend already filters day-restricted and INVENTUR/NON-FOOD entries.
  // Use the API data directly; totalMissing is also pre-filtered.
  const filteredMissing = data?.missing ?? [];

  const grouped = filteredMissing.reduce<Record<string, MissingEntry[]>>((acc, entry) => {
    const key = entry.categoryName;
    if (!acc[key]) acc[key] = [];
    acc[key].push(entry);
    return acc;
  }, {});

  const hasMissing = (data?.totalMissing ?? 0) > 0;

  return (
    <Card className={`mb-4 border-2 ${hasMissing ? "border-red-200 bg-red-50" : "border-green-200 bg-green-50"}`}>
      <CardHeader className="py-3 px-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            {hasMissing ? (
              <AlertTriangle className="text-red-500 shrink-0" size={20} />
            ) : (
              <CheckCircle2 className="text-green-500 shrink-0" size={20} />
            )}
            <CardTitle className="text-base font-semibold">
              Fehlende Checklisten
              {data && (
                <span className={`ml-2 text-sm font-normal ${hasMissing ? "text-red-600" : "text-green-600"}`}>
                  {hasMissing
                    ? `${filteredMissing.length} fehlend`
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
                max={getYesterday()}
              />
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </Button>
          </div>
        </div>
      </CardHeader>

      {expanded && (
        <CardContent className="pt-0 px-4 pb-3">
          <div className="flex items-center gap-2 mb-3 pb-3 border-b border-gray-200">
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
          </div>
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-5 w-1/2" />
            </div>
          ) : data && hasMissing ? (
            <>
              <p className="text-xs text-gray-500 mb-3">
                {formatDate(selectedDate)} – {data.submittedCount} eingereicht, {filteredMissing.length} fehlend
              </p>
              <div className="space-y-3">
                {Object.entries(grouped).map(([categoryName, entries]) => (
                  <div key={categoryName}>
                    <p className="text-sm font-semibold text-gray-800 mb-1">{categoryName}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {entries.map((entry, i) => (
                        <Badge
                          key={i}
                          variant="outline"
                          className="text-xs bg-white border-red-300 text-red-700 font-normal"
                        >
                          <span className="font-semibold mr-1">{entry.store}</span>
                          {SHIFT_LABELS[entry.shiftType] || entry.shiftType}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : data ? (
            <p className="text-sm text-green-700">
              Alle erwarteten Checklisten wurden am {formatDate(selectedDate)} eingereicht.
            </p>
          ) : null}
        </CardContent>
      )}
    </Card>
  );
}
