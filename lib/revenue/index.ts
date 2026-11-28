/**
 * Gestion des revenus (Lot 12), pure (no database, no clock):
 * - rules.ts: suggested price of a night (events, occupancy, lead time, isolated gaps), floor / ceiling, daily cap;
 * - events-seed.ts: the provisional calendar of events of Marrakech and Morocco;
 * - report.ts: the monthly report of a home (RevPAR, ADR, occupancy, comparisons) from the dashboard's metrics.
 */
export * from "./rules";
export * from "./events-seed";
export * from "./report";
