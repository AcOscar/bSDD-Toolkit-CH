import type { Bwd16Category } from "./types";

export const DEFAULT_BWD16_CATEGORIES: Bwd16Category[] = [
  { code: "O", label: "Organisation und Administration" },
  { code: "K", label: "Kosten und Verträge" },
  { code: "B", label: "Konzepte und Beschriebe" },
  { code: "V", label: "Visualisierungen" },
];

export const DEFAULT_BWD16_SUBCATEGORIES: Bwd16Category[] = [
  // O – Organisation und Administration
  { code: "O01", label: "Stammorganisation" },
  { code: "O02", label: "Projektmanagement" },
  { code: "O03", label: "Betriebsorganisation" },
  { code: "O04", label: "Qualitätsmanagement" },
  { code: "O05", label: "Informationsmanagement" },
  { code: "O06", label: "Termine" },
  { code: "O07", label: "Einsatzpläne" },
  { code: "O08", label: "Dokumentenverzeichnisse" },
  { code: "O09", label: "Verzeichnisse" },
  { code: "O10", label: "Korrespondenz und Protokolle" },
  { code: "O11", label: "Quittungen" },
  { code: "O12", label: "Veröffentlichungen" },
  { code: "O13", label: "Gesuche" },
  { code: "O14", label: "Bewilligungen" },
  { code: "O15", label: "Technische Protokolle" },
  { code: "O16", label: "Journale" },
  // K – Kosten und Verträge
  { code: "K01", label: "Kostenplanung" },
  { code: "K02", label: "Ausschreibungsunterlagen" },
  { code: "K03", label: "Vertragsunterlagen" },
  { code: "K04", label: "Kostenüberwachung" },
  { code: "K05", label: "Rechnungsunterlagen" },
  { code: "K06", label: "Kostenabrechnung" },
  { code: "K07", label: "Garantieunterlagen" },
  { code: "K08", label: "Bewertungen" },
  { code: "K09", label: "Versicherungspolicen" },
  // B – Konzepte und Beschriebe
  { code: "B01", label: "Rahmenbedingungen" },
  { code: "B02", label: "Grundstücksinformationen" },
  { code: "B03", label: "Pflichtenhefte" },
  { code: "B04", label: "Strategien" },
  { code: "B05", label: "Analysen und Studien" },
  { code: "B06", label: "Gutachten" },
  { code: "B07", label: "Nachweise" },
  { code: "B10", label: "Nutzungskonzepte" },
  { code: "B11", label: "Betriebskonzepte" },
  { code: "B12", label: "Fachkonzepte" },
  { code: "B13", label: "Vereinbarungen und Erklärungen" },
  { code: "B14", label: "Kennzahlen und Statistiken" },
  { code: "B15", label: "Simulationen und Messungen" },
  { code: "B17", label: "Berichte" },
  { code: "B18", label: "Anleitungen" },
  { code: "B19", label: "Technische Verzeichnisse" },
  { code: "B20", label: "Software-Anwendungen" },
  // V – Visualisierungen
  { code: "V01", label: "Kommunale Pläne" },
  { code: "V02", label: "Übergeordnete Pläne" },
  { code: "V03", label: "Studienpläne" },
  { code: "V04", label: "Vorprojektpläne" },
  { code: "V05", label: "Bauprojektpläne" },
  { code: "V06", label: "Ausschreibungspläne" },
  { code: "V07", label: "Pläne Architektur und Konstruktion" },
  { code: "V08", label: "Pläne Technik" },
  { code: "V09", label: "Pläne Sicherheit" },
  { code: "V10", label: "Weitere Pläne" },
  { code: "V11", label: "Bewirtschaftungspläne" },
];

export function effectiveBwd16Categories(list?: Bwd16Category[] | null): Bwd16Category[] {
  return list ?? DEFAULT_BWD16_CATEGORIES;
}

export function effectiveBwd16Subcategories(list?: Bwd16Category[] | null): Bwd16Category[] {
  return list ?? DEFAULT_BWD16_SUBCATEGORIES;
}

/** True when the trimmed DTC starts with an ASCII letter (A–Z). */
export function dtcHasValidFirstLetter(dtc: string | null | undefined): boolean {
  return /^[A-Za-z]/.test((dtc ?? "").trim());
}

/** 1-character BWD16 code: first character of DTC (must be a letter, uppercased). */
export function dtcCode1(dtc: string | null | undefined): string {
  const s = (dtc ?? "").trim();
  return /^[A-Za-z]/.test(s) ? s[0].toUpperCase() : "";
}

/** 3-character BWD16 code: first 3 non-whitespace characters of DTC (uppercased). */
export function dtcCode3(dtc: string | null | undefined): string {
  const compact = (dtc ?? "").replace(/\s+/g, "");
  return compact.slice(0, 3).toUpperCase();
}

/** Text looked up from the BWD16 1-character table using the first letter of DTC. */
export function dtcCategoryText(dtc: string | null | undefined, categories?: Bwd16Category[] | null): string {
  const c1 = dtcCode1(dtc);
  if (!c1) return "";
  const list = effectiveBwd16Categories(categories);
  return list.find((x) => x.code.trim().toUpperCase() === c1)?.label ?? "";
}

/** Text looked up from the BWD16 3-character table using the first 3 characters of DTC (e.g. V07). */
export function dtcSubcategoryText(dtc: string | null | undefined, subcategories?: Bwd16Category[] | null): string {
  const c3 = dtcCode3(dtc);
  if (c3.length < 3) return "";
  const list = effectiveBwd16Subcategories(subcategories);
  return list.find((x) => x.code.trim().toUpperCase() === c3)?.label ?? "";
}

/** Combined display for 1-character BWD16 category, e.g. "O - Organisation und Administration". */
export function dtcCategoryDisplay(dtc: string | null | undefined, categories?: Bwd16Category[] | null): string {
  const c1 = dtcCode1(dtc);
  if (!c1) return "";
  const label = dtcCategoryText(dtc, categories);
  return label ? `${c1} - ${label}` : c1;
}

/** Combined display for 3-character BWD16 classification, e.g. "V07 - Pläne Architektur und Konstruktion". */
export function dtcSubcategoryDisplay(dtc: string | null | undefined, subcategories?: Bwd16Category[] | null): string {
  const c3 = dtcCode3(dtc);
  if (!c3) return "";
  const label = dtcSubcategoryText(dtc, subcategories);
  return label ? `${c3} - ${label}` : c3;
}
