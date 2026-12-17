import type jsPDF from "jspdf";
import { PDF_FONT } from "@/lib/pdfFonts";
import { texteDocumentApi } from "@/lib/api";

/**
 * Textes des documents de sortie que la Commission peut réécrire (titres, phrases, mentions,
 * signataires). Les libellés des champs et la mise en page restent dans chaque générateur.
 *
 * Le texte d'origine vit ici ; le serveur ne garde que les textes réécrits. Une clé ajoutée ici
 * doit l'être aussi dans `TexteDocumentService.CLES` (serveur), sinon son enregistrement est refusé.
 *
 * Dans un texte, `{nom}` est remplacé par la valeur du dossier (référence, entreprise, montant…).
 * Une ligne vide sépare deux paragraphes.
 */

export type DocumentTextes = "entete" | "adoption" | "certificat" | "utilisation_douane" | "utilisation_tva";

export const DOCUMENTS_TEXTES: DocumentTextes[] = ["adoption", "certificat", "utilisation_douane", "utilisation_tva", "entete"];

export interface DefinitionTexte {
  cle: string;
  document: DocumentTextes;
  defaut: string;
  /** Variables que le document sait remplir à cet emplacement. */
  variables?: string[];
  /** Zone de saisie sur plusieurs lignes ; les retours à la ligne sont repris dans le PDF. */
  multiligne?: boolean;
}

const MARCHES_ACCENTUE = "MARCHÉS PUBLICS À FINANCEMENT EXTÉRIEUR";
const MARCHES_FORMULAIRE = "MARCHES PUBLICS A FINANCEMENT EXTERIEUR";

