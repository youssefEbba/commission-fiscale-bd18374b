/**
 * Routing dynamique des visas selon les enveloppes de crédit.
 *
 * Règles métier (source de vérité back-end) :
 *  - `creditInterieur` = 0  → DGI hors workflow (pas de visa, pas d'onglet, pas de file)
 *  - `creditExterieur` = 0  → DGD hors workflow
 *  - Correction    : les 4 directions visent toujours, la DGD en premier (note du 23/12/2026)
 *  - Mise en place : DGTCP toujours requis (+ DGI / DGD selon crédits) puis Président
 *  - Ancien dossier sans crédits renseignés → rétrocompat : tous les organismes requis.
 */

export type VisaOrg = "DGD" | "DGTCP" | "DGI" | "DGB" | "PRESIDENT";

export interface CreditsSource {
  creditInterieur?: number | string | null;
  creditExterieur?: number | string | null;
}

export function isPositive(v: number | string | null | undefined): boolean {
  return v != null && v !== "" && Number(v) > 0;
}

/**
 * Résout les crédits d'un dossier : le back n'expose pas toujours
 * `creditInterieur` / `creditExterieur` à la racine (cas des demandes de
 * correction), ils se trouvent alors dans `modeleFiscal.recapitulatif`.
 */
export function resolveCredits(d?: any): CreditsSource {
  // Une fois la correction saisie (déclaration d'origine conservée à part), les montants
  // racine sont les montants RETENUS — y compris un zéro : le modèle fiscal ne fait plus foi.
  if (d && (d.creditExterieurDeclare != null || d.creditInterieurDeclare != null)) {
    return { creditInterieur: d.creditInterieur ?? null, creditExterieur: d.creditExterieur ?? null };
  }
  const recap = d?.modeleFiscal?.recapitulatif;
  const fiscInt = d?.modeleFiscal?.fiscaliteInterieure;
  const creditInterieur = isPositive(d?.creditInterieur)
    ? d.creditInterieur
    : isPositive(recap?.creditInterieur)
      ? recap.creditInterieur
      : fiscInt?.creditInterieur ?? d?.creditInterieur ?? null;
  const creditExterieur = isPositive(d?.creditExterieur)
    ? d.creditExterieur
    : recap?.creditExterieur ?? d?.creditExterieur ?? null;
  return { creditInterieur, creditExterieur };
}


export function hasCreditInterieur(d?: CreditsSource | null): boolean {
  return isPositive(d?.creditInterieur);
}

export function hasCreditExterieur(d?: CreditsSource | null): boolean {
  return isPositive(d?.creditExterieur);
}

/** Rétrocompat : aucun crédit renseigné → on ne masque rien. */
function isLegacy(d?: CreditsSource | null): boolean {
  return !hasCreditInterieur(d) && !hasCreditExterieur(d);
}

/** Visa déjà posé sur la demande (pour l'exception des dossiers engagés avant la note du 23/12/2026). */
export interface VisaCorrectionPose {
  role?: string | null;
  decision?: string | null;
  creditInterieurRetenu?: number | null;
}

/**
 * Exception de la note du 23/12/2026 : la DGI a déjà visé en premier en saisissant le crédit
 * intérieur retenu (ancienne règle « crédit extérieur nul ») — la demande termine dans cet ordre.
 */
export function correctionAncienOrdreDgi(decisions?: readonly VisaCorrectionPose[] | null): boolean {
  return !!decisions?.some((d) => d.role === "DGI" && d.decision === "VISA" && d.creditInterieurRetenu != null);
}

/**
 * Organismes dont le visa est requis pour la CORRECTION, dans l'ordre du circuit.
 * Les 4 acteurs visent TOUJOURS : la DGD en premier, puis la DGI, la DGB, et le Trésor (DGTCP) en
 * dernier, juste avant le Président. Repli local : l'écran lit d'abord `GET /visas`.
 */
export function requiredVisasCorrection(
  d?: CreditsSource | null,
  decisions?: readonly VisaCorrectionPose[] | null,
): VisaOrg[] {
  return firstVisaRoleCorrection(d, decisions) === "DGI"
    ? ["DGI", "DGD", "DGB", "DGTCP"]
    : ["DGD", "DGI", "DGB", "DGTCP"];
}

