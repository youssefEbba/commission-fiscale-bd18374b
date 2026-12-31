// Circuit d'une utilisation : le crédit est débité AVANT le certificat d'utilisation.
//   Douane : DEMANDEE → VISE → CHEQUE_SAISI → ENVOYEE_AU_TRESOR → QUITTANCES_ENREGISTREES → LIQUIDEE (débit)
//            → TRANSMISE_AU_PRESIDENT (correction éventuelle des montants) → CERTIFICAT_EMIS → CLOTUREE.
//   TVA    : DEMANDEE → VALIDEE → QUITTANCE_DGI_ENREGISTREE → APUREE (débit)
//            → TRANSMISE_AU_PRESIDENT → CERTIFICAT_EMIS → CLOTUREE.
// Dossiers déjà engagés dans l'ancien ordre (certificat avant débit) : `creditDebite` faux à
// TRANSMISE_AU_PRESIDENT / CERTIFICAT_EMIS — ils terminent émission → Trésor/DGI → débit.
// Circuit « Trésor » (dossiers déposés depuis décembre 2026, `circuitTresor`), note de service du
// 23/12/2026. Douane : DEMANDEE → validation du bulletin par la DGD (48 h, sinon automatique)
// → EN_VERIFICATION (DGTCP) ⇄ EN_CORRECTION_DGD (sur demande) → VISE (liquidation validée)
// → [CHEQUE_SAISI si part à payer] → QUITTANCES_ENREGISTREES → LIQUIDEE → TRANSMISE_AU_PRESIDENT
// (certificat généré par la DGTCP) → CERTIFICAT_EMIS. Un rejet temporaire résolu ramène le dossier
// devant la Douane (A_RECONTROLER, nouveau délai). TVA : DEMANDEE → EN_VERIFICATION → VALIDEE
// (DGTCP) → visa de la DGI → VISE → quittance DGI saisie par la DGTCP → APUREE. DGB notifiée.
// Règles d'écran seulement : le serveur reste l'autorité (403 / 400 / 409).
import type { UtilisationCreditDto } from "@/lib/api";

export type CircuitUtilisation = Pick<
  UtilisationCreditDto,
  "type" | "statut" | "creditDebite" | "numeroCertificatUtilisation" | "dateCertificatUtilisation"
> & Partial<Pick<UtilisationCreditDto, "circuitTresor" | "totalAPayer">>;

type Role = string | null | undefined;
type HasPermission = (permission: string) => boolean;

const isDouane = (u: CircuitUtilisation) => u.type === "DOUANIER";
const isTVA = (u: CircuitUtilisation) => u.type === "TVA_INTERIEURE";

/** Le crédit a été débité (liquidation douane ou apurement TVA). */
export const isCreditDebite = (u: Pick<UtilisationCreditDto, "creditDebite">) => u.creditDebite === true;

/** Certificat déjà émis (dossier de l'ancien ordre arrivé au débit après l'émission). */
const certificatDejaEmis = (u: CircuitUtilisation) => !!(u.numeroCertificatUtilisation || u.dateCertificatUtilisation);

/** Dossier de l'ancien ordre : certificat émis (ou en cours d'émission) avant le débit. */
export const isAncienOrdre = (u: CircuitUtilisation) =>
  !isCreditDebite(u) &&
  ((isDouane(u) && (u.statut === "TRANSMISE_AU_PRESIDENT" || u.statut === "CERTIFICAT_EMIS")) ||
    (isTVA(u) && u.statut === "CERTIFICAT_EMIS"));

/** Dossier du circuit « Trésor » : Douane (bulletin) ou DGI (visa TVA), puis la DGTCP instruit ; la DGB est notifiée. */
export const estCircuitTresor = (u: Pick<UtilisationCreditDto, "circuitTresor">) => u.circuitTresor === true;

/** Une part du bulletin reste à payer par l'entreprise (chèque certifié). */
const partAPayer = (u: CircuitUtilisation) => Number(u.totalAPayer ?? 0) > 0;