export const DEFINITIONS_TEXTES: DefinitionTexte[] = [
  // ── En-tête commun ──
  { cle: "entete.republique", document: "entete", defaut: "République Islamique de Mauritanie" },
  { cle: "entete.devise", document: "entete", defaut: "Honneur — Fraternité — Justice" },
  { cle: "entete.ministere", document: "entete", defaut: "MINISTÈRE DES FINANCES" },
  { cle: "entete.commission", document: "entete", defaut: "Commission Fiscale auprès du Ministre des Finances" },

  // ── Lettre d'adoption ──
  { cle: "adoption.surtitre", document: "adoption", defaut: MARCHES_ACCENTUE },
  { cle: "adoption.titre", document: "adoption", defaut: "LETTRE D'ADOPTION" },
  {
    cle: "adoption.decision",
    document: "adoption",
    multiligne: true,
    variables: ["reference", "date_depot", "entreprise", "marche", "convention", "autorite", "nature_credit",
      "credit_exterieur", "credit_interieur", "montant_total"],
    defaut:
      "La Commission Fiscale, réunie en session, a examiné la demande de correction référencée {reference}, "
      + "déposée par {entreprise} pour le marché « {marche} » relatif à la convention « {convention} ».\n\n"
      + "Après examen des pièces du dossier et des avis des membres concernés, la Commission décide d'ADOPTER "
      + "la présente demande pour un montant total de crédit d'impôt de {montant_total}.\n\n"
      + "La présente lettre d'adoption est établie pour servir et valoir ce que de droit.",
  },
  { cle: "adoption.signataire", document: "adoption", multiligne: true, defaut: "Le Président de la Commission Fiscale" },
  { cle: "adoption.pied_de_page", document: "adoption", defaut: "Commission Fiscale — Ministère des Finances" },

  // ── Certificat de crédit d'impôt ──
  { cle: "certificat.surtitre", document: "certificat", defaut: MARCHES_ACCENTUE },
  { cle: "certificat.titre", document: "certificat", defaut: "CERTIFICAT DE CRÉDIT D'IMPÔTS" },
  {
    cle: "certificat.introduction",
    document: "certificat",
    multiligne: true,
    variables: ["reference", "entreprise", "marche"],
    defaut: "Dans le cadre de l'exonération du présent marché, l'entreprise désignée ci-dessus dispose :",
  },
  { cle: "certificat.credit_douanier", document: "certificat", defaut: "d'un crédit d'impôt douanier de" },
  { cle: "certificat.credit_interieur", document: "certificat", defaut: "d'un crédit d'impôt intérieur de" },
  { cle: "certificat.credit_total", document: "certificat", defaut: "TOTAL du crédit d'impôt" },
  {
    cle: "certificat.disponibilite",
    document: "certificat",
    variables: ["date_disponibilite"],
    defaut: "Ces crédits sont disponibles à compter du {date_disponibilite}",
  },
  { cle: "certificat.validite", document: "certificat", variables: ["date_validite"], defaut: "Date de validité : {date_validite}" },
  { cle: "certificat.lieu_date", document: "certificat", variables: ["date"], defaut: "À Nouakchott, le {date}" },
  { cle: "certificat.signataire", document: "certificat", multiligne: true, defaut: "Le Président de la Commission Fiscale" },
  { cle: "certificat.mention_signature", document: "certificat", defaut: "(Signature et cachet)" },

  // ── Certificat d'utilisation — crédit douanier ──
  { cle: "utilisation_douane.surtitre", document: "utilisation_douane", defaut: MARCHES_FORMULAIRE },
  { cle: "utilisation_douane.titre", document: "utilisation_douane", defaut: "UTILISATION DU CRÉDIT D'IMPOT" },
  { cle: "utilisation_douane.code_formulaire", document: "utilisation_douane", defaut: "EFI2" },
  {
    cle: "utilisation_douane.demande_deduction",
    document: "utilisation_douane",
    multiligne: true,
    variables: ["credit", "date_credit", "marche", "date_marche", "entreprise", "montant"],
    defaut:
      "Veuillez déduire du crédit d'impots N° : {credit} du {date_credit} ouvert à mon profit dans le cadre "
      + "du Marché Public N° : {marche} DU {date_marche} relatif au",
  },
  { cle: "utilisation_douane.mention_signature", document: "utilisation_douane", defaut: "Signature et Cachet de l'Entreprise" },
  {
    cle: "utilisation_douane.validite",
    document: "utilisation_douane",
    multiligne: true,
    variables: ["credit", "date_credit", "entreprise", "montant"],
    defaut:
      "Le président de la Commission Fiscale auprès du Ministre des Finances Certifie que l'entreprise dispose "
      + "du crédit d'impot N° {credit} du {date_credit} dont le solde permet l'imputation du montant sollicité.",
  },
  { cle: "utilisation_douane.visa_tresor", document: "utilisation_douane", defaut: "VISA du trésor public" },
  { cle: "utilisation_douane.signataire", document: "utilisation_douane", multiligne: true, defaut: "Le Président de la Commission\nFiscale" },
  { cle: "utilisation_douane.titre_annexe", document: "utilisation_douane", defaut: "Annexe — Détail du bulletin de liquidation" },

  // ── Certificat d'utilisation — crédit intérieur ──
  { cle: "utilisation_tva.surtitre", document: "utilisation_tva", defaut: MARCHES_FORMULAIRE },
  { cle: "utilisation_tva.titre", document: "utilisation_tva", defaut: "UTILISATION DU CREDIT D'IMPOTS" },
  {
    cle: "utilisation_tva.demande_deduction",
    document: "utilisation_tva",
    multiligne: true,
    variables: ["credit", "marche", "date_marche", "entreprise", "montant"],
    defaut:
      "Veuillez déduire du crédit d'impôts N° {credit} ouvert à mon profit dans le cadre du marché public "
      + "N° {marche} du {date_marche} relatif",
  },
  { cle: "utilisation_tva.mention_signature", document: "utilisation_tva", defaut: "Signature et cachet de l'entreprise" },
  {
    cle: "utilisation_tva.validite",
    document: "utilisation_tva",
    multiligne: true,
    variables: ["credit", "date_credit", "entreprise", "montant"],
    defaut:
      "Le président de Commission fiscale auprès du Ministre des Finances certifie que l'entreprise dispose "
      + "d'un crédit d'impôt N° {credit} du {date_credit} dont le solde permet l'imputation du montant sollicité",
  },
  { cle: "utilisation_tva.lieu_date", document: "utilisation_tva", variables: ["date"], defaut: "A NOUAKCHOTT, LE {date}" },
  {
    cle: "utilisation_tva.signataire",
    document: "utilisation_tva",
    multiligne: true,
    defaut: "Le Président de la Commission Fiscale\nauprès du Ministre des Finances\nNOM et SIGNATURE",
  },
];

