import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { role: "PRESIDENT" } }) }));

import AvenantMarcheLink from "@/components/avenants/AvenantMarcheLink";

// A3 (test avenant du 21/12) : une référence de marché longue, sans espace, ne doit pas déborder sur la colonne voisine.
const REF = "0446/F/013/CPMP/MHA/AEPKIFFA/2025";

describe("référence de marché longue sur la fiche avenant", () => {
  it("le lien du marché peut revenir à la ligne n'importe où", () => {
    render(<MemoryRouter><AvenantMarcheLink avenant={{ marcheId: 7, marcheNumero: REF, marcheIntitule: null }} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: REF }).className).toContain("[overflow-wrap:anywhere]");
  });

  it("la grille d'informations garde chaque valeur dans sa colonne", () => {
    const src = readFileSync(resolve(__dirname, "../pages/AvenantDetail.tsx"), "utf8");
    expect(src).toContain("[&>div]:min-w-0 [&_p]:[overflow-wrap:anywhere]");
  });
});
