import jsPDF from "jspdf";
import { PDF_FONT, applyOfficialFont } from "@/lib/pdfFonts";
import { drawOfficialHeader } from "@/lib/pdfOfficialHeader";
import { drawVerificationQr } from "@/lib/verificationQr";
import { resolveApposition } from "@/lib/signatures";
import type { UtilisationCreditDto, CertificatCreditDto } from "@/lib/api";
import { numberToFrenchWords } from "@/lib/pdfText";
import { chargerContexte, type UtilisationPdfOptions } from "@/lib/liquidationPdf";
import { ecrireModele, filigraneApercu, texteAjuste, textesPour } from "@/lib/documentTextes";
import { joinNumeros, numerosFacture } from "@/lib/utilisationNumeros";
import { mentionModificationPresident } from "@/lib/utilisationCircuit";

/**
 * Certificat d'utilisation du crédit d'impôt — Crédit intérieur (TVA déductible).
 * Généré par la DGTCP après apurement, sur le modèle du formulaire officiel
 * « MARCHES PUBLICS A FINANCEMENT EXTERIEUR — UTILISATION DU CREDIT D'IMPOTS ».
 */

/** Hauteur d'une ligne de texte (police 9 pt) dans le récapitulatif. */
export const RECAP_LINE_H = 12;
const RECAP_GAP = 16;

/**
 * Grille de 2 colonnes (libellé / montant) qui garantit l'absence de chevauchement.
 * Renvoie l'ordonnée sous la grille.
 */
export function drawRecapGrid(doc: jsPDF, cells: [string, string][], left: number, right: number, y: number): number {
  const colW = (right - left - RECAP_GAP) / 2;
  for (let row = 0; row * 2 < cells.length; row++) {
    let rowLines = 1;
    for (let col = 0; col < 2; col++) {
      const cell = cells[row * 2 + col];
      if (!cell) continue;
      const [label, value] = cell;
      const x = left + col * (colW + RECAP_GAP);
      const fits = doc.getTextWidth(label) + 6 + doc.getTextWidth(value) <= colW;
      doc.text(label, x, y);
      doc.text(value, x + colW, fits ? y : y + RECAP_LINE_H, { align: "right" });
      rowLines = Math.max(rowLines, fits ? 1 : 2);
    }
    y += rowLines * RECAP_LINE_H;
  }
  return y + 2;
}

const fmt = (v: any) =>
  v != null && !isNaN(Number(v))
    ? Number(v).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\u202f|\u00a0/g, " ")
    : "";
const dt = (v?: string | null) => (v ? new Date(v).toLocaleDateString("fr-FR") : "");

// Montant en lettres : la conversion commune (accords « cent »/« vingt » devant « mille », milliards).
const toWords = (n: number) => numberToFrenchWords(n);

function dotted(doc: jsPDF, x1: number, y: number, x2: number) {
  doc.setLineDashPattern([1, 1.5], 0).setDrawColor(120);
  doc.line(x1, y, x2, y);
  doc.setLineDashPattern([], 0).setDrawColor(0);
}
/** Libellé + ligne pointillée jusqu'à xEnd, valeur écrite au-dessus. */
function field(doc: jsPDF, x: number, y: number, label: string, value: string, xEnd: number, bold = false) {
  doc.setFont(PDF_FONT, bold ? "bold" : "normal").setFontSize(9);
  doc.text(label, x, y);
  const vx = x + doc.getTextWidth(label) + 4;
  dotted(doc, vx, y + 1.5, xEnd);
  if (value) {
    doc.setFont(PDF_FONT, "bold");
    const maxW = xEnd - vx - 4;
    const v = doc.splitTextToSize(value, maxW)[0] as string;
    doc.text(v, vx + 2, y - 1);
  }
  doc.setFont(PDF_FONT, "normal");
}