/**
 * Document à déposer avant de viser (correction) — repli quand `codeDocumentRequis` est illisible :
 *  - DGD : « Offre fiscale corrigée », toujours (avec les crédits retenus, même un crédit intérieur seul)
 *  - DGI / DGTCP / DGB : aucun
 * Exception (DGI déjà visée avec crédit intérieur retenu) : ancienne règle par les montants.
 */
export function requiredPreVisaDocCorrection(
  role: string | null | undefined,
  d: CreditsSource | null | undefined,
  decisions?: readonly VisaCorrectionPose[] | null,
): string | null {
  if (correctionAncienOrdreDgi(decisions)) {
    const ext = hasCreditExterieur(d);
    if (role === "DGD") return ext ? "OFFRE_FISCALE_CORRIGEE" : null;
    if (role === "DGI") return !ext && hasCreditInterieur(d) ? "CREDIT_INTERIEUR" : null;
    return null;
  }
  return role === "DGD" ? "OFFRE_FISCALE_CORRIGEE" : null;
}

/**
 * Rôle devant apposer son visa EN PREMIER pour la correction — repli quand
 * `visaPrealableManquant` est illisible : la DGD, toujours ; la DGI seulement pour une demande
 * qu'elle a déjà visée en premier selon l'ancienne règle.
 */
export function firstVisaRoleCorrection(
  d: CreditsSource | null | undefined,
  decisions?: readonly VisaCorrectionPose[] | null,
): VisaOrg | null {
  if (correctionAncienOrdreDgi(decisions) && !hasCreditExterieur(d)) return "DGI";
  return "DGD";
}




/** Organismes dont le visa est requis pour la MISE EN PLACE du certificat. */
export function requiredVisasCertificat(d?: CreditsSource | null): VisaOrg[] {
  if (isLegacy(d)) return ["DGI", "DGD", "DGTCP"];
  const hasInt = hasCreditInterieur(d);
  const hasExt = hasCreditExterieur(d);
  const roles: VisaOrg[] = ["DGTCP"];
  if (hasInt) roles.unshift("DGI");
  if (hasExt) roles.splice(hasInt ? 1 : 0, 0, "DGD");
  return roles;
}

export function isVisaRequired(
  role: string | null | undefined,
  d: CreditsSource | null | undefined,
  process: "correction" | "certificat",
): boolean {
  if (!role) return false;
  const list = process === "correction" ? requiredVisasCorrection(d) : requiredVisasCertificat(d);
  return list.includes(role as VisaOrg);
}

/**
 * Exclusion d'un organisme du circuit — ne s'applique QU'À la mise en place (certificat).
 * Pour la correction, les 4 acteurs sont toujours concernés.
 */
export function isRoleExcluded(role: string | null | undefined, d: CreditsSource | null | undefined): boolean {
  if (role === "DGD") return !isLegacy(d) && !hasCreditExterieur(d);
  if (role === "DGI") return !isLegacy(d) && !hasCreditInterieur(d);
  return false;
}


/** `true` si tous les visas requis sont posés. */
export function allRequiredVisasPosed(
  d: CreditsSource | null | undefined,
  decisions: Array<{ role?: string | null; decision?: string | null }>,
  process: "correction" | "certificat",
): boolean {
  const required = process === "correction" ? requiredVisasCorrection(d) : requiredVisasCertificat(d);
  return required.every((role) => decisions.some((dec) => dec.role === role && dec.decision === "VISA"));
}

/**
 * Le Trésor (DGTCP) vise en dernier, avant le Président : membres requis dont le visa manque encore.
 * Source : `GET /visas` (lignes requises non posées) quand il est lisible, sinon les décisions déjà chargées.
 * Le serveur refuse le visa DGTCP en 400 tant que la liste n'est pas vide ; les demandes de pièces restent permises.
 */
export function visasAttendusAvantTresor(
  serveur: { role: string; requis: boolean; pose: boolean }[] | null | undefined,
  decisions: { role?: string | null; decision?: string | null }[],
  credits?: CreditsSource | null,
): VisaOrg[] {
  const autre = (r: string) => r !== "DGTCP" && r !== "PRESIDENT";
  if (serveur && serveur.length) {
    return serveur.filter((v) => v.requis && !v.pose && autre(v.role)).map((v) => v.role as VisaOrg);
  }
  return requiredVisasCorrection(credits).filter((r) => autre(r) && !decisions.some((d) => d.role === r && d.decision === "VISA"));
}