/**
 * Circuit « Trésor », douane : le bulletin attend la validation de la DGD (dépôt, ou retour après
 * un rejet temporaire résolu). Aucune action de la DGTCP à ce stade (409 serveur).
 */
export const attenteValidationDgd = (u: CircuitUtilisation) =>
  estCircuitTresor(u) && isDouane(u) && (u.statut === "DEMANDEE" || u.statut === "A_RECONTROLER");

/** Circuit « Trésor », TVA : la liquidation validée par la DGTCP attend le visa de la DGI. */
export const attenteVisaDgi = (u: CircuitUtilisation) =>
  estCircuitTresor(u) && isTVA(u) && u.statut === "VALIDEE";

/** Qui pose l'étape : la direction elle-même, ou l'administrateur qui la supplée (motif obligatoire). */
export type ActeurEtape = "direction" | "admin";

const acteurEtape = (role: Role, hasPermission: HasPermission, direction: string, permission: string): ActeurEtape | null => {
  if (role === direction && hasPermission(permission)) return "direction";
  if (role === "ADMIN_SI" && hasPermission("utilisation.admin_override")) return "admin";
  return null;
};

/** « Valider le bulletin » (POST /validation-dgd) : DGD, ou ADMIN_SI avec motif. */
export const acteurValidationDgd = (role: Role, hasPermission: HasPermission, u: CircuitUtilisation): ActeurEtape | null =>
  attenteValidationDgd(u) ? acteurEtape(role, hasPermission, "DGD", "utilisation.douane.dgd.quittance.visa") : null;

/** « Viser la liquidation » (POST /visa-dgi) : DGI, ou ADMIN_SI avec motif. */
export const acteurVisaDgi = (role: Role, hasPermission: HasPermission, u: CircuitUtilisation): ActeurEtape | null =>
  attenteVisaDgi(u) ? acteurEtape(role, hasPermission, "DGI", "utilisation.interieur.dgi.decision") : null;

/** Motif de l'étape : facultatif pour la direction, obligatoire quand l'administrateur la supplée. */
export const motifEtapeValide = (acteur: ActeurEtape, motif: string) => acteur === "direction" || motif.trim().length > 0;

/** Corps de POST /validation-dgd et /visa-dgi : `{motif}` seulement s'il est saisi. */
export const corpsEtapeDirection = (motif: string): { motif?: string } => {
  const m = motif.trim();
  return m ? { motif: m } : {};
};

const STATUTS_REJET_TEMP: readonly string[] = ["DEMANDEE", "EN_VERIFICATION", "EN_CONTROLE_DGD", "VISE", "VALIDEE", "A_RECONTROLER"];

/**
 * Direction pouvant poser un rejet temporaire (hors dossier débité et visa déjà posé, vérifiés par l'écran).
 * Ancien circuit : DGTCP et DGD. Circuit « Trésor » : la DGD seule pendant l'attente de sa validation,
 * la DGI (avec la DGTCP) pendant l'attente de son visa, la DGTCP ensuite.
 */
export function rejetTempAutorise(role: Role, u: CircuitUtilisation): boolean {
  if (!STATUTS_REJET_TEMP.includes(u.statut)) return false;
  if (!estCircuitTresor(u)) return role === "DGTCP" || role === "DGD";
  if (attenteValidationDgd(u)) return role === "DGD";
  if (attenteVisaDgi(u)) return role === "DGI" || role === "DGTCP";
  return role === "DGTCP";
}

/** Circuit « Trésor », DGTCP : demander une correction à la Douane, pendant l'instruction. */
export const peutDemanderCorrectionDgd = (u: CircuitUtilisation) =>
  estCircuitTresor(u) && isDouane(u) && u.statut === "EN_VERIFICATION";

