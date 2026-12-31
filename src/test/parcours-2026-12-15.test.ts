import { describe, it, expect, vi, afterEach } from "vitest";
import { requiredVisasCorrection } from "@/lib/visas";

// Constat du parcours utilisateur du 15 décembre 2026.

describe("Fiche 6 — ordre des visas affiché", () => {
  it("crédit extérieur : DGD d'abord, le Trésor en dernier", () => {
    expect(requiredVisasCorrection({ creditExterieur: 100, creditInterieur: 50 } as never)).toEqual(["DGD", "DGI", "DGB", "DGTCP"]);
  });

  it("crédit intérieur seul : la DGD d'abord aussi (note du 23/12/2026), le Trésor en dernier", () => {
    expect(requiredVisasCorrection({ creditExterieur: 0, creditInterieur: 50 } as never)).toEqual(["DGD", "DGI", "DGB", "DGTCP"]);
  });

  it("les quatre directions visent toujours", () => {
    expect([...requiredVisasCorrection(null)].sort()).toEqual(["DGB", "DGD", "DGI", "DGTCP"]);
  });
});

const hrefsPour = async (role: string) => {
  const { NAV_ENTRIES, isGroup } = await import("@/components/dashboard/navEntries");
  return NAV_ENTRIES.flatMap((e) => (isGroup(e) ? e.children : [e]))
    .filter((e) => !e.roles || e.roles.includes(role as never))
    .map((e) => e.href);
};

describe("Fiche 1 — la DGB consulte les mises en place", () => {
  it("le menu « Mise en place CI » est ouvert à la DGB", async () => {
    expect(await hrefsPour("DGB")).toContain("/dashboard/mise-en-place");
  });
});

describe("Fiche 5 — Simulation sans service d'analyse", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("sans VITE_AI_SERVICE_URL, le service est inactif et le menu masqué", async () => {
    vi.stubEnv("VITE_AI_SERVICE_URL", "");
    vi.resetModules();
    const cfg = await import("@/lib/apiConfig");
    expect(cfg.AI_SERVICE_ACTIF).toBe(false);
    expect(await hrefsPour("ENTREPRISE")).not.toContain("/dashboard/simulation");
  });

  it("avec une adresse, le service est actif (sans « / » final) et le menu présent", async () => {
    vi.stubEnv("VITE_AI_SERVICE_URL", "https://ia.exemple.mr/");
    vi.resetModules();
    const cfg = await import("@/lib/apiConfig");
    expect(cfg.AI_SERVICE_ACTIF).toBe(true);
    expect(cfg.AI_SERVICE_BASE).toBe("https://ia.exemple.mr");
    expect(await hrefsPour("ENTREPRISE")).toContain("/dashboard/simulation");
  });
});

describe("Écrans incomplets — avenant corrigé ou retiré par son déposant", () => {
  const tout = () => true;
  const avenant = { statut: "DEPOSE" as const, deposeParUtilisateurId: 7 };

  it("le déposant le corrige tant qu'il est déposé", async () => {
    const { peutCorrigerAvenant } = await import("@/lib/avenants");
    expect(peutCorrigerAvenant(avenant, 7, tout)).toBe(true);
  });

  it("ni un autre compte, ni après la prise en charge, ni sans le droit de dépôt", async () => {
    const { peutCorrigerAvenant } = await import("@/lib/avenants");
    expect(peutCorrigerAvenant(avenant, 8, tout)).toBe(false);
    expect(peutCorrigerAvenant({ ...avenant, statut: "EN_COURS_TRAITEMENT" }, 7, tout)).toBe(false);
    expect(peutCorrigerAvenant(avenant, 7, (p) => p !== "modification.submit")).toBe(false);
    expect(peutCorrigerAvenant(avenant, undefined, tout)).toBe(false);
  });

  it("le statut Annulé a son libellé et sa couleur", async () => {
    const { STATUTS_AVENANT } = await import("@/lib/avenants");
    const { AVENANT_STATUT_COLORS } = await import("@/lib/statutColors");
    expect(STATUTS_AVENANT).toContain("ANNULE");
    expect(AVENANT_STATUT_COLORS.ANNULE).toBeTruthy();
  });
});
