import { MANAGEMENT_SESSION_KEY } from "@shared/management";

export const isManagementRoute = () =>
  new URLSearchParams(window.location.search).get("role") === "betriebsleitung";

/** True only on the Betriebsleitung route after a successful password check in this browser tab. */
export const isManagementSession = () =>
  isManagementRoute() && sessionStorage.getItem(MANAGEMENT_SESSION_KEY) === "1";
