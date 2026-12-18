const key = 'review-access';
export function rememberAccess(response: Response) {
  const value = response.headers.get('X-Review-Access');
  if (!value) throw new Error('Bitte erneut anmelden.');
  sessionStorage.setItem(key,value);
}
export function accessHeaders(): Record<string,string> {
  const value = sessionStorage.getItem(key);
  return value ? {'X-Review-Access':value} : {};
}
export function clearAccess() { sessionStorage.removeItem(key); }