/** Circuit « Trésor », DGTCP : valider la liquidation du bulletin. */
export const peutValiderLiquidationTresor = peutDemanderCorrectionDgd;

/** Circuit « Trésor », DGD : corriger le bulletin à la demande du Trésor. */
export const peutCorrigerDgd = (u: CircuitUtilisation) =>
  estCircuitTresor(u) && isDouane(u) && u.statut === "EN_CORRECTION_DGD";

/** Chèque attendu de l'entreprise : bulletin visé, et dans le circuit « Trésor » seulement s'il reste une part à payer. */
export const chequeAttendu = (u: CircuitUtilisation) =>
  isDouane(u) && (u.statut === "EN_CONTROLE_DGD" || u.statut === "VISE") && (!estCircuitTresor(u) || partAPayer(u));

/** Circuit « Trésor », DGTCP : quittances après le chèque, ou dès la validation s'il ne reste rien à payer. */
export const peutSaisirQuittancesTresor = (u: CircuitUtilisation) =>
  estCircuitTresor(u) && isDouane(u) && (u.statut === "CHEQUE_SAISI" || (u.statut === "VISE" && !partAPayer(u)));

/** DGTCP « Envoyer au Trésor » (ancien circuit) : après le chèque, ou certificat émis de l'ancien ordre. */
export const peutEnvoyerTresor = (u: CircuitUtilisation) =>
  !estCircuitTresor(u) &&
  isDouane(u) && (u.statut === "CHEQUE_SAISI" || (u.statut === "CERTIFICAT_EMIS" && !isCreditDebite(u)));

/**
 * Quittance DGI : après validation (ou modification avant l'apurement), ou certificat émis de l'ancien ordre.
 * Circuit « Trésor » : saisie par la DGTCP une fois la liquidation visée par la DGI (VISE ; 409 à VALIDEE).
 */
export const peutDeposerQuittanceDgi = (u: CircuitUtilisation) => {
  if (!isTVA(u)) return false;
  if (estCircuitTresor(u)) return u.statut === "VISE" || u.statut === "QUITTANCE_DGI_ENREGISTREE";
  return u.statut === "VALIDEE" || u.statut === "QUITTANCE_DGI_ENREGISTREE" || (u.statut === "CERTIFICAT_EMIS" && !isCreditDebite(u));
};

/**
 * DGTCP « Transmettre au Président » : une fois le crédit débité, si le certificat n'est pas déjà émis.
 * Circuit « Trésor » : le numéro est réservé par la DGTCP juste avant la transmission ; il ne
 * signale donc pas un certificat émis (une transmission interrompue doit pouvoir être reprise).
 */
export const peutTransmettrePresident = (u: CircuitUtilisation) =>
  ((isDouane(u) && u.statut === "LIQUIDEE") || (isTVA(u) && u.statut === "APUREE")) &&
  (estCircuitTresor(u) || !certificatDejaEmis(u));

/** Président (ou ADMIN_SI) : correction des montants avant l'émission, dossier débité seulement. */
export const peutModifierMontantsPresident = (u: CircuitUtilisation) =>
  u.statut === "TRANSMISE_AU_PRESIDENT" && isCreditDebite(u);

/** Clôture : certificat émis sur un dossier débité, ou ancien ordre arrivé au débit après l'émission. */
export const isUtilisationCloturable = (u: CircuitUtilisation) =>
  (u.statut === "CERTIFICAT_EMIS" && isCreditDebite(u)) ||
  (!estCircuitTresor(u) &&
    ((isDouane(u) && u.statut === "LIQUIDEE") || (isTVA(u) && u.statut === "APUREE")) && certificatDejaEmis(u));

/** Un dossier débité ne reçoit plus de rejet temporaire ni définitif (409 serveur). */
export const peutEtreRejete = (u: Pick<UtilisationCreditDto, "creditDebite">) => !isCreditDebite(u);

