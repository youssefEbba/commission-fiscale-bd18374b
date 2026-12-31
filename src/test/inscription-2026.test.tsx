import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";

const publicApi = vi.hoisted(() => ({ getPieces: vi.fn(), searchEntites: vi.fn(), submit: vi.fn(), suivi: vi.fn() }));
const demandeApi = vi.hoisted(() => ({ getAll: vi.fn(), getById: vi.fn(), approuver: vi.fn(), refuser: vi.fn() }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  rattachementPublicApi: publicApi,
  demandeRattachementApi: demandeApi,
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast }));
vi.mock("@/components/dashboard/DashboardLayout", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
// Liste de choix native à la place du Select Radix (jsdom ne gère pas son menu).
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: ReactNode }) => (
    <select aria-label="qualité" value={value} onChange={(e) => onValueChange(e.target.value)}><option value="" />{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}));

import "@/i18n";
import { ApiRequestError } from "@/lib/api";
import { controlerJustificatif, erreurMotDePasse, nifManquant, signatureReconnue, TAILLE_MAX_JUSTIFICATIF } from "@/lib/inscription";
import Register from "@/pages/Register";
import DemandeRattachementDetail from "@/pages/DemandeRattachementDetail";
import { RepriseBilan } from "@/components/archive/RepriseBilan";

// Inscription publique (recette du 27/12/2026) : NIF obligatoire pour une nouvelle entreprise,
// mot de passe de 8 à 72 caractères, justificatifs de 10 Mo au plus dont le contenu est vraiment
// celui annoncé par le nom. Le serveur reste juge : son message s'affiche tel quel.

const octets = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const pdf = (nom = "statuts.pdf") => new File([octets("%PDF-1.7\n1 0 obj")], nom, { type: "application/pdf" });
const renomme = (nom = "statuts.pdf") => new File(["Bonjour, ceci est un texte"], nom, { type: "application/pdf" });

beforeAll(() => {
  // Popover et liste de recherche (cmdk) ont besoin de ces API absentes de jsdom.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  vi.clearAllMocks();
  publicApi.getPieces.mockResolvedValue([{ codeDocument: "STATUTS", libelle: "Statuts", obligatoire: true, typesAutorises: ["PDF", "IMAGE"] }]);
  publicApi.searchEntites.mockResolvedValue([]);
});

describe("règles de l'inscription", () => {
  it("mot de passe de 8 à 72 caractères", () => {
    expect(erreurMotDePasse("1234567")).toBe("trop_court");
    expect(erreurMotDePasse("12345678")).toBeNull();
    expect(erreurMotDePasse("x".repeat(72))).toBeNull();
    expect(erreurMotDePasse("x".repeat(73))).toBe("trop_long");
  });

  it("NIF exigé seulement pour une nouvelle entreprise", () => {
    expect(nifManquant("ENTREPRISE", true, "  ")).toBe(true);
    expect(nifManquant("ENTREPRISE", true, "12345")).toBe(false);
    expect(nifManquant("ENTREPRISE", false, "")).toBe(false);
    expect(nifManquant("AUTORITE_CONTRACTANTE", true, "")).toBe(false);
  });

  it("le contenu doit correspondre à l'extension, comme le contrôle du serveur", () => {
    expect(signatureReconnue("a.pdf", octets("\n\n%PDF-1.4"))).toBe(true);
    expect(signatureReconnue("a.PNG", octets("\u0089PNG\r\n"))).toBe(true);
    expect(signatureReconnue("a.jpg", octets("\u00FF\u00D8\u00FF\u00E0"))).toBe(true);
    expect(signatureReconnue("a.jpg", octets("%PDF-1.4"))).toBe(false);
    expect(signatureReconnue("a.pdf", octets("texte"))).toBe(false);
    expect(signatureReconnue("sans-extension", octets("%PDF-1.4"))).toBe(false);
  });

  it("justificatif : format de la pièce, 10 Mo au plus, fichier renommé refusé", async () => {
    expect(await controlerJustificatif(pdf(), ["PDF"])).toBeNull();
    expect(await controlerJustificatif(renomme(), ["PDF"])).toBe("contenu");
    expect(await controlerJustificatif(new File(["x"], "a.exe"), [])).toBe("format");
    expect(await controlerJustificatif(new File(["PK"], "a.docx"), ["PDF", "IMAGE"])).toBe("format");
    const gros = new File([octets("%PDF-1.7"), new Uint8Array(TAILLE_MAX_JUSTIFICATIF)], "gros.pdf");
    expect(await controlerJustificatif(gros, ["PDF"])).toBe("taille");
  });
});

const champ = (label: RegExp) => screen.getByText(label, { selector: "label" }).parentElement!.querySelector("input")!;
const saisir = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const dernierMessage = () => toast.mock.calls.at(-1)?.[0]?.description as string | undefined;

