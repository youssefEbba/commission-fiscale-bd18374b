import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ hasRole: () => true }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import i18n from "@/i18n";
import AdminCorrectionCard from "@/components/admin/AdminCorrectionCard";
import {
  champsCorrectionCertificat,
  controleCorrectionCertificat,
  controlerRecapitulatif,
} from "@/lib/adminCorrectionCertificat";
import type { CertificatCreditDto } from "@/lib/api";

// Observation du client (16 déc. 2026) : dans la correction administrateur, certains champs
// semblaient modifiables mais la correction était refusée. Récapitulatif de départ :
// cordon 1000 = (b) 400 + (c) 100 + (d) 500 ; TVA intérieure 200 = (g) 700 − (d) 500.
const certificat = {
  id: 1, statut: "OUVERT",
  montantCordon: 1000, droitsEtTaxesDouaneHorsTva: 400, taxesConsommation: 100,
  tvaImportationDouaneAccordee: 500, tvaImportationDouane: 500,
  tvaCollecteeTravaux: 700, montantTVAInterieure: 200,
} as CertificatCreditDto;

beforeEach(async () => { await i18n.changeLanguage("fr"); });

describe("contrôle du récapitulatif (mêmes règles que le serveur)", () => {
  it("sans modification : égalités respectées, rien de bloquant", () => {
    const r = controlerRecapitulatif(certificat, {}, []);
    expect(r.egalites.map((e) => e.type)).toEqual(["cordon", "tva"]);
    expect(r.touche).toBe(false);
    expect(r.bloquant).toBe(false);
  });

  it("(b) seul casse l'égalité du cordon ; (b) et (c) ensemble la gardent", () => {
    expect(controlerRecapitulatif(certificat, { droitsEtTaxesDouaneHorsTva: "300" }, ["droitsEtTaxesDouaneHorsTva"]).bloquant).toBe(true);
    const ensemble = controlerRecapitulatif(
      certificat,
      { droitsEtTaxesDouaneHorsTva: "300", taxesConsommation: "200" },
      ["droitsEtTaxesDouaneHorsTva", "taxesConsommation"],
    );
    expect(ensemble.bloquant).toBe(false);
    expect(ensemble.montantsDesSoldes).toBe(true);
  });

  it("(g) seul casse l'égalité de la TVA intérieure", () => {
    const r = controlerRecapitulatif(certificat, { tvaCollecteeTravaux: "900" }, ["tvaCollecteeTravaux"]);
    expect(r.bloquant).toBe(true);
    expect(r.egalites.find((e) => e.type === "tva")).toMatchObject({ ok: false, net: 400 });
  });

  it("(d) du récapitulatif = l'accord, pas le restant entamé par les liquidations", () => {
    const entame = { ...certificat, tvaImportationDouane: 150 };
    expect(controlerRecapitulatif(entame, {}, []).egalites.every((e) => e.type !== "cordon_incomplet" && e.ok)).toBe(true);
  });

  it("champ vidé : non envoyé, la valeur actuelle compte ; écart d'1 MRU toléré", () => {
    expect(controlerRecapitulatif(certificat, { droitsEtTaxesDouaneHorsTva: "" }, ["droitsEtTaxesDouaneHorsTva"]).bloquant).toBe(false);
    expect(controlerRecapitulatif(certificat, { droitsEtTaxesDouaneHorsTva: "401" }, ["droitsEtTaxesDouaneHorsTva"]).bloquant).toBe(false);
  });

  it("(b) manquant : récapitulatif incomplet ; une correction hors égalités ne bloque pas", () => {
    const incomplet = { ...certificat, droitsEtTaxesDouaneHorsTva: undefined };
    expect(controlerRecapitulatif(incomplet, { taxesConsommation: "50" }, ["taxesConsommation"]))
      .toMatchObject({ bloquant: true, egalites: [{ type: "cordon_incomplet", manque: "b" }, { type: "tva" }] });
    expect(controlerRecapitulatif(incomplet, { montantMarcheHt: "5" }, ["montantMarcheHt"]).bloquant).toBe(false);
  });
});

