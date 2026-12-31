import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", async (orig) => ({ ...(await orig<typeof import("@/lib/api/client")>()), apiFetch: fetchMock }));

import i18n from "@/i18n";
import { tUtilisationStatutContextualise } from "@/i18n/enums";
import { utilisationCreditApi, type UtilisationCreditDto } from "@/lib/api";
import {
  acteurValidationDgd, acteurVisaDgi, attenteValidationDgd, attenteVisaDgi, corpsEtapeDirection, etapeSuivante,
  mentionsEtapesDirections, motifEtapeValide, peutDeposerQuittanceDgi, rejetTempAutorise,
  type EtapesDirectionsSource,
} from "@/lib/utilisationCircuit";
import { isUtilisationAControler, isUtilisationAValiderDgd, isUtilisationAViserDgi } from "@/lib/utilisationQueues";
import { correctionAncienOrdreDgi, firstVisaRoleCorrection, requiredPreVisaDocCorrection, requiredVisasCorrection } from "@/lib/visas";
import { peutTraiterReclamation } from "@/lib/reclamations";
import { avenantActions } from "@/lib/avenants";
import { EtapeDirectionDialog } from "@/components/utilisations/EtapeDirectionDialog";

// Note de service SGCI du 23/12/2026 : étape Douane (bulletin) et étape DGI (visa TVA) dans le
// circuit « Trésor », DGD toujours première sur la correction, réclamation à la DGTCP seule,
// avenant rejeté par le Président seul. L'ancien circuit (circuitTresor=false) ne change pas.

const D = (statut: string, over: Partial<EtapesDirectionsSource> = {}) =>
  ({ type: "DOUANIER", statut, circuitTresor: true, ...over }) as EtapesDirectionsSource;
const T = (statut: string, over: Partial<EtapesDirectionsSource> = {}) =>
  ({ type: "TVA_INTERIEURE", statut, circuitTresor: true, ...over }) as EtapesDirectionsSource;
const perms = (...p: string[]) => (x: string) => p.includes(x);

beforeEach(() => {
  fetchMock.mockReset();
  void i18n.changeLanguage("fr");
});

