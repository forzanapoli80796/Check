/** Top-level checklist category that only the Betriebsleitung role can see. */
export const MANAGEMENT_CATEGORY_NAME = "Betriebsleitung";
/** Role subcategories inside Betriebsleitung — always without Früh-/Spätschicht. */
export const MANAGEMENT_SUBCATEGORIES = [
  { name: "Betriebsleiter", description: "Checkliste für den Betriebsleiter", icon: "briefcase" },
  { name: "Stellvertretender Betriebsleiter", description: "Checkliste für die stellvertretende Betriebsleitung", icon: "user-check" },
] as const;
/** App setting holding the Betriebsleitung access password (set by an admin). */
export const MANAGEMENT_PASSWORD_KEY = "management_password";
/** Browser session flag set after a successful Betriebsleitung login. */
export const MANAGEMENT_SESSION_KEY = "managementAccess";
/** Boolean setting: report missing Betriebsleitung checklists under "Fehlende Checklisten" (default true). */
export const MANAGEMENT_MISSING_SETTING_KEY = "missing_checklists_include_management";
