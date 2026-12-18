import { describe, it, expect } from "vitest";
import { miseEnPlaceDepotRequirements } from "@/lib/certificatEditability";
import { toGedPieceOptions } from "@/hooks/useGedPieces";
import { MOTIFS_PAR_OPERATION, type DocumentRequirementDto } from "@/lib/api";
import { peutDeposerAvenants } from "@/lib/avenants";

// Recette du 18/12/2026, lot 2 (anomalies moyennes et faibles).

describe("R05 / R46 — pièces du formulaire de mise en place", () => {
  it("écarte les pièces préparées par l'administration", () => {
    const reqs = [
      { codeDocument: "CONTRAT", deposableParLeDemandeur: true },
      { codeDocument: "CERTIFICAT_CREDIT_A_SIGNER", deposableParLeDemandeur: false },
      { codeDocument: "LETTRE" },
    ];
    expect(miseEnPlaceDepotRequirements(reqs).map((r) => r.codeDocument)).toEqual(["CONTRAT", "LETTRE"]);
  });
});

describe("R12 / R38 — pièces réclamables en rejet temporaire", () => {
  it("les options GED portent l'indication « déposable par le demandeur »", () => {
    const opts = toGedPieceOptions([
      { id: 1, codeDocument: "FACTURE", libelle: "Facture", deposableParLeDemandeur: true },
      { id: 2, codeDocument: "QUITTANCE_DGI", libelle: "Quittance", deposableParLeDemandeur: false },
    ] as unknown as DocumentRequirementDto[]);
    expect(opts.filter((o) => o.deposable).map((o) => o.code)).toEqual(["FACTURE"]);
  });
});

describe("R40 — motifs de clôture et d'annulation", () => {
  it("chaque opération a ses motifs ; renonciation et autre valent pour les deux", () => {
    expect(MOTIFS_PAR_OPERATION.CLOTURE).toEqual(["RECEPTION_DEFINITIVE", "SOLDE_ZERO", "EXPIRATION_VALIDITE", "RENONCIATION", "AUTRE"]);
    expect(MOTIFS_PAR_OPERATION.ANNULATION).toEqual(["ERREUR_MATERIELLE", "RESILIATION_MARCHE", "FRAUDE", "DECISION_JUSTICE", "RENONCIATION", "AUTRE"]);
    expect(MOTIFS_PAR_OPERATION.ANNULATION).not.toContain("SOLDE_ZERO");
  });
});

describe("R25 — dépôt d'avenant", () => {
  it("le droit de dépôt suffit, sauf pour qui valide les avenants (Président)", () => {
    const droits = (...p: string[]) => (x: string) => p.includes(x);
    expect(peutDeposerAvenants(droits("modification.submit"))).toBe(true);
    expect(peutDeposerAvenants(droits("modification.submit", "modification.president.validate"))).toBe(false);
    expect(peutDeposerAvenants(droits())).toBe(false);
  });
});