const PAR_CLE = new Map(DEFINITIONS_TEXTES.map((d) => [d.cle, d]));

export function definitionTexte(cle: string): DefinitionTexte | undefined {
  return PAR_CLE.get(cle);
}

const VARIABLE = /\{([a-z_]+)\}/g;

/** Variables écrites dans un texte mais que son emplacement ne sait pas remplir. */
export function variablesInconnues(cle: string, valeur: string): string[] {
  const permises = new Set(PAR_CLE.get(cle)?.variables ?? []);
  const inconnues = new Set<string>();
  for (const m of valeur.matchAll(VARIABLE)) if (!permises.has(m[1])) inconnues.add(m[1]);
  return [...inconnues];
}

/** Textes en vigueur : le texte réécrit s'il existe, sinon le texte d'origine. */
export interface TextesDocuments {
  texte(cle: string): string;
  /** Le texte découpé à ses retours à la ligne (signataires sur plusieurs lignes). */
  lignes(cle: string): string[];
}

export function textesDepuis(modifies: Record<string, string> = {}): TextesDocuments {
  const texte = (cle: string) => {
    const v = modifies[cle];
    if (v != null && v.trim() !== "") return v;
    const def = PAR_CLE.get(cle);
    if (!def) throw new Error(`Texte de document inconnu : ${cle}`);
    return def.defaut;
  };
  return {
    texte,
    lignes: (cle) => texte(cle).split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
  };
}

/** Les textes d'origine, sans appel au serveur (tests, valeurs de repli à l'écran). */
export const TEXTES_ORIGINE = textesDepuis();

const DUREE_CACHE_MS = 30_000;
let cache: { at: number; promesse: Promise<Record<string, string>> } | null = null;

/** À appeler après une modification : le prochain document relit les textes. */
export function invaliderTextesDocuments() {
  cache = null;
}

/**
 * Textes en vigueur pour produire un document.
 *
 * Si le serveur ne répond pas, le document n'est pas produit : sortir le texte d'origine alors que
 * la Commission l'a réécrit donnerait un document signé avec une formulation qu'elle a abandonnée.
 */
export async function chargerTextesDocuments(): Promise<TextesDocuments> {
  if (!cache || Date.now() - cache.at > DUREE_CACHE_MS) {
    const promesse = texteDocumentApi.list().then((liste) =>
      Object.fromEntries((Array.isArray(liste) ? liste : []).map((t) => [t.cle, t.valeur])));
    cache = { at: Date.now(), promesse };
    promesse.catch(() => { if (cache?.promesse === promesse) cache = null; });
  }
  try {
    return textesDepuis(await cache.promesse);
  } catch {
    throw new Error("Les textes des documents n'ont pas pu être chargés : le document n'a pas été produit. Réessayez.");
  }
}

// ───────────────────────────── Rendu dans le PDF ─────────────────────────────

const sansEspaceInsecable = (s: string) => s.replace(/[\u00A0\u202F\u2007\u2009]/g, " ");

/**
 * Écrit un texte sur une ligne, centré ou aligné, en réduisant la police s'il dépasse la largeur :
 * un titre réécrit plus long que l'original reste dans la page.
 */
export function texteAjuste(
  doc: jsPDF,
  texte: string,
  x: number,
  y: number,
  largeurMax: number,
  opts: { align?: "left" | "center" | "right" } = {},
): number {
  const taille = doc.getFontSize();
  const t = sansEspaceInsecable(texte);
  let f = taille;
  while (f > 6 && doc.setFontSize(f).getTextWidth(t) > largeurMax) f -= 0.5;
  doc.text(t, x, y, opts.align ? { align: opts.align } : undefined);
  const largeur = doc.getTextWidth(t);
  doc.setFontSize(taille);
  return largeur;
}

