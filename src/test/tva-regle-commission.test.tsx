import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", async (orig) => ({ ...(await orig<typeof import("@/lib/api/client")>()), apiFetch: fetchMock }));

import i18n from "@/i18n";
import { apercuApurementTva } from "@/lib/utilisationCircuit";
import { utilisationCreditApi, type UtilisationCreditDto } from "@/lib/api";
import { MontantsPresidentDialog } from "@/components/utilisations/MontantsPresidentDialog";
import { soldesDetail } from "@/lib/archiveLots";

// Règle validée par la Commission fiscale : la TVA intérieure est retirée telle quelle du crédit
// intérieur ; plus de stock de TVA déductible ni de report à nouveau.
describe("apurement de la TVA intérieure", () => {
  it("aperçu : le crédit couvre au plus son solde, l'entreprise paie le reste", () => {
    expect(apercuApurementTva(1000, 5000)).toEqual({ tva: 1000, creditUtilise: 1000, paiementEntreprise: 0, soldeApres: 4000 });
    expect(apercuApurementTva(1000, 600)).toEqual({ tva: 1000, creditUtilise: 600, paiementEntreprise: 400, soldeApres: 0 });
    expect(apercuApurementTva(0, 600)).toEqual({ tva: 0, creditUtilise: 0, paiementEntreprise: 0, soldeApres: 600 });
    expect(apercuApurementTva(500, null).paiementEntreprise).toBe(500);
  });

  it("l'appel n'envoie plus de TVA déductible", async () => {
    fetchMock.mockReset().mockResolvedValue({});
    await utilisationCreditApi.apurerTVA(12);
    expect(fetchMock).toHaveBeenCalledWith("/utilisations-credit/12/apurement-tva", { method: "POST", body: {} });
  });
});

describe("correction du Président — TVA intérieure", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("fr");
    fetchMock.mockReset();
  });

  it("un seul champ, le montant de TVA ; corps sans tvaDeductibleUtilisee", async () => {
    const u = { id: 9, type: "TVA_INTERIEURE", statut: "TRANSMISE_AU_PRESIDENT", creditDebite: true, montantTVAInterieure: 800, tvaDeductibleUtilisee: 0 } as UtilisationCreditDto;
    fetchMock.mockResolvedValue(u);
    const onDone = vi.fn();
    render(<MontantsPresidentDialog utilisation={u} onClose={vi.fn()} onDone={onDone} />);
    // Un seul montant (plus le motif) : aucun champ « TVA déductible ».
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.queryByLabelText(/déductible/i)).toBeNull();
    const montant = screen.getByLabelText(/Montant de TVA/) as HTMLInputElement;
    expect(montant.value).toBe("800");
    fireEvent.change(montant, { target: { value: "750" } });
    fireEvent.change(screen.getByLabelText("Motif *"), { target: { value: "Facture corrigée" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer les montants" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith("/utilisations-credit/9/montants-president", { method: "PATCH", body: { montantTVA: 750, motif: "Facture corrigée" } });
  });
});

describe("PDF TVA intérieure", () => {
  const src = readFileSync(resolve(__dirname, "../lib/utilisationTvaPdf.ts"), "utf8");
  it("plus de TVA déductible imputée ni de report à nouveau ; section « Crédit intérieur »", () => {
    expect(src).not.toMatch(/TVA déductible imputée|Report à nouveau|TVA DEDUCTIBLE/);
    expect(src).toContain(`"II - UTILISATION DU CREDIT D'IMPOTS (Crédit intérieur)"`);
    for (const l of ["Imputé sur le crédit intérieur", "Part payée par l'entreprise", "Solde du crédit intérieur après"]) expect(src).toContain(l);
    expect(src).toContain("u.soldeTVAApres");
  });
});

describe("relevés d'archive : stock à zéro masqué", () => {
  const base = {
    creditDouanier: 1000, creditInterieur: 500, transfertCredit: 200, totalUtilisationsDouane: 300, totalUtilisationsInterieur: 100,
    sortieTransfert: 200, soldeDouanierCalcule: 500, soldeInterieurCalcule: 600, soldeDouanierDeclare: null, soldeInterieurDeclare: null,
  };
  it("stock renvoyé à 0 : pas de ligne de stock, intérieur = crédit + transfert reçu − utilisations", () => {
    const d = soldesDetail({ ...base, stockTvaEntrees: 0, stockTvaDeduit: 0, stockTvaRestant: 0, paiementEntrepriseTotal: 0 });
    expect(d.stock).toBeNull();
    expect(d.interieur.deduit).toBeUndefined();
    expect(d.interieur.calcule).toBe(600);
  });
});
