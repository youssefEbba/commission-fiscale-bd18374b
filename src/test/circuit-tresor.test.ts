import { describe, it, expect } from "vitest";

import i18n from "@/i18n";
import {
  carteCertificatVisible, chequeAttendu, estCircuitTresor, etapeSuivante, isUtilisationCloturable,
  attenteValidationDgd, peutCorrigerDgd, peutDemanderCorrectionDgd, peutEnvoyerTresor,
  peutSaisirQuittancesTresor, peutTransmettrePresident, peutValiderLiquidationTresor, type CircuitUtilisation,
} from "@/lib/utilisationCircuit";
import { isUtilisationAControler } from "@/lib/utilisationQueues";
import type { UtilisationCreditDto } from "@/lib/api";

// Circuit « Trésor » (notes du client, décembre 2026) : la DGTCP instruit seule, la Douane ne
// corrige que sur demande, le Président signe ; les dossiers déjà déposés gardent l'ancien circuit.
const D = (statut: string, over: Partial<CircuitUtilisation> = {}) =>
  ({ type: "DOUANIER", statut, circuitTresor: true, ...over }) as CircuitUtilisation;
const T = (statut: string, over: Partial<CircuitUtilisation> = {}) =>
  ({ type: "TVA_INTERIEURE", statut, circuitTresor: true, ...over }) as CircuitUtilisation;

describe("circuit Trésor : utilisation en douane", () => {
  it("la Douane valide le bulletin, puis la DGTCP peut demander une correction et valide la liquidation", () => {
    expect(estCircuitTresor(D("DEMANDEE"))).toBe(true);
    expect(estCircuitTresor(D("DEMANDEE", { circuitTresor: undefined }))).toBe(false);
    expect(attenteValidationDgd(D("DEMANDEE"))).toBe(true);
    expect(attenteValidationDgd(D("DEMANDEE", { circuitTresor: false }))).toBe(false);
    expect(peutDemanderCorrectionDgd(D("EN_VERIFICATION"))).toBe(true);
    expect(peutValiderLiquidationTresor(D("EN_VERIFICATION"))).toBe(true);
    expect(peutValiderLiquidationTresor(D("EN_CORRECTION_DGD"))).toBe(false);
    expect(peutCorrigerDgd(D("EN_CORRECTION_DGD"))).toBe(true);
    expect(peutCorrigerDgd(D("EN_VERIFICATION"))).toBe(false);
  });

  it("le chèque n'est attendu que s'il reste une part à payer", () => {
    expect(chequeAttendu(D("VISE", { totalAPayer: 0 }))).toBe(false);
    expect(chequeAttendu(D("VISE", { totalAPayer: 100 }))).toBe(true);
    expect(chequeAttendu(D("VISE", { circuitTresor: false, totalAPayer: 0 }))).toBe(true);
    expect(peutSaisirQuittancesTresor(D("VISE", { totalAPayer: 0 }))).toBe(true);
    expect(peutSaisirQuittancesTresor(D("VISE", { totalAPayer: 100 }))).toBe(false);
    expect(peutSaisirQuittancesTresor(D("CHEQUE_SAISI", { totalAPayer: 100 }))).toBe(true);
    expect(peutEnvoyerTresor(D("CHEQUE_SAISI"))).toBe(false);
    expect(peutEnvoyerTresor(D("CHEQUE_SAISI", { circuitTresor: false }))).toBe(true);
  });

  it("la transmission reste possible avec un numéro déjà réservé", () => {
    const liquidee = D("LIQUIDEE", { creditDebite: true, numeroCertificatUtilisation: "CU-1" });
    expect(peutTransmettrePresident(liquidee)).toBe(true);
    expect(carteCertificatVisible(liquidee)).toBe(false);
    expect(isUtilisationCloturable(liquidee)).toBe(false);
    expect(peutTransmettrePresident({ ...liquidee, circuitTresor: false })).toBe(false);
  });

  it("la file « à contrôler » de la DGTCP reçoit la douane du circuit Trésor une fois le bulletin validé", () => {
    const u = (over: Partial<UtilisationCreditDto>) => ({ type: "DOUANIER", statut: "DEMANDEE", ...over }) as UtilisationCreditDto;
    expect(isUtilisationAControler(u({ circuitTresor: true }))).toBe(false);
    expect(isUtilisationAControler(u({ circuitTresor: true, statut: "EN_VERIFICATION" }))).toBe(true);
    expect(isUtilisationAControler(u({ circuitTresor: false }))).toBe(false);
    expect(isUtilisationAControler(u({ circuitTresor: false, statut: "EN_VERIFICATION" }))).toBe(false);
  });
});

describe("circuit Trésor : prochaine étape", () => {
  it("annonce chaque étape du Trésor, et les libellés existent en français et en arabe", () => {
    const cles = [
      etapeSuivante(D("DEMANDEE")),
      etapeSuivante(D("EN_VERIFICATION")),
      etapeSuivante(D("EN_CORRECTION_DGD")),
      etapeSuivante(D("VISE", { totalAPayer: 0 })),
      etapeSuivante(D("CHEQUE_SAISI")),
      etapeSuivante(D("LIQUIDEE", { creditDebite: true })),
      etapeSuivante(D("TRANSMISE_AU_PRESIDENT", { creditDebite: true })),
      etapeSuivante(T("EN_VERIFICATION")),
      etapeSuivante(T("VALIDEE")),
      etapeSuivante(T("APUREE", { creditDebite: true })),
    ];
    expect(cles).toEqual([
      "tresor_attente_validation_dgd",
      "tresor_attente_validation_liquidation",
      "tresor_attente_correction_dgd",
      "tresor_attente_quittances",
      "tresor_attente_quittances",
      "tresor_attente_generation_certificat",
      "tresor_attente_signature",
      "tresor_attente_validation_tva",
      "tresor_attente_visa_dgi",
      "tresor_attente_generation_certificat",
    ]);
    expect(etapeSuivante(T("VISE"))).toBe("tresor_attente_quittance_dgi");
    expect(etapeSuivante(T("DEMANDEE"))).toBe("tresor_attente_prise_en_charge");
    expect(etapeSuivante(D("VISE", { totalAPayer: 100 }))).toBe("tresor_attente_cheque");
    expect(i18n.exists("utilisations:next_step.tresor_attente_cheque", { lng: "ar" })).toBe(true);
    expect(i18n.exists("utilisations:statut.vise_tresor", { lng: "ar" })).toBe(true);
    for (const lng of ["fr", "ar"]) {
      for (const cle of cles) {
        expect(i18n.exists(`utilisations:next_step.${cle}`, { lng }), `${lng} : next_step.${cle}`).toBe(true);
      }
      expect(i18n.exists("enums:statut_utilisation.EN_CORRECTION_DGD", { lng })).toBe(true);
    }
  });

  it("un dossier de l'ancien circuit garde ses étapes", () => {
    expect(etapeSuivante(D("CHEQUE_SAISI", { circuitTresor: false }))).toBe("attente_envoi_tresor_cheque");
    expect(etapeSuivante(T("VALIDEE", { circuitTresor: false }))).toBe("attente_quittance_dgi_validee");
  });
});