async function remplirNouvelleEntreprise() {
  render(<MemoryRouter><Register /></MemoryRouter>);
  await screen.findByText("Statuts");
  saisir(screen.getByLabelText("qualité"), "ENTREPRISE");
  fireEvent.click(screen.getByRole("checkbox"));
  saisir(champ(/^Nom de l'entité/), "Nouvelle SARL");
  saisir(champ(/^Nom complet/), "Awa Diop");
  saisir(champ(/^Courriel/), "awa@example.test");
  saisir(champ(/^Identifiant souhaité/), "awa");
  saisir(champ(/^Mot de passe/), "motdepasse1");
  saisir(champ(/^Confirmer le mot de passe/), "motdepasse1");
}
const deposer = (file: File) => fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
const envoyer = () => fireEvent.submit(document.querySelector("form")!);

describe("formulaire d'inscription", () => {
  it("nouvelle entreprise sans NIF : message clair, rien n'est envoyé", async () => {
    await remplirNouvelleEntreprise();
    deposer(pdf());
    expect(champ(/^NIF/)).toBeRequired();
    envoyer();
    await waitFor(() => expect(dernierMessage()).toMatch(/^Le NIF de l'entreprise est obligatoire/));
    expect(publicApi.submit).not.toHaveBeenCalled();
  });

  it("mot de passe de plus de 72 caractères refusé avant l'envoi", async () => {
    await remplirNouvelleEntreprise();
    saisir(champ(/^Mot de passe/), "x".repeat(73));
    saisir(champ(/^Confirmer le mot de passe/), "x".repeat(73));
    envoyer();
    await waitFor(() => expect(dernierMessage()).toBe("Le mot de passe doit contenir au plus 72 caractères"));
    expect(publicApi.submit).not.toHaveBeenCalled();
  });

  it("fichier renommé : signalé dès le choix et à l'envoi ; un vrai PDF passe", async () => {
    await remplirNouvelleEntreprise();
    saisir(champ(/^NIF/), "00123456");
    deposer(renomme());
    expect(await screen.findByRole("alert")).toHaveTextContent("un fichier renommé est refusé");
    envoyer();
    await waitFor(() => expect(dernierMessage()).toMatch(/« statuts\.pdf ».*renommé/));
    expect(publicApi.submit).not.toHaveBeenCalled();

    publicApi.submit.mockResolvedValue({ id: 1, reference: "RAT-2026-0001", statut: "EN_ATTENTE" });
    deposer(pdf());
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    envoyer();
    await waitFor(() => expect(publicApi.submit).toHaveBeenCalled());
    expect(publicApi.submit.mock.calls[0][0]).toMatchObject({ entiteNom: "Nouvelle SARL", entiteNif: "00123456", typeEntite: "ENTREPRISE" });
  });

  it("refus du serveur : son message est affiché tel quel", async () => {
    const message = "Une entreprise portant ce NIF est déjà enregistrée : choisissez-la dans la liste des entreprises.";
    publicApi.submit.mockRejectedValue(new ApiRequestError({ status: 400, code: "VALIDATION_FAILED", message }));
    await remplirNouvelleEntreprise();
    saisir(champ(/^NIF/), "00123456");
    deposer(pdf());
    await new Promise((r) => setTimeout(r, 0));
    envoyer();
    await waitFor(() => expect(dernierMessage()).toBe(message));
  });
});

describe("fiche d'inscription vue par le Président", () => {
  const voir = (over: Record<string, unknown>) => {
    demandeApi.getById.mockResolvedValue({
      id: 3, reference: "RAT-2026-0003", statut: "EN_ATTENTE", typeEntite: "ENTREPRISE", roleDemande: "ENTREPRISE",
      entiteNouvelle: true, entiteNom: "Nouvelle SARL", entiteNif: "00123456", nomComplet: "Awa Diop", username: "awa",
      email: "awa@example.test", documents: [], ...over,
    });
    render(<MemoryRouter initialEntries={["/dashboard/rattachements/3"]}><Routes><Route path="/dashboard/rattachements/:id" element={<DemandeRattachementDetail />} /></Routes></MemoryRouter>);
  };

  it("annonce les crédits repris qui portent ce NIF", async () => {
    voir({ creditsReprisEnAttente: 3 });
    expect(await screen.findByText("3 crédits repris de l'ancienne application portent ce NIF : ils seront rattachés à l'entreprise dès l'approbation.")).toBeInTheDocument();
  });

  it("au singulier pour un seul crédit", async () => {
    voir({ creditsReprisEnAttente: 1 });
    expect(await screen.findByText(/^1 crédit repris .* porte ce NIF : il sera rattaché/)).toBeInTheDocument();
  });

  it("rien quand aucun crédit ne porte ce NIF", async () => {
    voir({ creditsReprisEnAttente: 0 });
    await screen.findByText("Nouvelle SARL");
    expect(screen.queryByText(/crédits? repris de l'ancienne application/)).toBeNull();
  });
});

describe("bilan de la reprise : remarques lisibles en entier", () => {
  it("le message d'un crédit en erreur occupe toute la largeur, sans coupure", () => {
    const long = "Ligne 42 : la date du crédit est illisible (« 31/02/2024 ») et le montant douanier n'est pas un nombre ; corrigez le fichier puis redéposez-le.";
    render(<MemoryRouter><RepriseBilan resultat={{
      lotId: 1, nomFichier: "situation.xlsx", nbCredits: 1, crees: 0, completes: 0, inchanges: 0, erreurs: 1, laissesDeCote: 0,
      utilisationsAjoutees: 0, ecartsDeSolde: 0, entitesManquantes: {},
      credits: [{ creditId: 9, numeroCredit: "42/2024", nif: null, certificatId: null, reference: null, entrepriseRaisonSociale: null,
        resultat: "ERREUR", utilisationsDuFichier: 0, utilisationsAjoutees: 0, soldeDouanierFichier: null, soldeInterieurFichier: null,
        soldeDouanier: null, soldeInterieur: null, soldesConformes: null, entitesManquantes: [], anomalies: [], message: long }],
    }} /></MemoryRouter>);
    const cellule = screen.getByText(long).closest("td")!;
    expect(cellule).toHaveAttribute("colspan", "7");
    expect(cellule.className).toMatch(/text-destructive/);
    expect(cellule.className).not.toMatch(/truncate|max-w/);
  });
});
