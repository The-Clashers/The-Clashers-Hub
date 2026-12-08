// The Terms & Data Privacy notice version this build records on sign-up
// (AC-12, SR-23). The value mirrors the default in the profiles migration
// (supabase/migrations/20261202000001_m5_schema_and_retention.sql) so a row
// created by either path agrees on the consent version.
//
// Bump this constant when the /terms notice changes (T-M5-8 owns the page);
// every new sign-up records the version active at sign-up time, and existing
// profile rows keep the version they were created under.
export const CURRENT_TERMS_VERSION = '2026-11-v1';