describe("1) douane : la DGD valide le bulletin avant le Trésor", () => {
  it("DEMANDEE et A_RECONTROLER attendent la Douane, pas la DGTCP", () => {
    expect(attenteValidationDgd(D("DEMANDEE"))).toBe(true);
    expect(attenteValidationDgd(D("A_RECONTROLER"))).toBe(true);
    expect(attenteValidationDgd(D("EN_VERIFICATION"))).toBe(false);
    expect(attenteValidationDgd(D("DEMANDEE", { circuitTresor: false }))).toBe(false);
    expect(attenteValidationDgd(T("DEMANDEE"))).toBe(false);
  });

  it("« Valider le bulletin » : DGD avec sa permission, ou ADMIN_SI en suppléance", () => {
    const dgd = perms("utilisation.douane.dgd.quittance.visa");
    expect(acteurValidationDgd("DGD", dgd, D("DEMANDEE"))).toBe("direction");
    expect(acteurValidationDgd("DGD", perms(), D("DEMANDEE"))).toBeNull();
    expect(acteurValidationDgd("ADMIN_SI", perms("utilisation.admin_override"), D("A_RECONTROLER"))).toBe("admin");
    expect(acteurValidationDgd("DGTCP", perms("utilisation.douane.dgd.quittance.visa"), D("DEMANDEE"))).toBeNull();
    expect(acteurValidationDgd("DGD", dgd, D("EN_VERIFICATION"))).toBeNull();
    expect(acteurValidationDgd("DGD", dgd, D("DEMANDEE", { circuitTresor: false }))).toBeNull();
  });

  it("rejet temporaire : la DGD seule pendant son attente, la DGTCP ensuite ; ancien circuit inchangé", () => {
    expect(rejetTempAutorise("DGD", D("DEMANDEE"))).toBe(true);
    expect(rejetTempAutorise("DGD", D("A_RECONTROLER"))).toBe(true);
    expect(rejetTempAutorise("DGTCP", D("DEMANDEE"))).toBe(false);
    expect(rejetTempAutorise("DGTCP", D("EN_VERIFICATION"))).toBe(true);
    expect(rejetTempAutorise("DGD", D("EN_VERIFICATION"))).toBe(false);
    expect(rejetTempAutorise("DGD", D("DEMANDEE", { circuitTresor: false }))).toBe(true);
    expect(rejetTempAutorise("DGTCP", D("DEMANDEE", { circuitTresor: false }))).toBe(true);
  });

  it("files : « À valider » pour la DGD, la DGTCP ne reçoit le dossier qu'en vérification", () => {
    const u = (statut: string, circuitTresor = true) => ({ type: "DOUANIER", statut, circuitTresor });
    expect(isUtilisationAValiderDgd(u("DEMANDEE"))).toBe(true);
    expect(isUtilisationAValiderDgd(u("A_RECONTROLER"))).toBe(true);
    expect(isUtilisationAValiderDgd(u("DEMANDEE", false))).toBe(false);
    expect(isUtilisationAControler(u("DEMANDEE"))).toBe(false);
    expect(isUtilisationAControler(u("EN_VERIFICATION"))).toBe(true);
    expect(etapeSuivante(D("A_RECONTROLER"))).toBe("tresor_attente_validation_dgd");
  });

  it("échéance pendant l'attente, puis validation par la Douane ou automatique", () => {
    expect(mentionsEtapesDirections(D("DEMANDEE", { dateLimiteValidationDgd: "2026-12-28T10:00:00" })))
      .toEqual([{ cle: "echeance_dgd", date: "2026-12-28T10:00:00" }]);
    expect(mentionsEtapesDirections(D("DEMANDEE"))).toEqual([]);
    expect(mentionsEtapesDirections(D("EN_VERIFICATION", { dateValidationDgd: "2026-12-27T09:00:00", validationDgdPar: "Agent DGD" })))
      .toEqual([{ cle: "validee_dgd", date: "2026-12-27T09:00:00", par: "Agent DGD" }]);
    expect(mentionsEtapesDirections(D("EN_VERIFICATION", { dateValidationDgd: "2026-12-27T09:00:00", validationDgdAutomatique: true, validationDgdPar: "système" })))
      .toEqual([{ cle: "validee_dgd_auto", date: "2026-12-27T09:00:00" }]);
    // Après un rejet résolu : nouvelle attente, seule l'échéance s'affiche.
    expect(mentionsEtapesDirections(D("A_RECONTROLER", { dateLimiteValidationDgd: "2026-12-30T10:00:00", dateValidationDgd: "2026-12-27T09:00:00" })))
      .toEqual([{ cle: "echeance_dgd", date: "2026-12-30T10:00:00" }]);
    expect(mentionsEtapesDirections(D("EN_VERIFICATION", { circuitTresor: false, dateValidationDgd: "2026-12-27T09:00:00" }))).toEqual([]);
  });

  it("POST /validation-dgd, motif seulement s'il est saisi", async () => {
    fetchMock.mockResolvedValue({ id: 5, statut: "EN_VERIFICATION" });
    await utilisationCreditApi.validerBulletinDgd(5, corpsEtapeDirection("  "));
    expect(fetchMock).toHaveBeenLastCalledWith("/utilisations-credit/5/validation-dgd", { method: "POST", body: {} });
    await utilisationCreditApi.validerBulletinDgd(5, corpsEtapeDirection(" Douane absente "));
    expect(fetchMock).toHaveBeenLastCalledWith("/utilisations-credit/5/validation-dgd", { method: "POST", body: { motif: "Douane absente" } });
  });
});

