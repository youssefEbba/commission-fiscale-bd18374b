import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// La reprise d'un crédit seul est désactivée pour le moment. Reprise 2026 : « Reprendre la situation »
// est l'onglet principal ; l'analyse crédit par crédit (fichier de période) reste en second.
vi.mock("@/components/dashboard/DashboardLayout", () => ({ default: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
vi.mock("@/components/archive/ArchiveLotsTab", () => ({ ArchiveLotsTab: () => <p>onglet fichier de période</p> }));
vi.mock("@/components/archive/RepriseSituation", () => ({ RepriseSituation: () => <p>onglet reprendre la situation</p> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { role: "ADMIN_SI" }, hasPermission: () => true }) }));
vi.mock("@/hooks/useArchiveRefs", () => ({ useArchiveRefs: () => ({}) }));

import i18n from "@/i18n";
import ArchiveCredits, { REPRISE_UN_CREDIT_ACTIVE } from "@/pages/ArchiveCredits";

describe("reprise d'archive : « Un crédit » désactivé", () => {
  beforeEach(async () => { await i18n.changeLanguage("fr"); });

  it("ouvre « Reprendre la situation », même si l'adresse demande l'onglet « Un crédit »", () => {
    expect(REPRISE_UN_CREDIT_ACTIVE).toBe(false);
    render(<MemoryRouter initialEntries={["/dashboard/archive/credits?onglet=unique"]}><ArchiveCredits /></MemoryRouter>);
    expect(screen.getByText("onglet reprendre la situation")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Reprendre la situation" })).toHaveAttribute("aria-selected", "true");
    const unCredit = screen.getByRole("tab", { name: /Un crédit/ });
    expect(unCredit).toBeDisabled();
    expect(unCredit).toHaveTextContent("désactivé pour le moment");
  });

  it("l'analyse crédit par crédit reste accessible en second", () => {
    render(<MemoryRouter initialEntries={["/dashboard/archive/credits?onglet=periode"]}><ArchiveCredits /></MemoryRouter>);
    expect(screen.getByText("onglet fichier de période")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Analyse crédit par crédit" })).toHaveAttribute("aria-selected", "true");
  });
});
