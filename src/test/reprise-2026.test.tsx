import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", async (orig) => ({ ...(await orig<typeof import("@/lib/api/client")>()), apiFetch: fetchMock }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { role: "DGTCP", userId: 1 }, hasPermission: () => true, hasRole: () => false }) }));
vi.mock("@/components/dashboard/DashboardLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/hooks/useArchiveRefs", () => ({
  useArchiveRefs: () => ({
    entreprises: [{ id: 7, raisonSociale: "SOMELEC", nif: "11111" }],
    autorites: [{ id: 2, nom: "Ministère de l'Hydraulique" }],
    conventions: [],
    marches: [{ id: 9, numeroMarche: "M-2026-9", intitule: "Forages" }],
    loading: { entreprise: false, autorite: false, convention: false, marche: false },
    reload: vi.fn(),
  }),
}));

import "@/i18n";
import { ApiRequestError, type CreditARattacherDto, type LigneRepriseDto, type RepriseResultatDto } from "@/lib/api";
import {
  buildCompletionBody, COMPLETION_VIDE, completionVide, creditUtilisable, demandeAction, entitesARattacher,
  entitesManquantesBilan, entrepriseARattacher, estNifDifferent, filtrerARattacher, lignesBilan, reprisParMarche,
} from "@/lib/archiveReprise";
import { RepriseBilan } from "@/components/archive/RepriseBilan";
import { RepriseSituation } from "@/components/archive/RepriseSituation";
import { RattacherCreditDialog } from "@/components/archive/RattacherCreditDialog";
import ArchiveRattachements from "@/pages/ArchiveRattachements";

// Reprise 2026 : le fichier de l'ancienne application entre en une action, même sans entreprise ;
// on rattache ensuite. L'entreprise n'est exigée qu'avant une nouvelle utilisation.

