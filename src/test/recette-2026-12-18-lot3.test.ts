import { describe, it, expect } from "vitest";
import { previewSoldesApresAvenant, type AvenantRecapForm } from "@/lib/avenants";
import { ajustementAnnexePresident } from "@/lib/utilisationCircuit";
import type { CertificatCreditDto, UtilisationCreditDto } from "@/lib/api";

// Recette du 18/12/2026 : derniers points (R28, R09).

const recap = (over: Partial<AvenantRecapForm>): AvenantRecapForm =>
  ({ a: "", b: "", c: "", d: "", f: "", g: "", montantCordon: "", montantTVAInterieure: "", ...over }) as AvenantRecapForm;

describe("R28 — aperçu « Appliquer l'avenant »", () => {
  it("enveloppe remplie, consommé = enveloppe − solde, nouvelle enveloppe indiquée", () => {
    const [cordon] = previewSoldesApresAvenant(
      { montantCordon: 1000, soldeCordon: 300 } as CertificatCreditDto,
      recap({ montantCordon: "1200" }),
    );
    expect(cordon).toMatchObject({ enveloppe: 1000, nouvelleEnveloppe: 1200, consomme: 700, soldeAvant: 300, soldeApres: 500, insuffisant: false });
  });

  it("jamais de consommé négatif (solde supérieur à l'enveloppe)", () => {
    const [cordon] = previewSoldesApresAvenant(
      { montantCordon: 1000, soldeCordon: 1500 } as CertificatCreditDto,
      recap({ montantCordon: "800" }),
    );
    expect(cordon.consomme).toBe(0);
    expect(cordon.soldeApres).toBe(800);
  });

  it("nouvelle enveloppe inférieure au consommé : insuffisant", () => {
    const [cordon] = previewSoldesApresAvenant(
      { montantCordon: 1000, soldeCordon: 100 } as CertificatCreditDto,
      recap({ montantCordon: "500" }),
    );
    expect(cordon.insuffisant).toBe(true);
  });
});

describe("R09 — annexe du certificat après réduction du Président", () => {
  const lignes = [
    { id: 1, code: "DD", valeur: 600, affectation: "AU_CI" },
    { id: 2, code: "TVA", valeur: 400, affectation: "AU_CI" },
    { id: 3, code: "RS", valeur: 50, affectation: "A_PAYER" },
  ] as unknown as UtilisationCreditDto["lignes"];

  it("ligne d'ajustement ramenant le total pris en charge au montant corrigé", () => {
    expect(ajustementAnnexePresident({ montantImputeAvantModification: 1000, totalPrisEnCharge: 850, lignes }))
      .toEqual({ ajustement: -150, totalCorrige: 850 });
  });

  it("aucun ajustement sans correction du Président ou sans écart", () => {
    expect(ajustementAnnexePresident({ montantImputeAvantModification: null, totalPrisEnCharge: 850, lignes })).toBeNull();
    expect(ajustementAnnexePresident({ montantImputeAvantModification: 1000, totalPrisEnCharge: 1000, lignes })).toBeNull();
  });
});
