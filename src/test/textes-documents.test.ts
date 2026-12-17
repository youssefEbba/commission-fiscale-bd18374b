import { describe, it, expect, vi } from "vitest";
import jsPDF from "jspdf";

// Police standard : le texte reste lisible dans le PDF produit, sans charger les fichiers de police.
vi.mock("@/lib/pdfFonts", () => ({
  PDF_FONT: "helvetica",
  applyOfficialFont: async (doc: jsPDF) => { doc.setFont("helvetica", "normal"); return doc; },
}));

import {
  DEFINITIONS_TEXTES, TEXTES_ORIGINE, ecrireModele, hauteurModele, textesDepuis, variablesInconnues,
} from "@/lib/documentTextes";
import { genererApercu } from "@/lib/documentTextesApercu";

type Pose = { t: string; x: number; y: number; style: string };

function docEspion() {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.setFont("helvetica", "normal").setFontSize(9);
  const poses: Pose[] = [];
  const orig = doc.text.bind(doc);
  (doc as unknown as { text: unknown }).text = (t: string, x: number, y: number, o?: unknown) => {
    poses.push({ t, x, y, style: doc.getFont().fontStyle });
    return orig(t, x, y, o as never);
  };
  return { doc, poses };
}

// jsdom n'a pas Blob.arrayBuffer : lecture par FileReader.
const lirePdf = (b: Blob) => new Promise<string>((ok, ko) => {
  const r = new FileReader();
  r.onload = () => ok(new TextDecoder("latin1").decode(r.result as ArrayBuffer));
  r.onerror = () => ko(r.error);
  r.readAsArrayBuffer(b);
});

describe("textes des documents : référentiel", () => {
  it("36 emplacements, les mêmes clés que le serveur (TexteDocumentService.CLES)", () => {
    expect(DEFINITIONS_TEXTES).toHaveLength(36);
    expect(new Set(DEFINITIONS_TEXTES.map((d) => d.cle)).size).toBe(36);
    for (const d of DEFINITIONS_TEXTES) {
      expect(d.cle).toMatch(/^(entete|adoption|certificat|utilisation_douane|utilisation_tva)\.[a-z_]+$/);
      expect(d.cle.startsWith(`${d.document}.`)).toBe(true);
      // Le texte d'origine n'utilise que des valeurs que son emplacement sait remplir.
      expect(variablesInconnues(d.cle, d.defaut)).toEqual([]);
    }
  });

  it("un texte réécrit remplace l'origine ; vide ou absent, l'origine revient", () => {
    const tx = textesDepuis({ "adoption.titre": "LETTRE DE DÉCISION", "certificat.titre": "  " });
    expect(tx.texte("adoption.titre")).toBe("LETTRE DE DÉCISION");
    expect(tx.texte("certificat.titre")).toBe(TEXTES_ORIGINE.texte("certificat.titre"));
    expect(tx.texte("utilisation_tva.titre")).toBe("UTILISATION DU CREDIT D'IMPOTS");
    expect(() => tx.texte("adoption.inconnu")).toThrow();
  });

  it("le signataire se découpe à ses retours à la ligne", () => {
    expect(TEXTES_ORIGINE.lignes("utilisation_tva.signataire")).toEqual([
      "Le Président de la Commission Fiscale", "auprès du Ministre des Finances", "NOM et SIGNATURE",
    ]);
  });

  it("signale une valeur que l'emplacement ne sait pas remplir", () => {
    expect(variablesInconnues("certificat.lieu_date", "À {ville}, le {date}")).toEqual(["ville"]);
    expect(variablesInconnues("adoption.titre", "LETTRE {reference}")).toEqual(["reference"]);
  });
});