describe("champs proposés à l'administrateur", () => {
  const par = (presence: "none" | "present") =>
    Object.fromEntries(champsCorrectionCertificat(certificat, presence).map((f) => [f.key, f]));

  it("après une utilisation : cordon, TVA intérieure et (d) figés ; (g) figé ; (b) et (c) liés", () => {
    const f = par("present");
    expect(f.montantCordon.disabled).toBe(true);
    expect(f.montantTVAInterieure.disabled).toBe(true);
    expect(f.tvaImportationDouane.disabled).toBe(true);
    expect(f.tvaCollecteeTravaux.disabled).toBe(true);
    expect(f.tvaCollecteeTravaux.hint).toContain("700");
    expect(f.droitsEtTaxesDouaneHorsTva.disabled).toBeFalsy();
    expect(f.droitsEtTaxesDouaneHorsTva.hint).toContain("500");
    expect(f.taxesConsommation.hint).toContain("se corrigent ensemble");
  });

  it("sans utilisation : tout se corrige, les liens sont rappelés", () => {
    const f = par("none");
    expect(Object.values(f).some((x) => x.disabled)).toBe(false);
    expect(f.montantCordon.hint).toBe("Doit rester égal à (b) + (c) + (d).");
    expect(f.droitsEtTaxesDouaneHorsTva.hint).toBeUndefined();
  });

  it("(d) affiche l'accord", () => {
    const entame = { ...certificat, tvaImportationDouane: 150 };
    expect(champsCorrectionCertificat(entame, "present").find((f) => f.key === "tvaImportationDouane")?.value).toBe(500);
  });
});

describe("carte de correction : contrôle en direct", () => {
  it("bloque l'envoi tant que les égalités ne sont pas respectées", () => {
    render(
      <AdminCorrectionCard
        entity="CERTIFICAT"
        entityId={1}
        fields={champsCorrectionCertificat(certificat, "present")}
        controle={controleCorrectionCertificat(certificat)}
        onSuccess={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la correction administrateur" }));
    const dialogue = screen.getByRole("dialog");
    expect(within(dialogue).getByText(/montant cordon = \(b\) \+ \(c\) \+ \(d\), et TVA intérieure/)).toBeTruthy();
    fireEvent.change(within(dialogue).getByLabelText("Motif de la correction *"), { target: { value: "erreur de saisie" } });
    const appliquer = within(dialogue).getByRole("button", { name: "Appliquer la correction" }) as HTMLButtonElement;

    fireEvent.change(within(dialogue).getByLabelText("(b) Droits et taxes hors TVA"), { target: { value: "300" } });
    const controle = within(dialogue).getByTestId("admin-correction-controle");
    expect(controle.textContent).toContain("écart de 100");
    expect(controle.textContent).toContain("corrigez ensemble");
    expect(appliquer.disabled).toBe(true);

    fireEvent.change(within(dialogue).getByLabelText("(c) Taxes de consommation"), { target: { value: "200" } });
    expect(within(dialogue).getByTestId("admin-correction-controle").textContent).not.toContain("écart");
    expect(within(dialogue).getByTestId("admin-correction-controle").textContent).toContain("ne sont pas recalculés");
    expect(appliquer.disabled).toBe(false);
  });

  it("textes traduits en arabe", async () => {
    await i18n.changeLanguage("ar");
    render(<AdminCorrectionCard entity="UTILISATION" entityId={2} fields={[]} onSuccess={() => {}} />);
    expect(screen.getByRole("button", { name: "فتح تصحيح المسؤول" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "فتح تصحيح المسؤول" }));
    expect(within(screen.getByRole("dialog")).getByText(/يُطبَّق التصحيح على طلب الاستخدام فقط/)).toBeTruthy();
  });
});
