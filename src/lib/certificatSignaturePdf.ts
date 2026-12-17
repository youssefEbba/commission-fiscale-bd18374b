import { pdfSafe, pdfFmtNombre, numberToFrenchWords } from "@/lib/pdfText";
import jsPDF from "jspdf";
import { PDF_FONT, applyOfficialFont } from "@/lib/pdfFonts";
import { drawVerificationQr } from "@/lib/verificationQr";
import type { CertificatCreditDto, EntrepriseDto, MarcheDto, ConventionDto, AutoriteContractanteDto } from "@/lib/api";
import signaturePresident from "@/assets/signature-president.png";
import { resolveApposition, type PdfOutputOptions } from "@/lib/signatures";
import { drawOfficialHeader } from "@/lib/pdfOfficialHeader";
import { ecrireModele, filigraneApercu, hauteurModele, texteAjuste, textesPour, type OptionsTextes } from "@/lib/documentTextes";

const CURRENCY = "MRU";

// Sanitize a string for jsPDF's built-in (Helvetica) fonts, which don't ship
// some Unicode whitespace/dashes. In particular the narrow no-break space
// (U+202F / U+00A0) produced by fr-FR locale formatting renders as "/".
const safe = pdfSafe;

const fmt = (v: unknown) => pdfFmtNombre(v, 0);

const fmtMontant = (v: any) => {
  const s = fmt(v);
  return s ? `${s} ${CURRENCY}` : "";
};

const fmtDate = (v?: string) => {
  if (!v) return "";
  try {
    return new Date(v).toLocaleDateString("fr-FR");
  } catch {
    return "";
  }
};

const inlineField = (
  doc: jsPDF,
  label: string,
  value: string,
  x: number,
  y: number,
  endX: number,
): number => {
  doc.setFont(PDF_FONT, "bold");
  doc.text(label, x, y);
  const lw = doc.getTextWidth(label);
  doc.setFont(PDF_FONT, "normal");
  const valueX = x + lw + 2;
  const available = Math.max(10, endX - valueX);
  const v = value ? safe(String(value)) : "";
  const lines: string[] = v ? (doc.splitTextToSize(v, available) as string[]) : [""];
  if (v) doc.text(lines[0], valueX, y);
  doc.setLineWidth(0.2);
  doc.line(valueX, y + 0.8, endX, y + 0.8);
  let cy = y;
  for (let i = 1; i < lines.length; i++) {
    cy += 5;
    doc.text(lines[i], x, cy);
    doc.line(x, cy + 0.8, endX, cy + 0.8);
  }
  return cy - y;
};

const section = (
  doc: jsPDF,
  title: string,
  x: number,
  y: number,
  w: number,
  h: number,
) => {
  // Cadre bicolore : trait extérieur vert, intérieur or
  doc.setDrawColor(0, 102, 51); // vert Mauritanie
  doc.setLineWidth(0.6);
  doc.rect(x, y, w, h);
  doc.setDrawColor(212, 175, 55); // or
  doc.setLineWidth(0.2);
  doc.rect(x + 1, y + 1, w - 2, h - 2);
  // Étiquette
  doc.setFillColor(255, 255, 255);
  doc.rect(x + 3, y - 2.5, doc.getTextWidth(title) + 4, 5, "F");
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(10);
  doc.setTextColor(0, 102, 51);
  doc.text(title, x + 5, y + 1.2);
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
};

export interface CertificatPdfContext {
  entreprise?: EntrepriseDto | null;
  marche?: MarcheDto | null;
  convention?: ConventionDto | null;
  /** Autorité contractante (pour l'affichage du ministère de tutelle). */
  autorite?: AutoriteContractanteDto | null;
}

/**
 * Génère un PDF "Certificat de Crédit d'Impôts" pré-rempli, à signer par le Président.
 * - En-tête institutionnel avec emblème officiel de la République Islamique de Mauritanie.
 * - Montants exprimés en MRU.
 * - QR code de vérification (scan pour contrôler l'authenticité du certificat).
 */