beforeAll(() => {
  // cmdk (listes de choix) a besoin de ces API absentes de jsdom.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => fetchMock.mockReset());

const ligne = (over: Partial<LigneRepriseDto>): LigneRepriseDto => ({
  creditId: 1, numeroCredit: "12/2025", nif: "11111", certificatId: 40, reference: "ARCHIVE-12-2025",
  entrepriseRaisonSociale: "SOMELEC", resultat: "CREE", utilisationsDuFichier: 3, utilisationsAjoutees: 3,
  soldeDouanierFichier: 1000, soldeInterieurFichier: 500, soldeDouanier: 1000, soldeInterieur: 500,
  soldesConformes: true, entitesManquantes: [], anomalies: [], message: null, ...over,
});

const RESULTAT: RepriseResultatDto = {
  lotId: 5, nomFichier: "situation-2026.xlsx", nbCredits: 3, crees: 1, completes: 0, inchanges: 1, erreurs: 0,
  laissesDeCote: 1, utilisationsAjoutees: 3, ecartsDeSolde: 0, entitesManquantes: { ENTREPRISE: 1, MARCHE: 2 },
  credits: [
    ligne({ creditId: 1, entitesManquantes: ["MARCHE"] }),
    ligne({ creditId: 2, reference: "ARCHIVE-13-2025", numeroCredit: "13/2025", resultat: "INCHANGE", utilisationsAjoutees: 0 }),
    ligne({ creditId: 3, reference: null, certificatId: null, numeroCredit: null, entrepriseRaisonSociale: null, resultat: "A_VERIFIER",
      entitesManquantes: ["ENTREPRISE", "MARCHE"], anomalies: ["Solde négatif"], soldesConformes: null }),
  ],
};

const aRattacher = (over: Partial<CreditARattacherDto>): CreditARattacherDto => ({
  certificatId: 40, reference: "ARCHIVE-12-2025", statut: "OUVERT", dateCredit: "2025-03-01T00:00:00Z", nif: "11111",
  referenceMarche: "M-OLD-1", montantDouanier: 1000, montantInterieur: 500, soldeDroits: 600, soldeTvaImportation: 400,
  soldeInterieur: 500, entrepriseId: 7, entrepriseRaisonSociale: "SOMELEC", autoriteContractanteId: null,
  autoriteContractanteNom: null, conventionId: null, conventionReference: null, marcheId: null, marcheNumero: null,
  manquants: ["AUTORITE", "CONVENTION", "MARCHE"], ...over,
});

describe("règles du bilan et du rattachement", () => {
  it("une ligne demande une action si elle est à vérifier, en erreur, en écart de solde ou à rattacher", () => {
    expect(demandeAction(ligne({}))).toBe(false);
    expect(demandeAction(ligne({ resultat: "A_VERIFIER" }))).toBe(true);
    expect(demandeAction(ligne({ resultat: "ERREUR" }))).toBe(true);
    expect(demandeAction(ligne({ soldesConformes: false }))).toBe(true);
    expect(demandeAction(ligne({ soldesConformes: null }))).toBe(false);
    expect(demandeAction(ligne({ entitesManquantes: ["CONVENTION"] }))).toBe(true);
    expect(lignesBilan(RESULTAT, true).map((l) => l.creditId)).toEqual([1, 3]);
    expect(entitesManquantesBilan(RESULTAT)).toEqual([{ entite: "ENTREPRISE", nombre: 1 }, { entite: "MARCHE", nombre: 2 }]);
  });

  it("liste : recherche par numéro, NIF ou marché, filtre par entité, crédits sans entreprise en tête", () => {
    const rows = [
      aRattacher({ certificatId: 1, reference: "ARCHIVE-1", nif: "AAA", referenceMarche: "M-OLD-1" }),
      aRattacher({ certificatId: 2, reference: "ARCHIVE-2", nif: "BBB", referenceMarche: null, entrepriseId: null, entrepriseRaisonSociale: null, manquants: ["ENTREPRISE"] }),
    ];
    expect(filtrerARattacher(rows, "", "TOUTES").map((r) => r.certificatId)).toEqual([2, 1]);
    expect(filtrerARattacher(rows, "bbb", "TOUTES").map((r) => r.certificatId)).toEqual([2]);
    expect(filtrerARattacher(rows, "m-old", "TOUTES").map((r) => r.certificatId)).toEqual([1]);
    expect(filtrerARattacher(rows, "", "MARCHE").map((r) => r.certificatId)).toEqual([1]);
  });

  it("corps du PATCH : seulement les entités manquantes choisies, et la confirmation du NIF", () => {
    const f = { ...COMPLETION_VIDE, entrepriseId: "7", marcheId: "9", autoriteContractanteId: "2" };
    expect(buildCompletionBody(f, ["MARCHE"])).toEqual({ marcheId: 9 });
    expect(buildCompletionBody(f, ["ENTREPRISE", "MARCHE"], true)).toEqual({ entrepriseId: 7, marcheId: 9, confirmerNifDifferent: true });
    expect(completionVide(COMPLETION_VIDE, ["ENTREPRISE"])).toBe(true);
    expect(reprisParMarche({ ...COMPLETION_VIDE, marcheId: "9" }, "autoriteContractanteId")).toBe(true);
    expect(reprisParMarche({ ...COMPLETION_VIDE, marcheId: "9", autoriteContractanteId: "2" }, "autoriteContractanteId")).toBe(false);
  });

  it("409 NIF_DIFFERENT reconnu comme code principal (forme du serveur) ou dans details.code", () => {
    expect(estNifDifferent(new ApiRequestError({ status: 409, code: "NIF_DIFFERENT", message: "NIF différent" }))).toBe(true);
    const e = new ApiRequestError({ status: 409, code: "CONFLICT", message: "NIF différent", details: { code: "NIF_DIFFERENT" } });
    expect(estNifDifferent(e)).toBe(true);
    expect(estNifDifferent(new ApiRequestError({ status: 409, code: "CONFLICT", message: "Autre" }))).toBe(false);
  });

  it("crédit sans entreprise : à rattacher, pas utilisable ; un crédit ordinaire n'est pas concerné", () => {
    const repris = { id: 40, entrepriseId: null, entrepriseRaisonSociale: null, nifArchive: "11111", entitesManquantes: ["MARCHE" as const] };
    expect(entrepriseARattacher(repris)).toBe(true);
    expect(entitesARattacher(repris)).toEqual(["ENTREPRISE", "MARCHE"]);
    expect(creditUtilisable(repris)).toBe(false);
    expect(creditUtilisable({ entrepriseId: 7, entrepriseRaisonSociale: "SOMELEC" })).toBe(true);
    expect(entrepriseARattacher({ entrepriseRaisonSociale: "SOMELEC" })).toBe(false);
    expect(entrepriseARattacher({})).toBe(false);
    expect(entrepriseARattacher({ entitesManquantes: ["ENTREPRISE"] })).toBe(true);
  });
});

describe("bilan de la reprise", () => {
  it("affiche les compteurs, ce qui reste à rattacher, et filtre ce qui demande une action", () => {
    render(<MemoryRouter><RepriseBilan resultat={RESULTAT} /></MemoryRouter>);
    const compteurs = screen.getByLabelText("Compteurs de la reprise");
    expect(within(compteurs).getByText("Crédits créés").nextSibling?.textContent).toBe("1");
    expect(within(compteurs).getByText("Laissés de côté").nextSibling?.textContent).toBe("1");
    expect(screen.getByText("1 sans entreprise")).toBeInTheDocument();
    expect(screen.getByText("2 sans marché")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Voir les crédits à rattacher/ })).toHaveAttribute("href", "/dashboard/archive/rattachements");
    expect(screen.getByRole("link", { name: "ARCHIVE-12-2025" })).toHaveAttribute("href", "/dashboard/certificats/40");
    expect(screen.getByText("ARCHIVE-13-2025")).toBeInTheDocument();
    // Entreprise absente : « à rattacher », jamais « null ».
    expect(screen.getByText("Entreprise à rattacher")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/null|undefined/);

    fireEvent.click(screen.getByLabelText(/Seulement ce qui demande une action/));
    expect(screen.queryByText("ARCHIVE-13-2025")).toBeNull();
    expect(screen.getByText("À vérifier")).toBeInTheDocument();
  });

  it("« Reprendre la situation » envoie le fichier, sans confirmer les anomalies", async () => {
    fetchMock.mockResolvedValue(RESULTAT);
    render(<MemoryRouter><RepriseSituation /></MemoryRouter>);
    const bouton = screen.getByRole("button", { name: "Reprendre la situation" });
    expect(bouton).toBeDisabled();
    const input = document.getElementById("archive-reprise-file") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "situation-2026.xlsx")] } });
    fireEvent.click(bouton);
    await screen.findByText(/Bilan de la reprise/);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/archive/lots/reprise");
    expect((init.rawBody as FormData).get("confirmerAnomalies")).toBe("false");
    // Un crédit « à vérifier » : on peut relancer en confirmant.
    fireEvent.click(screen.getByRole("button", { name: "Reprendre aussi les crédits à vérifier" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect((fetchMock.mock.calls[1][1].rawBody as FormData).get("confirmerAnomalies")).toBe("true");
  });
});

