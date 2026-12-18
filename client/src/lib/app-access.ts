import { accessHeaders, clearAccess } from './review-access';
import { MANAGEMENT_SESSION_KEY } from '@shared/management';

// Scope privileged headers strictly to this app, never to external links or uploads.
export async function appFetch(path:string, init:RequestInit={}) {
  const url = new URL(path,window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) throw new Error('Ungültiges Ziel');
  const headers = new Headers(init.headers);
  headers.set('X-Forza-Request','1');
  for (const [key,value] of Object.entries(accessHeaders())) headers.set(key,value);
  const response = await fetch(url,{...init,headers,credentials:'same-origin',redirect:'error'});
  const required = response.headers.get('X-Login-Required');
  if (required) {
    clearAccess();
    sessionStorage.removeItem(MANAGEMENT_SESSION_KEY);
    if (required === 'app') {
      sessionStorage.removeItem('appAuthenticated');
      if (window.location.pathname !== '/') window.location.replace('/');
    } else if (window.location.pathname.startsWith('/admin')) window.location.replace('/admin-login');
    else window.location.replace('/betriebsleitung-login');
  }
  return response;
}