/** File « Certificats à émettre » du Président : TRANSMISE_AU_PRESIDENT, pour les deux types. */
export const isAEmettre = (u: Pick<UtilisationCreditDto, "statut">) => u.statut === "TRANSMISE_AU_PRESIDENT";

/** Résultat du débit (liquidation / apurement) affichable dès LIQUIDEE / APUREE. */
export const resultatDebitVisible = (u: CircuitUtilisation) =>
  isCreditDebite(u) || ["LIQUIDEE", "APUREE", "CLOTUREE"].includes(u.statut);

/** Statuts où la carte du certificat d'utilisation s'affiche (ou un numéro déjà émis). */
export const CU_CARD_STATUTS: readonly string[] = ["TRANSMISE_AU_PRESIDENT", "CERTIFICAT_EMIS", "CLOTUREE"];
export const carteCertificatVisible = (u: CircuitUtilisation) =>
  CU_CARD_STATUTS.includes(u.statut) || (!estCircuitTresor(u) && !!u.numeroCertificatUtilisation);

/** Clé du message « Prochaine étape » (`utilisations:next_step.*`), ou `null`. */
export function etapeSuivante(u: CircuitUtilisation): string | null {
  const s = u.statut;
  if (estCircuitTresor(u)) {
    const cle = etapeSuivanteCircuitTresor(u);
    if (cle) return cle;
  }
  if (s === "TRANSMISE_AU_PRESIDENT") return isCreditDebite(u) ? "attente_certificat_president_debite" : "attente_certificat_president";
  if (s === "CERTIFICAT_EMIS") {
    if (isCreditDebite(u)) return "attente_cloture";
    return isDouane(u) ? "attente_envoi_tresor" : "attente_quittance_dgi";
  }
  if ((isDouane(u) && s === "LIQUIDEE") || (isTVA(u) && s === "APUREE")) {
    return certificatDejaEmis(u) ? "attente_reception" : "attente_transmission_president";
  }
  if (isTVA(u)) {
    if (s === "VALIDEE") return "attente_quittance_dgi_validee";
    if (s === "QUITTANCE_DGI_ENREGISTREE") return "attente_apurement";
    return null;
  }
  if (s === "EN_CONTROLE_DGD" || s === "VISE") return "attente_cheque";
  if (s === "CHEQUE_SAISI") return "attente_envoi_tresor_cheque";
  if (s === "ENVOYEE_AU_TRESOR") return "attente_quittances";
  if (s === "QUITTANCES_ENREGISTREES") return "attente_liquidation";
  return null;
}

function etapeSuivanteCircuitTresor(u: CircuitUtilisation): string | null {
  const s = u.statut;
  if (attenteValidationDgd(u)) return "tresor_attente_validation_dgd";
  if (s === "DEMANDEE" || s === "A_RECONTROLER") return "tresor_attente_prise_en_charge";
  if (s === "EN_CORRECTION_DGD") return "tresor_attente_correction_dgd";
  if (s === "EN_VERIFICATION") return isDouane(u) ? "tresor_attente_validation_liquidation" : "tresor_attente_validation_tva";
  if (isDouane(u) && s === "VISE") return partAPayer(u) ? "tresor_attente_cheque" : "tresor_attente_quittances";
  if (isDouane(u) && s === "CHEQUE_SAISI") return "tresor_attente_quittances";
  if (attenteVisaDgi(u)) return "tresor_attente_visa_dgi";
  if (isTVA(u) && s === "VISE") return "tresor_attente_quittance_dgi";
  if ((isDouane(u) && s === "LIQUIDEE") || (isTVA(u) && s === "APUREE")) return "tresor_attente_generation_certificat";
  if (s === "TRANSMISE_AU_PRESIDENT") return "tresor_attente_signature";
  return null;
}

export type EtapesDirectionsSource = CircuitUtilisation & Partial<Pick<UtilisationCreditDto,
  "dateLimiteValidationDgd" | "dateValidationDgd" | "validationDgdPar" | "validationDgdAutomatique" | "dateVisaDgi" | "visaDgiPar">>;