describe("liste « Crédits à rattacher »", () => {
  it("met en tête et en avant le crédit sans entreprise, filtre, et a un état vide", async () => {
    fetchMock.mockResolvedValueOnce([
      aRattacher({ certificatId: 40 }),
      aRattacher({ certificatId: 41, reference: "ARCHIVE-14-2025", nif: "22222", entrepriseId: null, entrepriseRaisonSociale: null, manquants: ["ENTREPRISE"] }),
    ]);
    render(<MemoryRouter><ArchiveRattachements /></MemoryRouter>);
    const premiere = await screen.findByText("Entreprise à rattacher (NIF 22222)");
    const lignes = screen.getAllByRole("row").slice(1);
    expect(within(lignes[0]).getByText("ARCHIVE-14-2025")).toBeInTheDocument();
    expect(premiere.closest("tr")?.className).toMatch(/amber/);
    // Solde douanier = droits + TVA à l'importation (600 + 400).
    expect(within(lignes[1]).getByText(/^Douanier : /).textContent).toMatch(/1[\s\u202f\u00a0.,]?000/);

    fireEvent.change(screen.getByLabelText("Rechercher par numéro, NIF ou marché"), { target: { value: "zzz" } });
    expect(screen.getByText("Aucun crédit ne correspond à la recherche.")).toBeInTheDocument();
  });

  it("état vide quand tout est rattaché", async () => {
    fetchMock.mockResolvedValueOnce([]);
    render(<MemoryRouter><ArchiveRattachements /></MemoryRouter>);
    expect(await screen.findByText("Tous les crédits repris sont rattachés.")).toBeInTheDocument();
  });
});

describe("dialogue « Rattacher » : confirmation NIF_DIFFERENT", () => {
  it("montre le message du serveur et renvoie avec confirmerNifDifferent", async () => {
    const message = "Le NIF de l'entreprise choisie (11111) n'est pas celui du crédit (22222). Confirmez si c'est bien le titulaire.";
    fetchMock
      .mockRejectedValueOnce(new ApiRequestError({ status: 409, code: "CONFLICT", message, details: { code: "NIF_DIFFERENT" } }))
      .mockResolvedValueOnce(aRattacher({ certificatId: 41, manquants: [] }));
    const onDone = vi.fn();
    render(<RattacherCreditDialog cible={{ certificatId: 41, reference: "ARCHIVE-14-2025", nif: "22222", manquants: ["ENTREPRISE"] }} onClose={() => {}} onDone={onDone} />);

    expect(screen.queryByText("Autorité")).toBeNull(); // seules les entités manquantes
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByText("SOMELEC"));
    fireEvent.click(screen.getByRole("button", { name: "Rattacher" }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]).toEqual(["/archive/rattachements/41", { method: "PATCH", body: { entrepriseId: 7 } }]);
    fireEvent.click(screen.getByRole("button", { name: "Rattacher quand même" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(fetchMock.mock.calls[1]).toEqual(["/archive/rattachements/41", { method: "PATCH", body: { entrepriseId: 7, confirmerNifDifferent: true } }]);
  });

  it("une autre erreur s'affiche telle quelle, sans proposer de confirmer", async () => {
    fetchMock.mockRejectedValueOnce(new ApiRequestError({ status: 409, code: "CONFLICT", message: "Ce marché est déjà rattaché à un autre dossier." }));
    render(<RattacherCreditDialog cible={{ certificatId: 40, reference: "ARCHIVE-12-2025", nif: "11111", manquants: ["MARCHE", "AUTORITE"] }} onClose={() => {}} onDone={() => {}} />);
    fireEvent.click(screen.getAllByRole("combobox")[0]);
    fireEvent.click(await screen.findByText("M-2026-9"));
    expect(screen.getByText("Le marché choisi apporte son autorité contractante et sa convention.")).toBeInTheDocument();
    expect(screen.queryByText("Autorité")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Rattacher" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ce marché est déjà rattaché à un autre dossier.");
    expect(screen.queryByRole("button", { name: "Rattacher quand même" })).toBeNull();
    expect(fetchMock.mock.calls[0][1].body).toEqual({ marcheId: 9 });
  });
});