export async function generateUtilisationTvaPdf(u: UtilisationCreditDto, cert: CertificatCreditDto | null, opts: UtilisationPdfOptions = {}): Promise<Blob> {
  // Entreprise et marché du crédit : NIF, adresse, n° et date du marché, délai (vides jusqu'ici).
  const [{ ent, marche }, tx] = await Promise.all([opts.contexte ?? chargerContexte(cert), textesPour(opts)]);
  const doc = await applyOfficialFont(new jsPDF({ unit: "pt", format: "a4" }));
  const W = doc.internal.pageSize.getWidth();
  const M = 40;
  const R = W - M;
  // ===== En-tête institutionnel (identique au certificat) =====
  let y = drawOfficialHeader(doc, "pt", tx) + 14;

  doc.setFont(PDF_FONT, "bold").setFontSize(12);
  texteAjuste(doc, tx.texte("utilisation_tva.surtitre"), W / 2, y, R - M, { align: "center" });
  y += 15;
  texteAjuste(doc, tx.texte("utilisation_tva.titre"), W / 2, y, R - M, { align: "center" });
  y += 22;
  const annee = new Date(u.dateCertificatUtilisation || u.dateDemande || u.dateCreation || Date.now()).getFullYear();
  // Tant que le n° de certificat n'est pas attribué : la référence de la demande (DU-…), jamais l'id.
  const numero = u.numeroCertificatUtilisation || u.reference || "—";
  doc.setFontSize(10);
  doc.text(`N° ${numero}`, R, y, { align: "right" });
  y += 14;

  const boxTop = y;

  // ===== I. Identification =====
  y += 14;
  doc.setFont(PDF_FONT, "bold").setFontSize(9.5);
  doc.text("I - IDENTIFICATION DE L'ENTREPRISE", M + 6, y);
  y += 16;
  field(doc, M + 6, y, "N° DE COMPTE CONTRIBUABLE", ent?.nifAffiche || ent?.nif || "", R - 6); y += 16;
  field(doc, M + 6, y, "NOM et PRENOMS OU NOM DE L'ENTREPRISE", u.entrepriseNom || cert?.entrepriseRaisonSociale || cert?.entrepriseNom || "", R - 6); y += 16;
  field(doc, M + 6, y, "AUTRES DENOMINATION/ ENSEIGNE COMMERCIALE", "", R - 6); y += 16;
  field(doc, M + 6, y, "ADRESSE SIEGE", ent?.adresse || "", R - 6); y += 16;
  field(doc, M + 6, y, "BP", "", M + 170);
  field(doc, M + 180, y, "TEL", ent?.telephone || "", M + 340);
  field(doc, M + 350, y, "FAX", "", R - 6);
  y += 10;
  doc.setLineWidth(0.5).line(M, y, R, y);

  // ===== II. Utilisation =====
  y += 16;
  doc.setFont(PDF_FONT, "bold").setFontSize(9.5);
  doc.text("II - UTILISATION DU CREDIT D'IMPOTS (Crédit intérieur)", M + 6, y);
  y += 16;
  field(doc, M + 6, y, "Facture N° :", joinNumeros(numerosFacture(u)), M + 300);
  field(doc, M + 310, y, "du", dt(u.dateFacture), R - 6); y += 16;
  field(doc, M + 6, y, "Financement du Crédit N° :", u.certificatReference || cert?.reference || u.certificatNumero || "", R - 6); y += 16;
  const montant = Number(u.creditInterieurUtilise ?? u.montantTVAInterieure ?? u.montant ?? 0);
  field(doc, M + 6, y, "Montant :", `${fmt(montant)} MRU`, R - 6); y += 16;
  // Montant corrigé par le Président avant l'émission : mention avec le motif.
  const mention = mentionModificationPresident(u, montant, (n) => String(fmt(n)));
  if (mention) {
    doc.setFont(PDF_FONT, "italic").setFontSize(8.5);
    const mentionLines = doc.splitTextToSize(mention, R - M - 12);
    doc.text(mentionLines, M + 6, y);
    y += 11 * mentionLines.length + 4;
    doc.setFont(PDF_FONT, "normal").setFontSize(9);
  }
  // Phrase réécrite par la Commission ; valeurs en gras soulignées en pointillé, comme les champs du formulaire.
  const varsCredit = {
    credit: u.certificatReference || cert?.reference || "",
    date_credit: dt(cert?.dateMiseEnPlace || cert?.dateEmission),
    marche: marche?.numeroMarche || cert?.marcheNumero || cert?.marcheIntitule || "",
    date_marche: dt(marche?.dateSignature),
    entreprise: u.entrepriseNom || cert?.entrepriseRaisonSociale || cert?.entrepriseNom || "",
    montant: `${fmt(montant)} MRU`,
  };
  const formulaire = { x: M + 6, largeur: R - M - 12, interligne: 16, valeursEnGras: true, pointilles: true, blanc: 90 };
  doc.setFont(PDF_FONT, "normal").setFontSize(9);
  y = ecrireModele(doc, tx.texte("utilisation_tva.demande_deduction"), varsCredit, { ...formulaire, y });
  const words = toWords(Math.round(montant));
  field(doc, M + 6, y, "A la somme de", `${words} Ouguiya (MRU)`, R - 6); y += 18;
  field(doc, M + 6, y, "Au profit de :", "DGTCP — Trésor public", R - 6); y += 16;
  field(doc, M + 6, y, "Fournisseur sous-traitant :", u.demandeurEstSousTraitant ? (u.entrepriseNom || "") : "", R - 6); y += 16;
  field(doc, M + 6, y, "De", u.certificatTitulaireRaisonSociale || "", R - 6); y += 20;
  field(doc, M + 40, y, "A", "NOUAKCHOTT", M + 240);
  field(doc, M + 250, y, "Le", dt(u.dateCertificatUtilisation || u.dateDemande || u.dateCreation), R - 40); y += 16;
  doc.setFont(PDF_FONT, "bold").setFontSize(9);
  texteAjuste(doc, tx.texte("utilisation_tva.mention_signature"), W / 2, y, R - M, { align: "center" }); y += 16;
  field(doc, M + 6, y, "Délai d'exécution :", marche?.dureeExecution || "", R - 6, true); y += 10;
  doc.line(M, y, R, y);

  // Récapitulatif d'apurement (traçabilité)
  y += 14;
  doc.setFont(PDF_FONT, "bold").setFontSize(9);
  doc.text("Récapitulatif de l'imputation sur le crédit intérieur", M + 6, y); y += 13;
  doc.setFont(PDF_FONT, "normal");
  // La TVA est retirée telle quelle du crédit intérieur : aucune TVA déductible ni report à nouveau.
  const recap: [string, string][] = [
    ["TVA", fmt(u.montantTVAInterieure)],
    ["Imputé sur le crédit intérieur", fmt(u.creditInterieurUtilise)],
    ["Part payée par l'entreprise", fmt(u.paiementEntreprise)],
    ["Solde du crédit intérieur après", fmt(u.soldeTVAApres)],
  ];
  // 2 colonnes × 2 lignes : libellé à gauche, montant aligné à droite de sa colonne.
  // Si les deux ne tiennent pas côte à côte (montants très longs), le montant passe à la ligne :
  // aucune cellule ne déborde sur sa voisine.
  y = drawRecapGrid(doc, recap.map(([l, v]) => [`${l} :`, `${v || "0,00"} MRU`]), M + 6, R - 6, y);
  if (u.quittanceDgi) {
    doc.text(
      `Quittance DGI N° ${u.quittanceDgi.numeroQuittance} du ${dt(u.quittanceDgi.dateQuittance)} — ${fmt(u.quittanceDgi.montant)} MRU`,
      M + 6, y,
    );
    y += 12;
  }
  doc.line(M, y, R, y);

  // ===== III. Validité =====
  y += 18;
  doc.setFont(PDF_FONT, "bold").setFontSize(12);
  doc.text("III - Validité du Crédit d'Impôts", M + 6, y); y += 16;
  doc.setFont(PDF_FONT, "normal").setFontSize(9);
  y = ecrireModele(doc, tx.texte("utilisation_tva.validite"), varsCredit, { ...formulaire, interligne: 14, y });
  if (u.soldeTVAApres != null) {
    doc.setFont(PDF_FONT, "bold");
    doc.text(`Solde crédit intérieur restant : ${fmt(u.soldeTVAApres)} MRU`, R - 6, y, { align: "right" });
    doc.setFont(PDF_FONT, "normal");
  }
  y += 24;
  ecrireModele(doc, tx.texte("utilisation_tva.lieu_date"),
    { date: dt(u.dateCertificatUtilisation || new Date().toISOString()) },
    { ...formulaire, x: W / 2 - 60, largeur: R - (W / 2 - 60), y });
  y += 14;
  doc.setFont(PDF_FONT, "bold");
  const signataire = tx.lignes("utilisation_tva.signataire");
  signataire.forEach((ligne, i) => {
    texteAjuste(doc, ligne, W / 2 + 40, y, 2 * (R - W / 2 - 40), { align: "center" });
    if (i < signataire.length - 1) y += 11;
  });

  // Jamais de signature ni de cachet dans un aperçu.
  const { sig, cachet } = opts.apercu ? { sig: null, cachet: null } : await resolveApposition(opts.apposition);
  if (cachet) {
    try { doc.addImage(cachet, "PNG", W / 2 - 75, y + 2, 56, 56); } catch { /* ignore */ }
  }
  if (sig) {
    try { doc.addImage(sig, "PNG", W / 2 - 15, y + 4, 110, 44); } catch { /* ignore */ }
  }
  y += 56;

  doc.setLineWidth(0.6).rect(M, boxTop, R - M, y - boxTop);

  // QR de vérification en bas à droite (uniquement si le certificat est émis)
  if (u.numeroCertificatUtilisation && !opts.apercu) {
    const H = doc.internal.pageSize.getHeight();
    const q = 71; // ~25 mm
    if (y + q + 30 > H - 20) doc.addPage();
    await drawVerificationQr(doc, u.numeroCertificatUtilisation, R - q, H - q - 40, q, 7);
  }

  if (opts.apercu) filigraneApercu(doc);
  if (opts.save !== false) doc.save(`certificat-utilisation-tva-${u.certificatReference || u.certificatCreditId || ""}-${u.id}.pdf`);
  return doc.output("blob");
}