export async function generateCertificatToSignPdf(
  c: CertificatCreditDto,
  ctx: CertificatPdfContext = {},
  opts: PdfOutputOptions & OptionsTextes = {},
): Promise<Blob> {
  const { entreprise, marche, convention, autorite } = ctx;
  const tx = await textesPour(opts);
  const doc = await applyOfficialFont(new jsPDF({ unit: "mm", format: "a4" }));
  const pageW = doc.internal.pageSize.getWidth();
  const M = 12;
  const W = pageW - M * 2;

  // ---------- Emblème et en-tête officiels ----------
  drawOfficialHeader(doc, "mm", tx);

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(11);
  doc.setTextColor(0, 102, 51);
  texteAjuste(doc, tx.texte("certificat.surtitre"), pageW / 2, 38, W, { align: "center" });
  doc.setFontSize(13);
  const t2 = texteAjuste(doc, tx.texte("certificat.titre"), pageW / 2, 45, W, { align: "center" });
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.5);
  doc.line(pageW / 2 - t2 / 2, 47, pageW / 2 + t2 / 2, 47);
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);

  // ---------- N° ----------
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(11);
  doc.text("N°", pageW - M - 60, 54);
  doc.setFont(PDF_FONT, "normal");
  const numero = c.numero || "";
  const refLisible = c.reference || c.numero || "";
  doc.text(refLisible, pageW - M - 50, 54);
  doc.setLineWidth(0.2);
  doc.line(pageW - M - 50, 55, pageW - M - 4, 55);

  let y = 64;

  // ---------- I - Identification entreprise ----------
  const h1 = 38;
  section(doc, "I – IDENTIFICATION DE L'ENTREPRISE", M, y, W, h1);
  doc.setFontSize(9);
  let yy = y + 8;

  const nifRaw = entreprise?.nifAffiche || entreprise?.nif || (c as any).entrepriseNif || "";
  const nifChars = String(nifRaw).padEnd(10, " ").slice(0, 10);
  doc.setFont(PDF_FONT, "bold");
  doc.text("NIF", M + 4, yy);
  doc.setFont(PDF_FONT, "normal");
  for (let i = 0; i < 10; i++) {
    const bx = M + 12 + i * 8;
    doc.line(bx, yy + 1, bx + 6, yy + 1);
    const ch = nifChars[i] && nifChars[i] !== " " ? nifChars[i] : "";
    if (ch) doc.text(ch, bx + 3, yy, { align: "center" });
    doc.text("/", bx + 7, yy);
  }
  yy += 7;
  yy += inlineField(
    doc,
    "NOM et PRÉNOM OU NOM DE L'ENTREPRISE",
    entreprise?.raisonSociale || c.entrepriseRaisonSociale || c.entrepriseNom || "",
    M + 4,
    yy,
    M + W - 4,
  );
  yy += 7;
  yy += inlineField(doc, "ADRESSE : SIÈGE", entreprise?.adresse || "", M + 4, yy, M + W - 4);
  yy += 7;
  doc.setFont(PDF_FONT, "bold");
  doc.text("BP", M + 4, yy);
  doc.line(M + 10, yy + 0.8, M + 40, yy + 0.8);
  doc.text("TÉL", M + 44, yy);
  doc.setFont(PDF_FONT, "normal");
  if (entreprise?.telephone) doc.text(String(entreprise.telephone), M + 53, yy);
  doc.line(M + 52, yy + 0.8, M + 100, yy + 0.8);
  doc.setFont(PDF_FONT, "bold");
  doc.text("FAX", M + 104, yy);
  doc.line(M + 112, yy + 0.8, M + 140, yy + 0.8);
  doc.text("E-mail", M + 144, yy);
  doc.setFont(PDF_FONT, "normal");
  if (entreprise?.email) doc.text(String(entreprise.email), M + 159, yy);
  doc.line(M + 158, yy + 0.8, M + W - 4, yy + 0.8);

  y += h1 + 6;

  // ---------- II - Identification marché ----------
  const h2 = 81;
  section(doc, "II – IDENTIFICATION DU MARCHÉ", M, y, W, h2);
  yy = y + 8;
  const objet = [marche?.numeroMarche, marche?.intitule || c.marcheIntitule]
    .filter(Boolean)
    .join(" - ");
  yy += inlineField(doc, "OBJET DU MARCHÉ", objet, M + 4, yy, M + W - 4);
  yy += 7;
  yy += inlineField(
    doc,
    "MONTANT DU MARCHÉ (HT)",
    fmtMontant(marche?.montantContratHt),
    M + 4,
    yy,
    M + W - 4,
  );
  yy += 7;
  yy += inlineField(doc, "DATE DE SIGNATURE", fmtDate(marche?.dateSignature), M + 4, yy, M + W - 4);
  yy += 7;
  yy += inlineField(
    doc,
    "COLLECTIVITÉ BÉNÉFICIAIRE DU MARCHÉ",
    convention?.autoriteContractanteNom || autorite?.nom || "",
    M + 4,
    yy,
    M + W - 4,
  );
  yy += 7;
  yy += inlineField(
    doc,
    "MINISTÈRE DE TUTELLE",
    [autorite?.ministereTutelleNom, autorite?.ministereTutelleCode ? `(${autorite.ministereTutelleCode})` : ""]
      .filter(Boolean)
      .join(" "),
    M + 4,
    yy,
    M + W - 4,
  );
  yy += 7;
  doc.setFont(PDF_FONT, "bold");
  doc.text("ORGANISME DE FINANCEMENT (NOM, ADRESSE ET TÉLÉPHONE)", M + 4, yy);
  yy += 7;
  yy += inlineField(doc, "NOM", convention?.bailleurNom || convention?.bailleur || "", M + 4, yy, M + W - 4);
  yy += 7;
  yy += inlineField(
    doc,
    "RÉFÉRENCE CONVENTION",
    convention?.reference || convention?.projectReference || "",
    M + 4,
    yy,
    M + W - 4,
  );

  y += h2 + 6;

  // ---------- III - Certificat ----------
  doc.setFontSize(9);
  doc.setFont(PDF_FONT, "normal");
  const introModele = tx.texte("certificat.introduction");
  const introVars = {
    reference: c.reference || c.numero || "",
    entreprise: entreprise?.raisonSociale || c.entrepriseRaisonSociale || c.entrepriseNom || "",
    marche: objet,
  };
  // Le cadre suit la longueur de l'introduction réécrite (une ligne dans le texte d'origine). Une
  // deuxième ligne tient dans le cadre actuel, au-dessus du QR ; au-delà seulement, le cadre grandit,
  // car tout ce qui suit descend vers la signature, déjà en bas de page.
  const introOpts = { x: M + 4, largeur: W - 8, interligne: 4.5 };
  const introH = hauteurModele(doc, introModele, introVars, { ...introOpts, y: 0 });
  const h3 = 79 + Math.max(0, introH - 9);
  section(doc, "III – CERTIFICAT", M, y, W, h3);
  doc.setFontSize(9);
  doc.setFont(PDF_FONT, "normal");
  yy = ecrireModele(doc, introModele, introVars, { ...introOpts, y: y + 8 }) - 4.5;
  yy += 7;
  // Crédit douanier = b + c + d (c = taxes de consommation), calculé côté API.
  const douane = c.creditExterieurRecap ?? c.montantDouane ?? c.montantCordon;
  const interieur = c.montantInterieur ?? c.montantTVAInterieure;
  const totalNum =
    c.montantTotal ??
    ((Number(douane) || 0) + (Number(interieur) || 0));
  doc.text("•", M + 4, yy);
  inlineField(doc, tx.texte("certificat.credit_douanier"), fmtMontant(douane), M + 8, yy, M + W - 4);
  yy += 7;
  doc.setFontSize(8);
  doc.text(
    safe(`dont droits et taxes : ${fmtMontant(c.droitsEtTaxesDouaneHorsTva) || "-"}  |  TVA douanes : ${fmtMontant(c.tvaImportationDouaneAccordee ?? c.tvaImportationDouane) || "-"}  |  taxes de consommation : ${fmtMontant(c.taxesConsommation) || "-"}`),
    M + 12,
    yy - 1.5,
  );
  doc.setFontSize(9);
  yy += 5;
  doc.text("•", M + 4, yy);
  inlineField(doc, tx.texte("certificat.credit_interieur"), fmtMontant(interieur), M + 8, yy, M + W - 4);
  yy += 7;
  doc.text("•", M + 4, yy);
  inlineField(doc, tx.texte("certificat.credit_total"), fmtMontant(totalNum), M + 8, yy, M + W - 4);
  yy += 9;
  doc.setFont(PDF_FONT, "normal");
  // Dates : valeurs soulignées en pointillé, comme sur le formulaire ; champ vide = pointillés.
  const dateOpts = { x: M + 4, largeur: W - 45, interligne: 7, pointilles: true, blanc: 30 };
  ecrireModele(doc, tx.texte("certificat.disponibilite"), { date_disponibilite: fmtDate(c.dateEmission) }, { ...dateOpts, y: yy });
  yy += 7;
  ecrireModele(doc, tx.texte("certificat.validite"), { date_validite: fmtDate(c.dateValidite) }, { ...dateOpts, y: yy });

  // ---------- QR code de vérification (code = numéro officiel) ----------
  if (!opts.apercu) {
    const qrSize = 25;
    await drawVerificationQr(doc, numero, M + W - qrSize - 6, y + h3 - qrSize - 10, qrSize);
  }

  y += h3 + 8;

  // ---------- Signature ----------
  const today = new Date().toLocaleDateString("fr-FR");
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(10);
  ecrireModele(doc, tx.texte("certificat.lieu_date"), { date: today }, { x: M, y, largeur: W, interligne: 5, align: "center", style: "bold" });
  y += 6;
  for (const ligne of tx.lignes("certificat.signataire")) {
    texteAjuste(doc, ligne, pageW / 2, y, W, { align: "center" });
    y += 4.5;
  }
  y -= 0.5;
  // Signature du Président : image stockée côté serveur, repli sur l'asset local. Jamais dans un aperçu.
  const { sig: presidentSig, cachet } = opts.apercu
    ? { sig: null, cachet: null }
    : await resolveApposition(opts.apposition, signaturePresident);
  if (cachet) {
    try { doc.addImage(cachet, "PNG", pageW / 2 - 50, y - 2, 26, 26); } catch { /* ignore */ }
  }
  try {
    const sigW = 46;
    const sigH = 22;
    if (!presidentSig) throw new Error("no signature");
    doc.addImage(presidentSig, "PNG", pageW / 2 - sigW / 2, y, sigW, sigH);
    y += sigH + 3;
  } catch {
    y += cachet ? 25 : 22;
  }
  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(9);
  texteAjuste(doc, tx.texte("certificat.mention_signature"), pageW / 2, y, W, { align: "center" });
  if (opts.apercu) filigraneApercu(doc);



  const filename = `certificat-a-signer-${(c.reference || c.numero || c.id)
    .toString()
    .replace(/[^a-z0-9_-]/gi, "_")}.pdf`;
  if (opts.save !== false) doc.save(filename);
  return doc.output("blob");
}
