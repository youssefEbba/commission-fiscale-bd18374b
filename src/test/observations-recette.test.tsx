import { describe, it, expect, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import i18n from "@/i18n";
import { montantQuittanceDgiInitial } from "@/lib/utilisationCircuit";
import { VALEUR_TAXE_VIDE, lignesTaxesPourEnvoi } from "@/lib/lignesTaxes";
import { erreurMontants, montantsDepuis, montantsPayload, saisirMontant, type MontantsContrat } from "@/lib/montantsContrat";
import { MontantsContratFields } from "@/components/common/MontantsContratFields";
import { visasAttendusAvantTresor } from "@/lib/visas";

// Observations de l'équipe de test (points 1 à 5).

describe("1. Quittance DGI : montant prérempli", () => {
  it("première saisie = TVA de la demande, sinon montant ; quittance existante conservée", () => {
    expect(montantQuittanceDgiInitial({ montantTVAInterieure: 18000, montant: 20000 })).toBe("18000");
    expect(montantQuittanceDgiInitial({ montantTVAInterieure: undefined, montant: 20000 })).toBe("20000");
    expect(montantQuittanceDgiInitial({ montantTVAInterieure: 18000, montant: 20000, quittanceDgi: { montant: 17500 } })).toBe("17500");
    expect(montantQuittanceDgiInitial({ montantTVAInterieure: undefined, montant: undefined })).toBe("");
  });
});

describe("2. Montant du crédit d'impôt : HT + crédit = TTC", () => {
  const vide = montantsDepuis();

  it("deux montants saisis remplissent le troisième", () => {
    let s = saisirMontant(vide, "ht", 1000);
    s = saisirMontant(s, "credit", 180);
    expect(s.ttc).toBe(1180);
    s = saisirMontant(montantsDepuis(), "ttc", 1180);
    s = saisirMontant(s, "ht", 1000);
    expect(s.credit).toBe(180);
    s = saisirMontant(montantsDepuis(), "ttc", 1180.5);
    s = saisirMontant(s, "credit", 180.25);
    expect(s.ht).toBe(1000.25);
  });

  it("un montant effacé vide le montant calculé", () => {
    let s = saisirMontant(saisirMontant(vide, "ht", 1000), "credit", 180);
    s = saisirMontant(s, "credit", null);
    expect(s.ttc).toBeUndefined();
  });

  it("trois montants saisis et discordants : erreur ; TTC < HT : erreur", () => {
    let s = saisirMontant(saisirMontant(vide, "ht", 1000), "credit", 180);
    expect(erreurMontants(s)).toBeNull();
    s = saisirMontant(s, "ttc", 1200);
    expect(erreurMontants(s)).toBe("discordant");
    expect(erreurMontants(saisirMontant(saisirMontant(vide, "ht", 1000), "ttc", 900))).toBe("ttc_inferieur");
  });

  it("marché existant : HT et TTC tenus pour saisis, le crédit suit le HT", () => {
    let s = montantsDepuis({ montantContratHt: 1000, montantContratTtc: 1180, montantCreditImpot: 180 });
    s = saisirMontant(s, "ht", 1100);
    expect(s.credit).toBe(80);
    expect(montantsPayload(s)).toEqual({ montantContratHt: 1100, montantCreditImpot: 80, montantContratTtc: 1180 });
    expect(montantsPayload(montantsDepuis())).toEqual({});
  });

  it("champs : calcul en direct et message d'erreur", async () => {
    await i18n.changeLanguage("fr");
    function H() {
      const [v, setV] = useState<MontantsContrat>(montantsDepuis());
      return <MontantsContratFields idPrefix="m" value={v} onChange={setV} htRequired />;
    }
    render(<H />);
    fireEvent.change(screen.getByLabelText("Montant HT *"), { target: { value: "1000" } });
    fireEvent.change(screen.getByLabelText("Montant du crédit d'impôt"), { target: { value: "180" } });
    expect((screen.getByLabelText("Montant TTC") as HTMLInputElement).value).toBe("1180");
    fireEvent.change(screen.getByLabelText("Montant TTC"), { target: { value: "1200" } });
    expect(screen.getByRole("alert")).toHaveTextContent("doit être égal au montant TTC");
  });
});

describe("4. Lignes de droits et taxes", () => {
  beforeEach(async () => { await i18n.changeLanguage("fr"); });
  it("vides au départ, à 0 à l'envoi", () => {
    expect(VALEUR_TAXE_VIDE).toBeUndefined();
    const out = lignesTaxesPourEnvoi([{ codeTaxe: "DD", valeurTaxe: VALEUR_TAXE_VIDE }, { codeTaxe: "TVA", valeurTaxe: 1250.5 }, { codeTaxe: "RS", valeurTaxe: "" as unknown as number }]);
    expect(out.map((l) => l.valeurTaxe)).toEqual([0, 1250.5, 0]);
  });
});

describe("5. Le Trésor vise en dernier, avant le Président", () => {
  it("d'après GET /visas : membres requis non visés, hors Trésor et Président", () => {
    const visas = [
      { role: "DGD", requis: true, pose: true },
      { role: "DGI", requis: true, pose: false },
      { role: "DGB", requis: true, pose: false },
      { role: "DGTCP", requis: true, pose: false },
      { role: "PRESIDENT", requis: true, pose: false },
    ];
    expect(visasAttendusAvantTresor(visas, [])).toEqual(["DGI", "DGB"]);
    expect(visasAttendusAvantTresor(visas.map((v) => ({ ...v, pose: v.role !== "DGTCP" && v.role !== "PRESIDENT" })), [])).toEqual([]);
  });

  it("repli sur les décisions chargées quand /visas est illisible", () => {
    const decisions = [{ role: "DGD", decision: "VISA" }, { role: "DGI", decision: "VISA" }, { role: "DGB", decision: "REJET_TEMP" }];
    expect(visasAttendusAvantTresor(null, decisions)).toEqual(["DGB"]);
  });

  it("libellé fr/ar", async () => {
    await i18n.changeLanguage("fr");
    expect(i18n.t("demandes:detail.workflow.tresor_dernier", { roles: "DGI, DGB" })).toBe("Le Trésor vise en dernier : en attente du visa de DGI, DGB.");
    await i18n.changeLanguage("ar");
    expect(i18n.t("demandes:detail.workflow.tresor_dernier", { roles: "DGI" })).toContain("DGI");
    await i18n.changeLanguage("fr");
  });
});
