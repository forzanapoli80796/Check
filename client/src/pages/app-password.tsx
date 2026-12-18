import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Lock, Eye, EyeOff } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { appFetch } from "@/lib/app-access";
import AppLogo from "@/components/app-logo";

export default function AppPassword() {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [, navigate] = useLocation();
  const { toast } = useToast();
  
  const [isLoading,setLoading] = useState(false);
  useEffect(() => {
    if (sessionStorage.getItem('appAuthenticated') !== 'true') return;
    let active = true;
    appFetch('/api/access/session').then(res=>{
      if (active && res.ok) navigate('/role-selection');
    }).catch(()=>{});
    return ()=>{ active=false; };
  },[navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || !password) return;
    setLoading(true);
    try {
      const res = await appFetch('/api/access/login', {
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:password}),
      });
      if (!res.ok) {
        const body = await res.json().catch(()=>({}));
        toast({title:'Anmeldung fehlgeschlagen',description:body.message || 'Bitte erneut versuchen.',variant:'destructive'});
        setPassword('');
        return;
      }
      const session = await appFetch('/api/access/session');
      if (!session.ok) throw new Error();
      sessionStorage.setItem('appAuthenticated','true');
      navigate('/role-selection');
    } catch {
      toast({title:'Anmeldung nicht möglich',description:'Bitte Verbindung und Cookie-Einstellungen prüfen.',variant:'destructive'});
    } finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100 flex flex-col items-center justify-center p-4">
      {/* Logo */}
      <div className="mb-8">
        <AppLogo imgClassName="h-32 sm:h-48 object-contain" />
      </div>

      <Card className="w-full max-w-md shadow-xl">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl font-bold flex items-center justify-center gap-2">
            <Lock className="w-6 h-6" />
            App-Zugang
          </CardTitle>
          <p className="text-sm text-gray-600 mt-2">
            Bitte gib das Passwort ein, um fortzufahren
          </p>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                name="forzacheck-access"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleSubmit(e as any); }}
                placeholder="Passwort eingeben"
                className="pr-10 text-lg"
                autoFocus
                data-testid="input-app-password"
                style={{ WebkitTextSecurity: showPassword ? 'none' : 'disc' } as React.CSSProperties}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                data-testid="button-toggle-password"
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            
            <Button 
              type="button"
              onClick={handleSubmit as any}
              className="w-full h-12 text-lg"
              disabled={!password || isLoading}
              data-testid="button-submit-password"
            >
              {isLoading ? "Lade..." : "Anmelden"}
            </Button>
          </div>
        </CardContent>
      </Card>
      
      <p className="mt-6 text-xs text-gray-500 text-center">
        © 2026 ForzaCheck - Alle Rechte vorbehalten
      </p>
    </div>
  );
}