export interface OptionsModele {
  /** Bord gauche de la zone. */
  x: number;
  /** Ligne de base de la première ligne. */
  y: number;
  largeur: number;
  interligne: number;
  align?: "left" | "center" | "right";
  /** Style du texte fixe. */
  style?: "normal" | "bold" | "italic";
  /** Valeurs du dossier en gras (formulaires officiels). */
  valeursEnGras?: boolean;
  /** Valeurs soulignées en pointillé, champ vide dessiné en pointillé. */
  pointilles?: boolean;
  /** Largeur d'un champ vide en pointillé. */
  blanc?: number;
  /** Espace ajouté pour une ligne vide (séparation de paragraphes). Défaut : 0,6 interligne. */
  ecartParagraphe?: number;
}

interface Morceau { t: string; valeur: boolean; vide?: boolean; l: number }
type Mot = Morceau[];
type Ligne = { mots: Mot[]; largeur: number } | null; // null = ligne vide (paragraphe)

function styleDe(m: Morceau, o: OptionsModele): string {
  return m.valeur && o.valeursEnGras ? "bold" : (o.style ?? "normal");
}

function mettreEnLignes(doc: jsPDF, modele: string, vars: Record<string, string | null | undefined>, o: OptionsModele): Ligne[] {
  const blanc = o.blanc ?? o.largeur / 6;
  const mesurer = (m: Omit<Morceau, "l">): Morceau => {
    if (m.vide) return { ...m, l: blanc };
    doc.setFont(PDF_FONT, styleDe({ ...m, l: 0 }, o));
    return { ...m, l: doc.getTextWidth(m.t) };
  };
  doc.setFont(PDF_FONT, o.style ?? "normal");
  const espace = doc.getTextWidth(" ");
  const lignes: Ligne[] = [];

  for (const source of sansEspaceInsecable(modele).split(/\r?\n/)) {
    if (source.trim() === "") { lignes.push(null); continue; }
    // Découpe en mots ; un mot peut coller une valeur et de la ponctuation (« {reference}, »).
    const mots: Mot[] = [];
    let courant: Mot = [];
    const pousser = (t: string, valeur: boolean) => {
      t.split(/(\s+)/).forEach((p) => {
        if (p === "") return;
        if (/^\s+$/.test(p)) { if (courant.length) mots.push(courant); courant = []; return; }
        // Morceaux collés de même style (« {ville}. ») : un seul texte, une seule mesure.
        const avant = courant[courant.length - 1];
        if (avant && !avant.vide && avant.valeur === valeur) courant[courant.length - 1] = mesurer({ t: avant.t + p, valeur });
        else courant.push(mesurer({ t: p, valeur }));
      });
    };
    let dernier = 0;
    for (const m of source.matchAll(VARIABLE)) {
      pousser(source.slice(dernier, m.index), false);
      const brut = vars[m[1]];
      if (brut === undefined) pousser(m[0], false); // variable inconnue : laissée telle quelle
      else if (brut == null || String(brut).trim() === "") {
        if (o.pointilles) courant.push(mesurer({ t: "", valeur: true, vide: true }));
      } else pousser(sansEspaceInsecable(String(brut)), true);
      dernier = (m.index ?? 0) + m[0].length;
    }
    pousser(source.slice(dernier), false);
    if (courant.length) mots.push(courant);

    let ligne: Mot[] = [];
    let largeur = 0;
    for (const mot of mots) {
      const l = mot.reduce((s, p) => s + p.l, 0);
      const ajout = ligne.length ? espace + l : l;
      if (ligne.length && largeur + ajout > o.largeur) {
        lignes.push({ mots: ligne, largeur });
        ligne = [mot];
        largeur = l;
      } else {
        ligne.push(mot);
        largeur += ajout;
      }
    }
    if (ligne.length) lignes.push({ mots: ligne, largeur });
  }
  return lignes;
}

