import { appFetch } from "@/lib/app-access";
import { rememberAccess } from "@/lib/review-access";
import { useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, Briefcase } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import AppLogo from "@/components/app-logo";
import { MANAGEMENT_SESSION_KEY } from "@shared/management";

export default function ManagementLogin() {
  const [, navigate] = useLocation();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  const verify = useMutation({
    retry:false,
    mutationFn: async (value: string) => {
      const response = await appFetch("/api/management/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: value }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "Anmeldung fehlgeschlagen.");
      rememberAccess(response);
      return body;
    },
    onSuccess: () => {
      sessionStorage.setItem(MANAGEMENT_SESSION_KEY, "1");
      navigate("/employee?role=betriebsleitung");
    },
    onError: (err: Error) => {
      setError(err.message === "Ungültiges Passwort" ? "Ungültiges Passwort. Bitte versuche es erneut." : err.message);
      setCode("");
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (code) verify.mutate(code);
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <div className="flex justify-center py-4 sm:py-6">
        <AppLogo asLink imgClassName="h-14 sm:h-16 object-contain" />
      </div>
      <div className="flex-1 flex items-center justify-center px-3 sm:px-4">
        <Card className="max-w-md w-full shadow-lg border border-gray-100">
          <CardContent className="pt-6">
            <form onSubmit={submit} className="space-y-4">
              <h2 className="text-2xl font-medium text-center mb-2 flex items-center justify-center gap-2">
                <Briefcase className="w-6 h-6 text-emerald-600" aria-hidden="true" />
                Betriebsleitung
              </h2>
              <p className="text-sm text-center text-gray-600 mb-4">Bitte gib das Passwort für die Betriebsleitung ein.</p>
              <Input
                type="text"
                name="forzacheck-management"
                autoComplete="off"
                aria-label="Passwort Betriebsleitung"
                placeholder="Passwort eingeben"
                value={code}
                onChange={e => setCode(e.target.value)}
                autoFocus
                style={{ WebkitTextSecurity: "disc" } as React.CSSProperties}
                data-testid="input-management-password"
              />
              <Button type="submit" className="w-full" disabled={!code || verify.isPending} data-testid="button-management-submit">
                {verify.isPending ? "Überprüfung..." : "Bestätigen"}
              </Button>
              {error && (
                <Alert className="border-destructive" role="alert">
                  <AlertDescription className="text-destructive">{error}</AlertDescription>
                </Alert>
              )}
              <Button type="button" variant="ghost" className="w-full" onClick={() => navigate("/role-selection")}>
                <ArrowLeft className="w-4 h-4 mr-2" />Zurück
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
