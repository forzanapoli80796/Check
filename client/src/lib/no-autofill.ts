/**
 * Attributes for free-text name fields that must never show browser autofill
 * (Chrome / Google Pay offers saved credit cards on "name" fields and ignores autocomplete="off").
 * Use together with a neutral id/name that does not contain "name".
 */
export const noAutofillProps = {
  autoComplete: "one-time-code",
  autoCorrect: "off",
  spellCheck: false,
  "data-1p-ignore": "true",
  "data-lpignore": "true",
  "data-form-type": "other",
} as const;