describe("textes des documents : écriture dans le PDF", () => {
  it("remplace les valeurs, les met en gras, et revient à la ligne dans la largeur", () => {
    const { doc, poses } = docEspion();
    const largeur = 200;
    const fin = ecrireModele(doc, "Déduire du crédit {credit}, ouvert au profit de {entreprise} pour le marché {marche}.",
      { credit: "CI-12/2026", entreprise: "SOCIÉTÉ ALPHA", marche: "M-1" },
      { x: 40, y: 100, largeur, interligne: 12, valeursEnGras: true });

    const texte = poses.map((p) => p.t).join(" ");
    expect(texte).toContain("CI-12/2026");
    expect(texte).toContain("ALPHA");
    expect(texte).not.toContain("{");
    // La valeur en gras, la ponctuation collée garde le style du texte.
    expect(poses.find((p) => p.t === "CI-12/2026")?.style).toBe("bold");
    expect(poses.find((p) => p.t === ",")?.style).toBe("normal");
    expect(poses.find((p) => p.t === "Déduire")?.style).toBe("normal");
    for (const p of poses) expect(p.x + doc.getTextWidth(p.t)).toBeLessThanOrEqual(40 + largeur + 0.5);
    const lignes = new Set(poses.map((p) => p.y));
    expect(lignes.size).toBeGreaterThan(1);
    expect(fin).toBe(100 + lignes.size * 12);
    expect(hauteurModele(doc, "Déduire du crédit {credit}, ouvert au profit de {entreprise} pour le marché {marche}.",
      { credit: "CI-12/2026", entreprise: "SOCIÉTÉ ALPHA", marche: "M-1" },
      { x: 40, y: 0, largeur, interligne: 12 })).toBe(lignes.size * 12);
  });

  it("une ligne vide sépare deux paragraphes ; une valeur inconnue reste écrite telle quelle", () => {
    const { doc, poses } = docEspion();
    const fin = ecrireModele(doc, "Premier.\n\nSecond {ville}.", {}, { x: 0, y: 50, largeur: 400, interligne: 10, ecartParagraphe: 4 });
    expect(poses.map((p) => p.t)).toEqual(["Premier.", "Second", "{ville}."]);
    expect(poses[2].x).toBeGreaterThan(poses[1].x);
    expect(poses[1].y).toBe(50 + 10 + 4);
    expect(fin).toBe(50 + 10 + 4 + 10);
  });

  it("un champ vide d'un formulaire laisse des pointillés à remplir à la main", () => {
    const { doc, poses } = docEspion();
    const traits: number[][] = [];
    const line = doc.line.bind(doc);
    (doc as unknown as { line: unknown }).line = (x1: number, y1: number, x2: number, y2: number) => {
      traits.push([x1, y1, x2, y2]);
      return line(x1, y1, x2, y2);
    };
    ecrireModele(doc, "Marché N° {marche} du {date_marche}", { marche: "", date_marche: "01/02/2026" },
      { x: 0, y: 50, largeur: 400, interligne: 10, pointilles: true, blanc: 70 });
    expect(poses.map((p) => p.t)).toEqual(["Marché", "N°", "du", "01/02/2026"]);
    // Un trait pour le champ vide (70 de long), un sous la date.
    expect(traits).toHaveLength(2);
    expect(traits[0][2] - traits[0][0]).toBeCloseTo(70);
  });
});

describe("textes des documents : aperçu des quatre documents", () => {
  it.each(["adoption", "certificat", "utilisation_douane", "utilisation_tva"] as const)(
    "%s : le texte réécrit et la valeur du dossier y figurent, avec le filigrane",
    async (document) => {
      const decision = `${document}.titre`;
      const tx = textesDepuis({
        [decision]: "TITREPERSONNALISE",
        "entete.ministere": "MINISTEREPERSONNALISE",
      });
      const pdf = await lirePdf(await genererApercu(document, tx));
      expect(pdf).toContain("TITREPERSONNALISE");
      expect(pdf).toContain("MINISTEREPERSONNALISE");
      expect(pdf).not.toContain("MINISTÈRE DES FINANCES");
      expect(pdf).toContain("SANS VALEUR");
    },
  );

  it("adoption : la décision réécrite reçoit la référence du dossier", async () => {
    const tx = textesDepuis({ "adoption.decision": "Demande {reference} ADOPTEE par la Commission." });
    const pdf = await lirePdf(await genererApercu("adoption", tx));
    expect(pdf).toContain("DC-0000-01-2026");
    expect(pdf).toContain("ADOPTEE");
    expect(pdf).not.toContain("servir et valoir");
  });
});
