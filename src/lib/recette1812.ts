// Règles d'écran issues de la recette du 18/12 (le serveur reste l'autorité et répond 400 sinon).

/** R07 — Le chèque certifié doit couvrir au moins la part « À payer » du bulletin (au centime près). */
export function chequeInferieurAPayer(montant: string | number | null | undefined, aPayer: number | null | undefined): boolean {
  if (aPayer == null || montant == null || montant === "") return false;
  const m = Number(montant);
  return Number.isFinite(m) && m < Number(aPayer) - 0.005;
}

/**
 * R13 — Type de la pièce jointe à une réponse de rejet temporaire : celle demandée quand il n'y en a qu'une
 * (le serveur la déduit aussi), sinon celle choisie ; `undefined` si rien n'est demandé.
 */
export function typePieceReponse(documentsDemandes: string[] | null | undefined, choisi: string | null | undefined): string | undefined {
  const demandes = documentsDemandes ?? [];
  if (demandes.length === 1) return demandes[0];
  return choisi && demandes.includes(choisi) ? choisi : undefined;
}

/** R19 — Crédit dont l'entreprise de l'utilisateur est sous-traitante (autorisée), et non titulaire. */
export function creditSousTraite(c: { entrepriseId?: number | null }, entrepriseUtilisateur: number | null | undefined): boolean {
  return entrepriseUtilisateur != null && c.entrepriseId != null && c.entrepriseId !== entrepriseUtilisateur;
}
