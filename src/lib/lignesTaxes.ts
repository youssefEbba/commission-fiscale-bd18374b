// Lignes de droits et taxes d'une utilisation douanière : vides au départ (placeholder « 0 »),
// pour que la saisie ne s'ajoute plus derrière un 0. Une ligne laissée vide vaut 0 à l'envoi.

/** Valeur de départ d'une ligne de taxe : vide, pas 0. */
export const VALEUR_TAXE_VIDE = undefined as unknown as number;

/** Avant l'envoi : une valeur vide ou invalide part à 0. */
export function lignesTaxesPourEnvoi<T extends { valeurTaxe?: number | string | null }>(lignes: T[]): (T & { valeurTaxe: number })[] {
  return lignes.map((l) => ({ ...l, valeurTaxe: Number(l.valeurTaxe) || 0 }));
}
