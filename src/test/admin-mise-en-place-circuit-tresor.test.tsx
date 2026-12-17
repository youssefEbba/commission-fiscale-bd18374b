import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ hasRole: () => true, hasPermission: () => true }) }));
vi.mock("@/lib/feedback", () => ({ showSuccess: vi.fn(), showApiError: vi.fn() }));

const visas = ["DGI", "DGD", "DGTCP", "PRESIDENT"].map((role) => ({
  role, requis: role === "PRESIDENT", pose: false, visableParAdmin: false, visaParAdmin: false,
  documentRequisPresent: role !== "PRESIDENT", codeDocumentRequis: role === "PRESIDENT" ? "CERTIFICAT_CREDIT_IMPOTS" : null,
  codeBlocage: role === "PRESIDENT" ? "STATUT_INCOMPATIBLE" : "CIRCUIT_TRESOR", motifBlocage: "bloqué",
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  certificatCreditApi: { getVisas: vi.fn(async () => visas) },
}));

import i18n from "@/i18n";
import CertificatAdminVisasCard from "@/components/admin/CertificatAdminVisasCard";

beforeEach(async () => { await i18n.changeLanguage("fr"); });

// A118 (17 déc. 2026) : sur une mise en place du circuit « Trésor », la carte de l'administrateur
// proposait trois visas impossibles et rien pour agir à la place du Trésor.
describe("carte administrateur d'une mise en place du circuit Trésor", () => {
  it("ne propose plus de visa des directions et montre l'étape du Trésor", async () => {
    render(<CertificatAdminVisasCard certificatId={16} statut="EN_CONTROLE" circuitTresor reference="CR-0002-11-2026"
      montantsRenseignes={false} onOpenMontantsAdmin={vi.fn()} onTransmettreAdmin={vi.fn()} />);
    expect(await screen.findByText("Administration du dossier")).toBeTruthy();
    await screen.findByText("Valider à la place du Président");
    expect(screen.queryByText(/Viser à la place de/)).toBeNull();
    expect(screen.getByText("Montants à renseigner")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Saisir les montants" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Ouvrir le crédit et transmettre à la place du Trésor" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("transmet au Président avec un motif, une fois les montants renseignés", async () => {
    const transmettre = vi.fn(async () => undefined);
    render(<CertificatAdminVisasCard certificatId={16} statut="EN_CONTROLE" circuitTresor reference="CR-0002-11-2026"
      montantsRenseignes onTransmettreAdmin={transmettre} />);
    const bouton = await screen.findByRole("button", { name: "Ouvrir le crédit et transmettre à la place du Trésor" });
    expect((bouton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(bouton);
    const confirmer = await screen.findByRole("button", { name: "Ouvrir et transmettre" });
    expect((confirmer as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("Expliquez pourquoi vous agissez à la place du Trésor…"), { target: { value: "Trésor absent" } });
    fireEvent.click(confirmer);
    await waitFor(() => expect(transmettre).toHaveBeenCalledWith("Trésor absent"));
  });

  it("une demande de pièces ouverte bloque la transmission", async () => {
    render(<CertificatAdminVisasCard certificatId={16} statut="INCOMPLETE" circuitTresor montantsRenseignes rejetOuvert onTransmettreAdmin={vi.fn()} />);
    const bouton = await screen.findByRole("button", { name: "Ouvrir le crédit et transmettre à la place du Trésor" });
    expect((bouton as HTMLButtonElement).disabled).toBe(true);
  });

  it("après la transmission, l'étape du Trésor est marquée faite", async () => {
    render(<CertificatAdminVisasCard certificatId={16} statut="EN_VALIDATION_PRESIDENT" circuitTresor montantsRenseignes onTransmettreAdmin={vi.fn()} />);
    expect(await screen.findByText("Crédit ouvert et certificat transmis au Président")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ouvrir le crédit et transmettre à la place du Trésor" })).toBeNull();
  });

  it("l'ancien circuit garde ses visas", async () => {
    render(<CertificatAdminVisasCard certificatId={15} statut="EN_CONTROLE" />);
    expect(await screen.findByText("Administration des visas")).toBeTruthy();
    expect(await screen.findByText("Viser à la place de DGI")).toBeTruthy();
    expect(screen.queryByText("Trésor (DGTCP)")).toBeNull();
  });
});