/** Hauteur qu'occuperait le texte, sans l'écrire (pour dimensionner un cadre). */
export function hauteurModele(doc: jsPDF, modele: string, vars: Record<string, string | null | undefined>, o: OptionsModele): number {
  const ecart = o.ecartParagraphe ?? o.interligne * 0.6;
  return mettreEnLignes(doc, modele, vars, o).reduce((h, l) => h + (l ? o.interligne : ecart), 0);
}

/**
 * Écrit un texte à variables, avec retour à la ligne automatique. Renvoie l'ordonnée de la ligne
 * suivante.
 */
export function ecrireModele(doc: jsPDF, modele: string, vars: Record<string, string | null | undefined>, o: OptionsModele): number {
  const ecart = o.ecartParagraphe ?? o.interligne * 0.6;
  const lignes = mettreEnLignes(doc, modele, vars, o);
  const police = doc.getFontSize() / doc.internal.scaleFactor; // taille de police dans l'unité du document
  const sous = police * 0.17;
  const tiret = police / 9;
  doc.setFont(PDF_FONT, o.style ?? "normal");
  const espace = doc.getTextWidth(" ");
  let y = o.y;
  for (const ligne of lignes) {
    if (!ligne) { y += ecart; continue; }
    let x = o.align === "center" ? o.x + (o.largeur - ligne.largeur) / 2
      : o.align === "right" ? o.x + o.largeur - ligne.largeur : o.x;
    ligne.mots.forEach((mot, i) => {
      if (i > 0) x += espace;
      for (const m of mot) {
        if (m.t) {
          doc.setFont(PDF_FONT, styleDe(m, o));
          doc.text(m.t, x, y);
        }
        if (m.valeur && o.pointilles) {
          doc.setLineDashPattern([tiret, 1.5 * tiret], 0).setDrawColor(120);
          doc.line(x, y + sous, x + m.l, y + sous);
          doc.setLineDashPattern([], 0).setDrawColor(0);
        }
        x += m.l;
      }
    });
    y += o.interligne;
  }
  doc.setFont(PDF_FONT, o.style ?? "normal");
  return y;
}

/** Filigrane des aperçus : un aperçu imprimé ne doit pas passer pour un document émis. */
export function filigraneApercu(doc: jsPDF) {
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    doc.setFont(PDF_FONT, "bold");
    const taille = doc.getFontSize();
    // Taille en points : un douzième de la largeur de page, quelle que soit l'unité du document.
    doc.setFontSize(Math.round((w * doc.internal.scaleFactor) / 12));
    const texte = "APERÇU — SANS VALEUR";
    const tw = doc.getTextWidth(texte);
    const a = (35 * Math.PI) / 180;
    // Transparent pour laisser lire le document dessous.
    const GState = (doc as unknown as { GState?: new (o: { opacity: number }) => unknown }).GState;
    const opacite = (o: number) => { if (GState) (doc as unknown as { setGState: (g: unknown) => void }).setGState(new GState({ opacity: o })); };
    opacite(0.18);
    doc.setTextColor(200, 40, 40);
    // Rotation autour du point de départ : on recule de la demi-longueur pour centrer.
    doc.text(texte, w / 2 - (tw / 2) * Math.cos(a), h / 2 + (tw / 2) * Math.sin(a), { angle: 35 });
    opacite(1);
    doc.setFontSize(taille);
    doc.setTextColor(0, 0, 0);
  }
}

/** Options communes des générateurs pour l'aperçu de l'écran d'édition. */
export interface OptionsTextes {
  /** Textes à utiliser (aperçu de textes non enregistrés) ; sinon ceux en vigueur. */
  textes?: TextesDocuments;
  /** Aperçu : ni signature, ni cachet, ni QR ; filigrane « APERÇU — SANS VALEUR ». */
  apercu?: boolean;
}

export async function textesPour(opts?: OptionsTextes): Promise<TextesDocuments> {
  return opts?.textes ?? chargerTextesDocuments();
}
