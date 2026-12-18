import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { appFetch } from '@/lib/app-access';
import { isManagementRoute } from '@/lib/management';

export default function AuthWrapper({children}: {children:React.ReactNode}) {
  const [location,navigate] = useLocation();
  const [allowed,setAllowed] = useState('');
  const [error,setError] = useState(false);
  const management = isManagementRoute();
  const page = `${location}:${management}`;
  useEffect(()=>{
    if (sessionStorage.getItem('appAuthenticated')!=='true') {navigate('/'); return;}
    let active = true;
    appFetch('/api/access/session').then(async res=>{
      if (!res.ok) throw new Error();
      const {level} = await res.json();
      if (!active) return;
      if ((location==='/admin' || location.startsWith('/admin-category-tasks/') || location==='/category-tasks') && level!=='admin') navigate('/admin-login');
      else if (management && level!=='management') navigate('/betriebsleitung-login');
      else setAllowed(page);
    }).catch(()=>{if (active) setError(true);});
    return ()=>{active=false;};
  },[location,management,navigate,page]);
  if (error) return <div role="alert" className="p-6 text-center">Zugang konnte nicht geprüft werden. <a className="underline" href="/">Erneut anmelden</a></div>;
  return allowed===page ? <>{children}</> : null;
}
