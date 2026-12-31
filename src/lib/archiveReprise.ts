// Reprise 2026 de l'ancienne application et rattachement des entités manquantes.
// Tous les crédits du fichier entrent, même sans entreprise, autorité, convention ni marché ; on
// rattache ensuite. Seule l'entreprise est exigée, et seulement avant une nouvelle utilisation.
// Règles d'écran seulement : le serveur décide (400 / 409 affichés tels quels).
import {
  ARCHIVE_ENTITES,
  getApiErrorBusinessCode,
  type ArchiveEntite,
  type CompletionRattachementRequest,
  type CreditARattacherDto,
  type LigneRepriseDto,
  type RepriseResultatDto,
} from "./api";

export const ARCHIVE_RATTACHER_PERMISSION = "archive.rattacher";
export const RATTACHEMENTS_HREF = "/dashboard/archive/rattachements";

/** Résultats qui demandent une action de l'opérateur. */
const RESULTATS_A_TRAITER = new Set(["ERREUR", "A_VERIFIER", "IGNORE"]);

/** Ligne du bilan qui demande une action : erreur, à vérifier, laissée de côté, écart de solde ou entité à rattacher. */
export const demandeAction = (l: Pick<LigneRepriseDto, "resultat" | "soldesConformes" | "entitesManquantes">) =>
  RESULTATS_A_TRAITER.has(l.resultat) || l.soldesConformes === false || (l.entitesManquantes?.length ?? 0) > 0;

/** Lignes affichées : toutes, ou seulement celles qui demandent une action. */
export const lignesBilan = (r: Pick<RepriseResultatDto, "credits">, aTraiterSeulement: boolean) =>
  (r.credits ?? []).filter((l) => !aTraiterSeulement || demandeAction(l));

/** Entités manquantes du bilan, dans l'ordre fixe, sans les zéros. */
export const entitesManquantesBilan = (r: Pick<RepriseResultatDto, "entitesManquantes">) =>
  ARCHIVE_ENTITES
    .map((entite) => ({ entite, nombre: r.entitesManquantes?.[entite] ?? 0 }))
    .filter((e) => e.nombre > 0);

/** Des crédits restent à rattacher : le bilan propose la liste des crédits à rattacher. */
export const resteARattacher = (r: Pick<RepriseResultatDto, "entitesManquantes">) => entitesManquantesBilan(r).length > 0;

/** Des crédits ont été laissés de côté pour des montants à confirmer : on peut relancer en confirmant. */
export const relanceAvecConfirmationPossible = (r: Pick<RepriseResultatDto, "credits">) =>
  (r.credits ?? []).some((l) => l.resultat === "A_VERIFIER");

// ---- Liste « Crédits à rattacher » ----

export type FiltreEntite = ArchiveEntite | "TOUTES";

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, "");

/** Recherche par numéro (référence), NIF ou marché ; filtre sur une entité manquante ; sans entreprise en tête. */
export function filtrerARattacher(rows: CreditARattacherDto[], recherche: string, filtre: FiltreEntite): CreditARattacherDto[] {
  const q = norm(recherche);
  return rows
    .filter((r) => filtre === "TOUTES" || (r.manquants ?? []).includes(filtre))
    .filter((r) => !q || [r.reference, r.nif, r.referenceMarche, r.marcheNumero].some((v) => norm(v).includes(q)))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => Number(sansEntreprise(b.r)) - Number(sansEntreprise(a.r)) || a.i - b.i)
    .map(({ r }) => r);
}

export const sansEntreprise = (r: Pick<CreditARattacherDto, "manquants" | "entrepriseId">) =>
  r.entrepriseId == null || (r.manquants ?? []).includes("ENTREPRISE");

// ---- Dialogue « Rattacher » ----

/** Ce que le dialogue rattache : un crédit repris et ses entités manquantes. */
export interface CibleRattachement {
  certificatId: number;
  reference: string | null | undefined;
  nif: string | null | undefined;
  manquants: ArchiveEntite[];
}

