import { describe, it, expect, vi, beforeEach } from "vitest";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", async (orig) => ({ ...(await orig<typeof import("@/lib/api/client")>()), apiFetch: fetchMock }));

import { marcheApi, utilisationCreditApi, ROLE_OPTIONS } from "@/lib/api";
import { conventionDecisions } from "@/lib/conventionEditability";
import { chequeInferieurAPayer, creditSousTraite, typePieceReponse } from "@/lib/recette1812";

// Recette du 18/12/2026, lot 1 (anomalies de priorité haute).

describe("R41 — annulation d'un marché", () => {
  beforeEach(() => fetchMock.mockReset().mockResolvedValue({}));
  it("POST /marches/{id}/annulation, sans corps", async () => {
    await marcheApi.annuler(4);
    expect(fetchMock).toHaveBeenCalledWith("/marches/4/annulation", { method: "POST" });
  });
});

describe("R43 — décisions sur une convention", () => {
  const droits = (...p: string[]) => (x: string) => p.includes(x);
  it("seulement EN_ATTENTE, chaque geste avec son droit", () => {
    expect(conventionDecisions({ statut: "EN_ATTENTE" }, droits("convention.validate", "convention.reject"))).toEqual({ valider: true, rejeter: true });
    expect(conventionDecisions({ statut: "EN_ATTENTE" }, droits("convention.validate"))).toEqual({ valider: true, rejeter: false });
    expect(conventionDecisions({ statut: "EN_ATTENTE" }, droits("convention.reject"))).toEqual({ valider: false, rejeter: true });
    expect(conventionDecisions({ statut: "VALIDE" } as never, droits("convention.validate", "convention.reject"))).toEqual({ valider: false, rejeter: false });
  });
});

describe("R23 — rejet définitif d'une utilisation", () => {
  beforeEach(() => fetchMock.mockReset().mockResolvedValue({}));
  it("le motif part encodé dans la requête", async () => {
    await utilisationCreditApi.updateStatut(7, "REJETEE", "Pièces falsifiées & incomplètes");
    expect(fetchMock).toHaveBeenCalledWith("/utilisations-credit/7/statut?statut=REJETEE&motif=Pi%C3%A8ces%20falsifi%C3%A9es%20%26%20incompl%C3%A8tes", { method: "PATCH" });
  });
  it("sans motif, les autres statuts restent inchangés", async () => {
    await utilisationCreditApi.updateStatut(7, "EN_VERIFICATION");
    expect(fetchMock).toHaveBeenCalledWith("/utilisations-credit/7/statut?statut=EN_VERIFICATION", { method: "PATCH" });
  });
});

describe("R07 — chèque certifié", () => {
  it("inférieur à la part à payer : bloqué ; égal ou supérieur : accepté", () => {
    expect(chequeInferieurAPayer("1000", 1500)).toBe(true);
    expect(chequeInferieurAPayer("1500", 1500)).toBe(false);
    expect(chequeInferieurAPayer("1499.999", 1500)).toBe(false);
    expect(chequeInferieurAPayer("2000", 1500)).toBe(false);
    expect(chequeInferieurAPayer("", 1500)).toBe(false);
    expect(chequeInferieurAPayer("10", null)).toBe(false);
  });
});

describe("R13 — type de la pièce jointe à une réponse", () => {
  it("une seule pièce demandée : déduite ; plusieurs : celle choisie parmi les demandées", () => {
    expect(typePieceReponse(["FACTURE"], "")).toBe("FACTURE");
    expect(typePieceReponse(["FACTURE", "DECLARATION_DOUANE"], "DECLARATION_DOUANE")).toBe("DECLARATION_DOUANE");
    expect(typePieceReponse(["FACTURE", "DECLARATION_DOUANE"], "")).toBeUndefined();
    expect(typePieceReponse(["FACTURE", "DECLARATION_DOUANE"], "AUTRE")).toBeUndefined();
    expect(typePieceReponse([], "FACTURE")).toBeUndefined();
  });
});

describe("R19 / R31 — sous-traitants", () => {
  it("crédit sous-traité : l'entreprise du crédit n'est pas celle de l'utilisateur", () => {
    expect(creditSousTraite({ entrepriseId: 3 }, 8)).toBe(true);
    expect(creditSousTraite({ entrepriseId: 8 }, 8)).toBe(false);
    expect(creditSousTraite({ entrepriseId: 3 }, null)).toBe(false);
  });
  it("le formulaire utilisateur propose Sous-traitant et Commission relais", () => {
    const values = ROLE_OPTIONS.map((r) => r.value);
    expect(values).toContain("SOUS_TRAITANT");
    expect(values).toContain("COMMISSION_RELAIS");
  });
});
