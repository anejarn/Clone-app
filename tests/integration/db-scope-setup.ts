import { setDefaultScope } from "@/lib/server/db-scope";

/**
 * Setup file of the integration project. DATABASE_RLS=on here (vitest.config.mts), as in production; the test files'
 * own fixtures (rows created and checked across organizations with `db`) run on the owner role, as a script would:
 * queries outside any request or explicit scope take this default. The code under test is confined wherever it binds
 * an organization (runInOrganization, a request bound by checkAccess / publicOrgId / a guest token):
 * tests/integration/rls.test.ts runs real handlers that way, with the web server's « none » default.
 */
setDefaultScope({ kind: "system", reason: "integration test fixtures" });