/** Mention d'une étape de direction (`utilisations:etapes_directions.<cle>`), dates brutes à formater par l'écran. */
export interface MentionEtapeDirection {
  cle: "echeance_dgd" | "validee_dgd" | "validee_dgd_sans_auteur" | "validee_dgd_auto" | "visee_dgi" | "visee_dgi_sans_auteur";
  date: string;
  par?: string;
}

/**
 * Circuit « Trésor » : échéance de la Douane pendant l'attente, puis validation du bulletin
 * (par la Douane ou automatique après 48 h) et visa de la DGI. Lu tel que le serveur l'envoie.
 */
export function mentionsEtapesDirections(u: EtapesDirectionsSource): MentionEtapeDirection[] {
  if (!estCircuitTresor(u)) return [];
  const out: MentionEtapeDirection[] = [];
  if (attenteValidationDgd(u)) {
    if (u.dateLimiteValidationDgd) out.push({ cle: "echeance_dgd", date: u.dateLimiteValidationDgd });
  } else if (isDouane(u) && u.dateValidationDgd) {
    if (u.validationDgdAutomatique === true) out.push({ cle: "validee_dgd_auto", date: u.dateValidationDgd });
    else if (u.validationDgdPar) out.push({ cle: "validee_dgd", date: u.dateValidationDgd, par: u.validationDgdPar });
    else out.push({ cle: "validee_dgd_sans_auteur", date: u.dateValidationDgd });
  }
  if (isTVA(u) && u.dateVisaDgi) {
    out.push(u.visaDgiPar
      ? { cle: "visee_dgi", date: u.dateVisaDgi, par: u.visaDgiPar }
      : { cle: "visee_dgi_sans_auteur", date: u.dateVisaDgi });
  }
  return out;
}

// ---- Correction des montants par le Président (PATCH /montants-president) ----

export interface MontantsPresidentForm {
  /** Douane : droits imputés, à la baisse seulement. TVA : montant de TVA. `null` = champ vidé (valeur gardée). */
  a: number | null;
  /** Douane : TVA imputée, à la baisse seulement. TVA intérieure : sans objet (aucune TVA déductible n'est soustraite). */
  b: number | null;
  motif: string;
}

/** Valeurs actuelles préremplies : douane = (totalPrisEnCharge − montantTVADouane, montantTVADouane). */
export function montantsPresidentActuels(
  u: Pick<UtilisationCreditDto, "type" | "totalPrisEnCharge" | "montantTVADouane" | "montantTVAInterieure">,
): { a: number | null; b: number | null } {
  if (u.type === "DOUANIER") {
    const tva = u.montantTVADouane ?? null;
    const total = u.totalPrisEnCharge ?? null;
    return { a: total != null ? Number(total) - Number(tva ?? 0) : null, b: tva != null ? Number(tva) : null };
  }
  // TVA intérieure : seul le montant de TVA se corrige.
  return { a: u.montantTVAInterieure != null ? Number(u.montantTVAInterieure) : null, b: null };
}

export type MontantsPresidentErreur = "motif" | "inchange" | "invalide" | "hausse_douane";

/**
 * Corps du PATCH : seuls les champs modifiés sont envoyés (un champ absent garde sa valeur).
 * En douane, les deux montants ne peuvent que baisser (le serveur refuse aussi en 400).
 */