export interface CompletionForm {
  entrepriseId: string;
  autoriteContractanteId: string;
  conventionId: string;
  marcheId: string;
}

export const COMPLETION_VIDE: CompletionForm = { entrepriseId: "", autoriteContractanteId: "", conventionId: "", marcheId: "" };

/**
 * Le marché choisi apporte son autorité et sa convention (le serveur les reprend) : leurs champs se
 * taisent alors, sauf si l'opérateur les a déjà remplis.
 */
export const reprisParMarche = (f: CompletionForm, champ: "autoriteContractanteId" | "conventionId") =>
  !!f.marcheId && !f[champ];

/** Corps du PATCH : seulement les entités manquantes effectivement choisies. */
export function buildCompletionBody(
  f: CompletionForm,
  manquants: readonly ArchiveEntite[],
  confirmerNifDifferent = false,
): CompletionRattachementRequest {
  const body: CompletionRattachementRequest = {};
  const pris = (entite: ArchiveEntite, v: string) => manquants.includes(entite) && !!v;
  if (pris("ENTREPRISE", f.entrepriseId)) body.entrepriseId = Number(f.entrepriseId);
  if (pris("AUTORITE", f.autoriteContractanteId)) body.autoriteContractanteId = Number(f.autoriteContractanteId);
  if (pris("CONVENTION", f.conventionId)) body.conventionId = Number(f.conventionId);
  if (pris("MARCHE", f.marcheId)) body.marcheId = Number(f.marcheId);
  if (confirmerNifDifferent) body.confirmerNifDifferent = true;
  return body;
}

/** Au moins une entité choisie. */
export const completionVide = (f: CompletionForm, manquants: readonly ArchiveEntite[]) =>
  Object.keys(buildCompletionBody(f, manquants)).length === 0;

/** 409 « l'entreprise choisie n'a pas le NIF du crédit » : proposer « Rattacher quand même ». */
export const estNifDifferent = (e: unknown) => getApiErrorBusinessCode(e) === "NIF_DIFFERENT";

// ---- Crédit sans entreprise (listes, fiche, nouvelle utilisation) ----

type CreditEntites = {
  entrepriseId?: number | null;
  entrepriseRaisonSociale?: string | null;
  entrepriseNom?: string | null;
  nifArchive?: string | null;
  entitesManquantes?: readonly ArchiveEntite[] | null;
};

/**
 * Titulaire pas encore rattaché (crédit repris de l'ancienne application) : le serveur le signale
 * dans `entitesManquantes`, ou le crédit n'a qu'un NIF d'archive. Un crédit ordinaire dont une liste
 * n'envoie pas l'entreprise n'est pas concerné.
 */
export const entrepriseARattacher = (c: CreditEntites) =>
  (c.entitesManquantes ?? []).includes("ENTREPRISE") ||
  (c.entrepriseId == null && !c.entrepriseRaisonSociale && !c.entrepriseNom && !!c.nifArchive);

/** Entités encore à rattacher (badge « À rattacher »). */
export const entitesARattacher = (c: CreditEntites): ArchiveEntite[] => {
  const liste = [...(c.entitesManquantes ?? [])];
  if (entrepriseARattacher(c) && !liste.includes("ENTREPRISE")) liste.unshift("ENTREPRISE");
  return liste;
};

/** Une nouvelle utilisation exige l'entreprise titulaire (le serveur refuse sinon). */
export const creditUtilisable = (c: CreditEntites) => !entrepriseARattacher(c);

/** Cible du dialogue « Rattacher » depuis la fiche d'un crédit. */
export const cibleDepuisCredit = (c: CreditEntites & { id: number; reference?: string | null }): CibleRattachement => ({
  certificatId: c.id,
  reference: c.reference,
  nif: c.nifArchive,
  manquants: entitesARattacher(c),
});
