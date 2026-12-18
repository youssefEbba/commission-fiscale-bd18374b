import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", async (orig) => ({ ...(await orig<typeof import("@/lib/api/client")>()), apiFetch: fetchMock }));

import i18n from "@/i18n";
import { certificatCreditApi, type CertificatCreditDto, type DemandeCorrectionDto, type UtilisationCreditDto } from "@/lib/api";
import { correspondReference, estNumeroCredit, referenceDepotAffichee, referencePourRecu, refMiseEnPlace } from "@/lib/numerotation";
import { recuCorrection, recuMiseEnPlace, recuUtilisation } from "@/lib/recuDepotPdf";
import { ReferenceDepotLigne } from "@/components/common/ReferenceDepotLigne";

// Numérotation sur le modèle de l'ancienne application : 52/2026, DC 52/2026, DM 52/2026, UT 3/52/2026.

describe("numérotation des dossiers", () => {
  it("numéro de crédit N/AAAA (archive comprise, sans préfixe)", () => {
    expect(estNumeroCredit("52/2026")).toBe(true);
    expect(estNumeroCredit("02/2026")).toBe(true);
    expect(estNumeroCredit("CR-0003-12-2026")).toBe(false);
    expect(estNumeroCredit("DC 52/2026")).toBe(false);
    expect(estNumeroCredit(null)).toBe(false);
  });

  it("mise en place : DM + numéro une fois ouvert, sinon la référence de dépôt", () => {
    expect(refMiseEnPlace({ reference: "52/2026", referenceDepot: "CR-0003-12-2026" })).toBe("DM 52/2026");
    expect(refMiseEnPlace({ reference: "CR-0003-12-2026", referenceDepot: null })).toBe("CR-0003-12-2026");
    expect(refMiseEnPlace({ reference: null, referenceDepot: null })).toBe("—");
  });

  it("référence de dépôt affichée seulement quand elle a été remplacée", () => {
    expect(referenceDepotAffichee({ reference: "DC 52/2026", referenceDepot: "DC-0012-12-2026" })).toBe("DC-0012-12-2026");
    expect(referenceDepotAffichee({ reference: "DC-0012-12-2026", referenceDepot: null })).toBeNull();
    expect(referenceDepotAffichee({ reference: "X", referenceDepot: "X" })).toBeNull();
  });

  it("recherche : par référence finale ou par référence de dépôt", () => {
    const u = { reference: "UT 3/52/2026", referenceDepot: "DU-0007-12-2026" };
    expect(correspondReference(u, "ut 3/52")).toBe(true);
    expect(correspondReference(u, "DU-0007")).toBe(true);
    expect(correspondReference(u, "DU-0009")).toBe(false);
  });

  it("reçu de dépôt : la référence du dépôt, pas le numéro final", () => {
    expect(referencePourRecu({ reference: "DC 52/2026", referenceDepot: "DC-0012-12-2026" })).toBe("DC-0012-12-2026");
    expect(referencePourRecu({ reference: "DC-0012-12-2026" })).toBe("DC-0012-12-2026");
    expect(recuCorrection({ id: 1, reference: "DC 52/2026", referenceDepot: "DC-0012-12-2026", statut: "RECUE" } as DemandeCorrectionDto).reference).toBe("DC-0012-12-2026");
    expect(recuMiseEnPlace({ id: 2, reference: "52/2026", referenceDepot: "CR-0003-12-2026", statut: "OUVERT" } as CertificatCreditDto).reference).toBe("CR-0003-12-2026");
    expect(recuUtilisation({ id: 3, reference: "UT 3/52/2026", referenceDepot: "DU-0007-12-2026", type: "DOUANIER", statut: "DEMANDEE", certificatCreditId: 2 } as UtilisationCreditDto).reference).toBe("DU-0007-12-2026");
  });

  it("ouverture : POST /certificats-credit/{id}/numero", async () => {
    fetchMock.mockReset().mockResolvedValue({ id: 9, reference: "52/2026" });
    expect((await certificatCreditApi.attribuerNumero(9)).reference).toBe("52/2026");
    expect(fetchMock).toHaveBeenCalledWith("/certificats-credit/9/numero", { method: "POST" });
  });
});

describe("fiche : « Référence de dépôt »", () => {
  beforeEach(async () => { await i18n.changeLanguage("fr"); });

  it("affichée quand le numéro final a remplacé la référence de dépôt, absente sinon", async () => {
    const { rerender } = render(<ReferenceDepotLigne dossier={{ reference: "DC 52/2026", referenceDepot: "DC-0012-12-2026" }} />);
    expect(screen.getByText("Référence de dépôt : DC-0012-12-2026")).toBeInTheDocument();
    rerender(<ReferenceDepotLigne dossier={{ reference: "DC-0012-12-2026", referenceDepot: null }} />);
    expect(screen.queryByText(/Référence de dépôt/)).toBeNull();
    await i18n.changeLanguage("ar");
    expect(i18n.t("common:numerotation.reference_depot", { ref: "DC-0012-12-2026" })).toContain("DC-0012-12-2026");
    await i18n.changeLanguage("fr");
  });
});