export function buildMontantsPresidentBody(
  type: string | null | undefined,
  actuels: { a: number | null; b: number | null },
  f: MontantsPresidentForm,
): { body: Record<string, number | string> | null; erreur: MontantsPresidentErreur | null } {
  const douane = type === "DOUANIER";
  const a = f.a;
  // TVA intérieure : le second montant n'existe plus (400 serveur s'il est envoyé).
  const b = douane ? f.b : null;
  if ((a != null && (!Number.isFinite(a) || a < 0)) || (b != null && (!Number.isFinite(b) || b < 0))) {
    return { body: null, erreur: "invalide" };
  }
  const changeA = a != null && a !== actuels.a;
  const changeB = b != null && b !== actuels.b;
  if (!changeA && !changeB) return { body: null, erreur: "inchange" };
  if (douane && ((changeA && actuels.a != null && a! > actuels.a) || (changeB && actuels.b != null && b! > actuels.b))) {
    return { body: null, erreur: "hausse_douane" };
  }
  if (!f.motif.trim()) return { body: null, erreur: "motif" };
  const body: Record<string, number | string> = { motif: f.motif.trim() };
  if (douane) {
    if (changeA) body.droitsImputes = a!;
    if (changeB) body.tvaImputee = b!;
  } else if (changeA) {
    body.montantTVA = a!;
  }
  return { body, erreur: null };
}

/** Mention des PDF quand le Président a corrigé le montant imputé (`montantImputeAvantModification`). */
export function mentionModificationPresident(
  u: Pick<UtilisationCreditDto, "montantImputeAvantModification" | "motifModificationPresident">,
  montantApres: number,
  fmt: (n: number) => string,
): string | null {
  if (u.montantImputeAvantModification == null) return null;
  const avant = Number(u.montantImputeAvantModification);
  const verbe = montantApres > avant ? "porté" : "ramené";
  const base = `Montant ${verbe} par le Président de ${fmt(avant)} à ${fmt(montantApres)} MRU`;
  return u.motifModificationPresident?.trim() ? `${base} — motif : ${u.motifModificationPresident.trim()}` : base;
}

// ---- Apurement de la TVA intérieure (règle de la Commission fiscale) ----

/**
 * Aperçu indicatif de l'apurement : la TVA est retirée telle quelle du crédit intérieur ;
 * le crédit couvre au plus son solde, l'entreprise paie le reste. Le serveur recalcule et décide.
 */
export function apercuApurementTva(montantTva: number | null | undefined, soldeTva: number | null | undefined) {
  const tva = Math.max(0, Number(montantTva ?? 0));
  const solde = Math.max(0, Number(soldeTva ?? 0));
  const creditUtilise = Math.min(tva, solde);
  return {
    tva,
    creditUtilise,
    paiementEntreprise: Math.round((tva - creditUtilise) * 100) / 100,
    soldeApres: Math.round((solde - creditUtilise) * 100) / 100,
  };
}

/** Quittance DGI : montant proposé à la première saisie = TVA de la demande (modifiable) ; sinon la quittance existante. */
export function montantQuittanceDgiInitial(
  u: Pick<UtilisationCreditDto, "montantTVAInterieure" | "montant"> & { quittanceDgi?: { montant?: number | null } | null },
): string {
  if (u.quittanceDgi?.montant != null) return String(u.quittanceDgi.montant);
  const tva = u.montantTVAInterieure ?? u.montant;
  return tva != null ? String(tva) : "";
}

/**
 * Annexe du certificat d'utilisation (douane) après correction du Président : les lignes du bulletin
 * restent celles de la DGD ; une ligne d'ajustement ramène le total pris en charge au montant corrigé.
 * `null` sans correction ou sans écart.
 */
export function ajustementAnnexePresident(
  u: Pick<UtilisationCreditDto, "montantImputeAvantModification" | "totalPrisEnCharge" | "lignes">,
): { ajustement: number; totalCorrige: number } | null {
  if (u.montantImputeAvantModification == null || u.totalPrisEnCharge == null) return null;
  const auCi = (u.lignes || []).filter((l) => l.affectation === "AU_CI").reduce((s, l) => s + (Number(l.valeur) || 0), 0);
  const totalCorrige = Number(u.totalPrisEnCharge);
  const ajustement = Math.round((totalCorrige - auCi) * 100) / 100;
  return Math.abs(ajustement) < 0.005 ? null : { ajustement, totalCorrige };
}
