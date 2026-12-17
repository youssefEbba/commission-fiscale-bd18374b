import type jsPDF from "jspdf";
import { PDF_FONT } from "@/lib/pdfFonts";
import emblem from "@/assets/logo-official.png";
import { TEXTES_ORIGINE, texteAjuste, type TextesDocuments } from "@/lib/documentTextes";

/**
 * En-tête institutionnel commun à tous les documents générés (modèle : certificat de crédit d'impôts).
 * Emblème 24 mm à gauche, quatre lignes centrées, réécrites par la Commission (textes « entete.* »).
 * Fonctionne en unité "mm" ou "pt". Retourne l'ordonnée (dans l'unité du document) juste sous l'en-tête.
 */
export function drawOfficialHeader(doc: jsPDF, unit: "mm" | "pt", textes: TextesDocuments = TEXTES_ORIGINE): number {
  const k = unit === "pt" ? 72 / 25.4 : 1;
  const pageW = doc.internal.pageSize.getWidth();
  const cx = pageW / 2;
  // Entre l'emblème (à gauche) et son symétrique : un texte réécrit plus long rétrécit au lieu de le chevaucher.
  const largeur = pageW - 2 * 38 * k;

  try {
    doc.addImage(emblem, "PNG", 12 * k, 8 * k, 24 * k, 24 * k);
  } catch {
    // ignore si l'asset n'est pas chargé
  }

  doc.setFont(PDF_FONT, "bold");
  doc.setTextColor(0, 102, 51);
  doc.setFontSize(10);
  texteAjuste(doc, textes.texte("entete.republique"), cx, 12 * k, largeur, { align: "center" });
  doc.setFont(PDF_FONT, "italic");
  doc.setFontSize(9);
  texteAjuste(doc, textes.texte("entete.devise"), cx, 17 * k, largeur, { align: "center" });

  doc.setFont(PDF_FONT, "bold");
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(12);
  texteAjuste(doc, textes.texte("entete.ministere"), cx, 24 * k, largeur, { align: "center" });
  doc.setFontSize(10);
  texteAjuste(doc, textes.texte("entete.commission"), cx, 29 * k, largeur, { align: "center" });

  doc.setFont(PDF_FONT, "normal");
  return 34 * k;
}