describe("2) TVA intérieure : visa de la DGI avant la quittance", () => {
  it("VALIDEE attend la DGI ; la DGTCP saisit la quittance à VISE seulement", () => {
    expect(attenteVisaDgi(T("VALIDEE"))).toBe(true);
    expect(attenteVisaDgi(T("VALIDEE", { circuitTresor: false }))).toBe(false);
    expect(peutDeposerQuittanceDgi(T("VALIDEE"))).toBe(false);
    expect(peutDeposerQuittanceDgi(T("VISE"))).toBe(true);
    expect(peutDeposerQuittanceDgi(T("QUITTANCE_DGI_ENREGISTREE"))).toBe(true);
    expect(peutDeposerQuittanceDgi(T("VALIDEE", { circuitTresor: false }))).toBe(true);
    expect(etapeSuivante(T("VALIDEE"))).toBe("tresor_attente_visa_dgi");
    expect(etapeSuivante(T("VISE"))).toBe("tresor_attente_quittance_dgi");
  });

  it("« Viser la liquidation » : DGI avec sa permission, ou ADMIN_SI ; rejet temporaire de la DGI à VALIDEE", () => {
    expect(acteurVisaDgi("DGI", perms("utilisation.interieur.dgi.decision"), T("VALIDEE"))).toBe("direction");
    expect(acteurVisaDgi("ADMIN_SI", perms("utilisation.admin_override"), T("VALIDEE"))).toBe("admin");
    expect(acteurVisaDgi("DGI", perms("utilisation.interieur.dgi.decision"), T("VISE"))).toBeNull();
    expect(acteurVisaDgi("DGTCP", perms("utilisation.interieur.dgi.decision"), T("VALIDEE"))).toBeNull();
    expect(rejetTempAutorise("DGI", T("VALIDEE"))).toBe(true);
    expect(rejetTempAutorise("DGI", T("VISE"))).toBe(false);
    expect(isUtilisationAViserDgi({ type: "TVA_INTERIEURE", statut: "VALIDEE", circuitTresor: true })).toBe(true);
    expect(isUtilisationAViserDgi({ type: "TVA_INTERIEURE", statut: "VALIDEE", circuitTresor: false })).toBe(false);
  });

  it("visa affiché, et libellé « Visée par la DGI » propre à la TVA", () => {
    expect(mentionsEtapesDirections(T("VISE", { dateVisaDgi: "2026-12-27T11:00:00", visaDgiPar: "Agent DGI" })))
      .toEqual([{ cle: "visee_dgi", date: "2026-12-27T11:00:00", par: "Agent DGI" }]);
    expect(tUtilisationStatutContextualise("VISE", { circuitTresor: true, type: "TVA_INTERIEURE" })).toBe("Visée par la DGI");
    expect(tUtilisationStatutContextualise("VISE", { circuitTresor: true, type: "DOUANIER" })).toBe("Liquidation validée");
  });

  it("POST /visa-dgi", async () => {
    fetchMock.mockResolvedValue({ id: 9, statut: "VISE" });
    await utilisationCreditApi.viserLiquidationDgi(9, { motif: "Suppléance" });
    expect(fetchMock).toHaveBeenLastCalledWith("/utilisations-credit/9/visa-dgi", { method: "POST", body: { motif: "Suppléance" } });
  });

  it("libellés présents en français et en arabe", () => {
    const cles = [
      "next_step.tresor_attente_validation_dgd", "next_step.tresor_attente_visa_dgi", "statut.vise_dgi",
      "etapes_directions.validation_dgd.bouton", "etapes_directions.visa_dgi.bouton", "etapes_directions.file_dgd",
      "etapes_directions.file_dgi", "etapes_directions.mentions.echeance_dgd", "etapes_directions.mentions.validee_dgd",
      "etapes_directions.mentions.validee_dgd_sans_auteur", "etapes_directions.mentions.validee_dgd_auto",
      "etapes_directions.mentions.visee_dgi", "etapes_directions.mentions.visee_dgi_sans_auteur",
    ];
    for (const lng of ["fr", "ar"]) for (const c of cles) expect(i18n.exists(`utilisations:${c}`, { lng }), `${lng} ${c}`).toBe(true);
  });
});

