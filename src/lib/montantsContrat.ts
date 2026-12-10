// Montants d'un contrat (marché) : montant HT + montant du crédit d'impôt = montant TTC, au centime près.
// Deux montants saisis complètent le troisième ; trois montants discordants bloquent l'envoi.
// Le serveur applique la même règle (400 sinon) ; le HT reste le seul montant obligatoire.

export type ChampMontant = "ht" | "credit" | "ttc";

export interface MontantsContrat {
  ht?: number;
  credit?: number;
  ttc?: number;
  /** Champs saisis par l'utilisateur, le plus récent en dernier ; les autres sont calculés. */
  saisis: ChampMontant[];
}

export const TOLERANCE_MONTANTS = 0.005;
const round2 = (v: number) => Math.round(v * 100) / 100;
const def = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

/** État initial depuis un marché existant (HT et TTC tenus pour saisis, le crédit en découle). */
export function montantsDepuis(m?: { montantContratHt?: number | null; montantCreditImpot?: number | null; montantContratTtc?: number | null } | null): MontantsContrat {
  const ht = def(m?.montantContratHt) ? Number(m!.montantContratHt) : undefined;
  const credit = def(m?.montantCreditImpot) ? Number(m!.montantCreditImpot) : undefined;
  const ttc = def(m?.montantContratTtc) ? Number(m!.montantContratTtc) : undefined;
  const presents = (["ht", "credit", "ttc"] as ChampMontant[]).filter((k) => ({ ht, credit, ttc })[k] != null);
  const saisis = ht != null && ttc != null ? (["ht", "ttc"] as ChampMontant[]) : presents.slice(0, 2);
  return { ht, credit, ttc, saisis };
}

/** Le troisième montant, calculé à partir des deux autres. */
function complete(s: MontantsContrat, manquant: ChampMontant): number | undefined {
  const { ht, credit, ttc } = s;
  if (manquant === "ttc" && def(ht) && def(credit)) return round2(ht + credit);
  if (manquant === "credit" && def(ttc) && def(ht)) return round2(ttc - ht);
  if (manquant === "ht" && def(ttc) && def(credit)) return round2(ttc - credit);
  return undefined;
}

/** Saisie d'un montant : avec deux montants saisis, le troisième est recalculé ; sinon il est vidé. */
export function saisirMontant(s: MontantsContrat, champ: ChampMontant, valeur: number | null | undefined): MontantsContrat {
  const v = def(valeur) ? valeur : undefined;
  let saisis = s.saisis.filter((k) => k !== champ);
  if (v != null) saisis = [...saisis, champ];
  const next: MontantsContrat = { ...s, [champ]: v, saisis };
  const calcules = (["ht", "credit", "ttc"] as ChampMontant[]).filter((k) => !saisis.includes(k));
  if (saisis.length === 2) next[calcules[0]] = complete(next, calcules[0]);
  else if (saisis.length < 2) calcules.forEach((k) => { next[k] = undefined; });
  return next;
}

export type ErreurMontants = "ttc_inferieur" | "discordant" | "negatif";

/** Incohérence bloquante, ou `null`. */
export function erreurMontants(s: MontantsContrat): ErreurMontants | null {
  const { ht, credit, ttc } = s;
  // TTC < HT d'abord : c'est aussi ce qui rend un crédit calculé négatif.
  if (def(ht) && def(ttc) && ttc < ht - TOLERANCE_MONTANTS) return "ttc_inferieur";
  if ([ht, credit, ttc].some((v) => def(v) && v < 0)) return "negatif";
  if (def(ht) && def(credit) && def(ttc) && Math.abs(ht + credit - ttc) > TOLERANCE_MONTANTS) return "discordant";
  return null;
}

/** Champs envoyés au serveur (montants absents omis). */
export function montantsPayload(s: MontantsContrat): { montantContratHt?: number; montantCreditImpot?: number; montantContratTtc?: number } {
  const out: { montantContratHt?: number; montantCreditImpot?: number; montantContratTtc?: number } = {};
  if (def(s.ht)) out.montantContratHt = s.ht;
  if (def(s.credit)) out.montantCreditImpot = s.credit;
  if (def(s.ttc)) out.montantContratTtc = s.ttc;
  return out;
}
