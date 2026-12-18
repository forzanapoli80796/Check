import { Redirect } from 'wouter';

// Legacy links already pass through AuthWrapper's server-side session check.
export default function EmployeePassword() {
  const role = new URLSearchParams(window.location.search).get('role');
  return <Redirect to={role === 'teig' ? '/teig' : '/employee?role=mitarbeiter'} />;
}