describe("fenêtre de l'étape : motif facultatif, obligatoire en suppléance", () => {
  const u = { id: 5, reference: "UT 1/52/2026", type: "DOUANIER", statut: "DEMANDEE", circuitTresor: true } as unknown as UtilisationCreditDto;

  it("la Douane valide sans motif", async () => {
    expect(motifEtapeValide("direction", "")).toBe(true);
    fetchMock.mockResolvedValue({ ...u, statut: "EN_VERIFICATION" });
    const onDone = vi.fn();
    render(<EtapeDirectionDialog etape="validation_dgd" acteur="direction" utilisation={u} onClose={() => {}} onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: "Valider le bulletin" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith("/utilisations-credit/5/validation-dgd", { method: "POST", body: {} });
  });

  it("l'administrateur doit saisir un motif", () => {
    expect(motifEtapeValide("admin", "  ")).toBe(false);
    render(<EtapeDirectionDialog etape="validation_dgd" acteur="admin" utilisation={u} onClose={() => {}} onDone={() => {}} />);
    const bouton = screen.getByRole("button", { name: "Valider le bulletin" });
    expect(bouton).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Motif/), { target: { value: "Douane injoignable" } });
    expect(bouton).toBeEnabled();
  });
});

describe("3) correction : la DGD vise toujours en premier", () => {
  it("crédit intérieur seul : DGD d'abord, offre fiscale corrigée à la DGD, rien pour la DGI", () => {
    const credits = { creditExterieur: 0, creditInterieur: 500 };
    expect(firstVisaRoleCorrection(credits)).toBe("DGD");
    expect(requiredVisasCorrection(credits)).toEqual(["DGD", "DGI", "DGB", "DGTCP"]);
    expect(requiredPreVisaDocCorrection("DGD", credits)).toBe("OFFRE_FISCALE_CORRIGEE");
    expect(requiredPreVisaDocCorrection("DGI", credits)).toBeNull();
    expect(firstVisaRoleCorrection({})).toBe("DGD");
  });

  it("exception : la DGI a déjà visé avec un crédit intérieur retenu, l'ancienne règle demeure", () => {
    const credits = { creditExterieur: 0, creditInterieur: 500 };
    const decisions = [{ role: "DGI", decision: "VISA", creditInterieurRetenu: 500 }];
    expect(correctionAncienOrdreDgi(decisions)).toBe(true);
    expect(correctionAncienOrdreDgi([{ role: "DGI", decision: "VISA", creditInterieurRetenu: null }])).toBe(false);
    expect(firstVisaRoleCorrection(credits, decisions)).toBe("DGI");
    expect(requiredVisasCorrection(credits, decisions)).toEqual(["DGI", "DGD", "DGB", "DGTCP"]);
    expect(requiredPreVisaDocCorrection("DGI", credits, decisions)).toBe("CREDIT_INTERIEUR");
    expect(requiredPreVisaDocCorrection("DGD", credits, decisions)).toBeNull();
  });
});

describe("4) réclamation : la DGTCP seule", () => {
  it("le Président n'a plus de bouton", () => {
    const has = (role: string) => (roles: string[]) => roles.includes(role);
    expect(peutTraiterReclamation(has("DGTCP"))).toBe(true);
    expect(peutTraiterReclamation(has("PRESIDENT"))).toBe(false);
  });
});

describe("5) avenant : rejet par le Président seul, en cours de traitement", () => {
  it("la DGTCP prend en charge sans rejeter ; Président ou administrateur rejettent ensuite", () => {
    const dgtcp = perms("modification.dgtcp.analyze");
    expect(avenantActions({ statut: "DEPOSE" }, dgtcp)).toMatchObject({ priseEnCharge: "direct", rejet: null });
    expect(avenantActions({ statut: "EN_COURS_TRAITEMENT" }, dgtcp).rejet).toBeNull();
    expect(avenantActions({ statut: "EN_COURS_TRAITEMENT" }, perms("modification.president.reject")).rejet).toBe("direct");
    expect(avenantActions({ statut: "EN_COURS_TRAITEMENT" }, perms("modification.admin_override")).rejet).toBe("admin");
    expect(avenantActions({ statut: "ADOPTE" }, perms("modification.president.reject")).rejet).toBeNull();
  });
});
