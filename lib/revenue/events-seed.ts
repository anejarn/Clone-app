import type { RevenueEventAdjustment } from "./rules";

/**
 * The provisional calendar of events of Marrakech and Morocco (Lot 12), to start from: every date is to be checked by
 * the associés (toVerify), the religious ones especially (Ramadan and the Aïds follow the moon sighting, announced a
 * day or two before). Copied into an organization's revenue_events once (« Ajouter la liste provisoire »; skipped when
 * an event of the same name and first night is already there), then edited freely.
 */

export type RevenueEventCategory = "SCHOOL_HOLIDAY" | "RELIGIOUS" | "NATIONAL" | "FESTIVAL" | "SPORT" | "OTHER";

export interface SeedEvent {
  name: string;
  category: RevenueEventCategory;
  startDate: string;
  endDate: string;
  adjustment: RevenueEventAdjustment;
  toVerify: boolean;
  notes: string;
}

const pct = (bps: number): RevenueEventAdjustment => ({ type: "PERCENT", bps });
const SCHOOL = "Calendrier officiel à confirmer (zones et dates)";
const MOON = "Date approximative : dépend de l'observation de la lune, à vérifier";

export const PROVISIONAL_EVENTS: readonly SeedEvent[] = [
  // France (every zone together: the peak is where they overlap).
  { name: "Vacances de Noël (France)", category: "SCHOOL_HOLIDAY", startDate: "2026-12-19", endDate: "2027-01-03", adjustment: pct(2_000), toVerify: true, notes: SCHOOL },
  { name: "Vacances d'hiver (France, toutes zones)", category: "SCHOOL_HOLIDAY", startDate: "2027-02-06", endDate: "2027-03-07", adjustment: pct(1_000), toVerify: true, notes: SCHOOL },
  { name: "Vacances de printemps (France, toutes zones)", category: "SCHOOL_HOLIDAY", startDate: "2027-04-03", endDate: "2027-05-02", adjustment: pct(1_500), toVerify: true, notes: SCHOOL },
  { name: "Pont de l'Ascension (France)", category: "SCHOOL_HOLIDAY", startDate: "2027-05-05", endDate: "2027-05-08", adjustment: pct(1_000), toVerify: true, notes: SCHOOL },
  { name: "Vacances d'été (France)", category: "SCHOOL_HOLIDAY", startDate: "2027-07-03", endDate: "2027-08-31", adjustment: pct(500), toVerify: true, notes: SCHOOL },
  { name: "Vacances de la Toussaint (France)", category: "SCHOOL_HOLIDAY", startDate: "2027-10-16", endDate: "2027-10-31", adjustment: pct(1_500), toVerify: true, notes: SCHOOL },
  { name: "Vacances de Noël 2027 (France)", category: "SCHOOL_HOLIDAY", startDate: "2027-12-18", endDate: "2028-01-02", adjustment: pct(2_000), toVerify: true, notes: SCHOOL },
  // Spain.
  { name: "Navidad (Espagne)", category: "SCHOOL_HOLIDAY", startDate: "2026-12-23", endDate: "2027-01-06", adjustment: pct(1_500), toVerify: true, notes: SCHOOL },
  { name: "Semana Santa (Espagne)", category: "SCHOOL_HOLIDAY", startDate: "2027-03-20", endDate: "2027-03-28", adjustment: pct(2_000), toVerify: true, notes: SCHOOL },
  { name: "Puente de diciembre (Espagne)", category: "SCHOOL_HOLIDAY", startDate: "2027-12-04", endDate: "2027-12-08", adjustment: pct(1_000), toVerify: true, notes: SCHOOL },
  // Belgium (Fédération Wallonie-Bruxelles, then Flanders at Easter).
  { name: "Congé de détente / carnaval (Belgique)", category: "SCHOOL_HOLIDAY", startDate: "2027-02-13", endDate: "2027-02-28", adjustment: pct(1_000), toVerify: true, notes: SCHOOL },
  { name: "Paasvakantie (Belgique, Flandre)", category: "SCHOOL_HOLIDAY", startDate: "2027-03-27", endDate: "2027-04-11", adjustment: pct(1_000), toVerify: true, notes: SCHOOL },
  { name: "Vacances de printemps (Belgique, FWB)", category: "SCHOOL_HOLIDAY", startDate: "2027-04-24", endDate: "2027-05-09", adjustment: pct(1_000), toVerify: true, notes: SCHOOL },
  { name: "Congé d'automne (Belgique, FWB)", category: "SCHOOL_HOLIDAY", startDate: "2027-10-16", endDate: "2027-10-31", adjustment: pct(1_000), toVerify: true, notes: SCHOOL },
  // Religious (Hijri calendar: approximate).
  { name: "Ramadan", category: "RELIGIOUS", startDate: "2027-02-08", endDate: "2027-03-09", adjustment: pct(-1_000), toVerify: true, notes: MOON },
  { name: "Aïd al-Fitr", category: "RELIGIOUS", startDate: "2027-03-10", endDate: "2027-03-12", adjustment: pct(1_500), toVerify: true, notes: MOON },
  { name: "Aïd al-Adha", category: "RELIGIOUS", startDate: "2027-05-16", endDate: "2027-05-19", adjustment: pct(1_500), toVerify: true, notes: MOON },
  { name: "Aïd al-Mawlid", category: "RELIGIOUS", startDate: "2027-08-14", endDate: "2027-08-16", adjustment: pct(500), toVerify: true, notes: MOON },
  // National holidays (long weekends of Moroccan guests).
  { name: "Fête du Trône", category: "NATIONAL", startDate: "2027-07-29", endDate: "2027-07-31", adjustment: pct(1_000), toVerify: true, notes: "Fête nationale du 30 juillet" },
  { name: "Marche verte et fête de l'Indépendance", category: "NATIONAL", startDate: "2027-11-05", endDate: "2027-11-07", adjustment: pct(500), toVerify: true, notes: "6 et 18 novembre" },
  // Festivals and big events of Marrakech.
  { name: "Marathon international de Marrakech", category: "FESTIVAL", startDate: "2027-01-29", endDate: "2027-01-31", adjustment: pct(1_500), toVerify: true, notes: "Fin janvier, date à confirmer" },
  { name: "Marrakech du Rire", category: "FESTIVAL", startDate: "2027-06-09", endDate: "2027-06-13", adjustment: pct(1_500), toVerify: true, notes: "Juin, date à confirmer" },
  { name: "Festival national des arts populaires", category: "FESTIVAL", startDate: "2027-07-01", endDate: "2027-07-05", adjustment: pct(1_000), toVerify: true, notes: "Juillet, date à confirmer" },
  { name: "Festival Gnaoua (Essaouira)", category: "FESTIVAL", startDate: "2027-06-24", endDate: "2027-06-27", adjustment: pct(500), toVerify: true, notes: "Effet régional, date à confirmer" },
  { name: "Festival international du film de Marrakech", category: "FESTIVAL", startDate: "2027-11-26", endDate: "2027-12-04", adjustment: pct(2_000), toVerify: true, notes: "Fin novembre – début décembre, date à confirmer" },
  { name: "Réveillon du Nouvel An", category: "OTHER", startDate: "2027-12-30", endDate: "2028-01-01", adjustment: pct(3_000), toVerify: false, notes: "" },
  // Football: placeholders to complete when the fixtures are known.
  { name: "Coupe du monde 2030 (Maroc, Espagne, Portugal)", category: "SPORT", startDate: "2030-06-08", endDate: "2030-07-21", adjustment: pct(2_000), toVerify: true, notes: "Emplacement : dates officielles et matchs à Marrakech à compléter" },
  { name: "Matchs au Grand Stade de Marrakech (Coupe du monde 2030)", category: "SPORT", startDate: "2030-06-15", endDate: "2030-07-05", adjustment: pct(4_000), toVerify: true, notes: "Emplacement : remplacer par les soirs de match (veille et lendemain compris)" },
  { name: "Matchs de la CAN au Maroc (à compléter)", category: "SPORT", startDate: "2027-12-31", endDate: "2027-12-31", adjustment: pct(0), toVerify: true, notes: "Emplacement : aucun match connu ; dupliquer pour chaque soir de match à Marrakech" },
];

export const EVENT_CATEGORY_LABEL: Record<RevenueEventCategory, string> = {
  SCHOOL_HOLIDAY: "Vacances scolaires",
  RELIGIOUS: "Fête religieuse",
  NATIONAL: "Fête nationale",
  FESTIVAL: "Festival",
  SPORT: "Sport",
  OTHER: "Autre",
};
