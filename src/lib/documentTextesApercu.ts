import type {
  AutoriteContractanteDto, CertificatCreditDto, ConventionDto, DemandeCorrectionDto, EntrepriseDto, MarcheDto,
  UtilisationCreditDto,
} from "@/lib/api";
import type { DocumentTextes, TextesDocuments } from "@/lib/documentTextes";

/**
 * Aperçu des documents de sortie sur un dossier fictif, pour l'écran d'édition des textes.
 *
 * Aucune donnée réelle : une entreprise, un marché et des montants inventés, sans signature, sans
 * cachet ni QR, et un filigrane « APERÇU — SANS VALEUR » sur chaque page.
 */

const aujourdHui = () => new Date().toISOString();
const ilYA = (jours: number) => new Date(Date.now() - jours * 86_400_000).toISOString();
const dans = (jours: number) => new Date(Date.now() + jours * 86_400_000).toISOString();

const ENTREPRISE = {
  id: 0,
  raisonSociale: "ENTREPRISE EXEMPLE SARL",
  nif: "0000000000",
  adresse: "Avenue de l'Exemple, Nouakchott",
  telephone: "00 00 00 00",
  email: "contact@exemple.test",
} as unknown as EntrepriseDto;

const MARCHE = {
  id: 0,
  numeroMarche: "M-000/2026",
  intitule: "Travaux d'exemple",
  montantContratHt: 100_000_000,
  dateSignature: ilYA(200),
  dureeExecution: "12 mois",
} as unknown as MarcheDto;

const CONVENTION = {
  id: 0,
  reference: "CONV-EXEMPLE",
  intitule: "Convention de financement d'exemple",
  bailleurNom: "Bailleur d'exemple",
  autoriteContractanteNom: "Autorité contractante d'exemple",
} as unknown as ConventionDto;

const AUTORITE = {
  id: 0,
  nom: "Autorité contractante d'exemple",
  ministereTutelleNom: "Ministère d'exemple",
} as unknown as AutoriteContractanteDto;

const CERTIFICAT = {
  id: 0,
  numero: "CI-0000-2026",
  reference: "CI-0000/2026",
  dateEmission: ilYA(120),
  dateMiseEnPlace: ilYA(120),
  dateValidite: dans(245),
  creditExterieurRecap: 12_500_000,
  droitsEtTaxesDouaneHorsTva: 7_000_000,
  tvaImportationDouaneAccordee: 4_500_000,
  taxesConsommation: 1_000_000,
  montantInterieur: 7_500_000,
  montantTotal: 20_000_000,
  entrepriseRaisonSociale: ENTREPRISE.raisonSociale,
  marcheIntitule: MARCHE.intitule,
  marcheNumero: MARCHE.numeroMarche,
  autoriteContractanteNom: AUTORITE.nom,
  autoriteContractanteMinistereTutelleNom: AUTORITE.ministereTutelleNom,
  soldeCordon: 9_500_000,
  soldeTVA: 6_250_000,
} as unknown as CertificatCreditDto;

const DEMANDE = {
  id: 0,
  reference: "DC-0000-01-2026",
  dateDepot: ilYA(150),
  entrepriseRaisonSociale: ENTREPRISE.raisonSociale,
  entrepriseNif: ENTREPRISE.nif,
  marcheNumero: MARCHE.numeroMarche,
  marcheIntitule: MARCHE.intitule,
  conventionReference: CONVENTION.reference,
  conventionIntitule: CONVENTION.intitule,
  autoriteContractanteNom: AUTORITE.nom,
  creditExterieur: 12_500_000,
  creditInterieur: 7_500_000,
} as unknown as DemandeCorrectionDto;

const UTILISATION_DOUANE = {
  id: 0,
  type: "DOUANIER",
  reference: "DU-0000-01-2026",
  certificatReference: CERTIFICAT.reference,
  entrepriseNom: ENTREPRISE.raisonSociale,
  numeroBulletin: "B-0000",
  dateLiquidation: ilYA(3),
  numeroDeclaration: "D-0000",
  dateDeclaration: ilYA(5),
  lignes: [
    { code: "DD", libelle: "Droit de douane", type: "DROIT", valeur: 2_000_000, affectation: "AU_CI" },
    { code: "TVA", libelle: "TVA à l'importation", type: "TVA", valeur: 1_000_000, affectation: "AU_CI" },
  ],
  montant: 3_000_000,
  totalPrisEnCharge: 3_000_000,
  totalAPayer: 0,
  soldeCordonApres: 9_500_000,
  soldeTVAApres: 6_250_000,
  dateDemande: ilYA(5),
} as unknown as UtilisationCreditDto;

const UTILISATION_TVA = {
  id: 0,
  type: "TVA_INTERIEURE",
  reference: "DU-0001-01-2026",
  certificatReference: CERTIFICAT.reference,
  entrepriseNom: ENTREPRISE.raisonSociale,
  numeroFacture: "F-0000",
  dateFacture: ilYA(10),
  montantTVAInterieure: 1_250_000,
  creditInterieurUtilise: 1_250_000,
  paiementEntreprise: 0,
  soldeTVAApres: 6_250_000,
  dateDemande: ilYA(8),
  dateCertificatUtilisation: aujourdHui(),
} as unknown as UtilisationCreditDto;

/** Produit l'aperçu d'un document avec les textes donnés (enregistrés ou en cours de saisie). */
export async function genererApercu(document: Exclude<DocumentTextes, "entete">, textes: TextesDocuments): Promise<Blob> {
  const opts = { textes, apercu: true, save: false } as const;
  switch (document) {
    case "adoption": {
      const { generateAdoptionLetterPdf } = await import("@/lib/adoptionLetterPdf");
      return generateAdoptionLetterPdf(DEMANDE, { entreprise: ENTREPRISE, marche: MARCHE, convention: CONVENTION, autorite: AUTORITE }, undefined, opts);
    }
    case "certificat": {
      const { generateCertificatToSignPdf } = await import("@/lib/certificatSignaturePdf");
      return generateCertificatToSignPdf(CERTIFICAT, { entreprise: ENTREPRISE, marche: MARCHE, convention: CONVENTION, autorite: AUTORITE }, opts);
    }
    case "utilisation_douane": {
      const { generateLiquidationPdf } = await import("@/lib/liquidationPdf");
      return generateLiquidationPdf(UTILISATION_DOUANE, CERTIFICAT, { ...opts, contexte: { ent: ENTREPRISE, marche: MARCHE } });
    }
    case "utilisation_tva": {
      const { generateUtilisationTvaPdf } = await import("@/lib/utilisationTvaPdf");
      return generateUtilisationTvaPdf(UTILISATION_TVA, CERTIFICAT, { ...opts, contexte: { ent: ENTREPRISE, marche: MARCHE } });
    }
  }
}
