import { describe, expect, it } from "vitest";
import {
  avenantActions, avenantDepotErrors, buildApplicationRequest, buildCreateAvenantRequest,
  avenantPiecesObligatoires, canDeposerAvenant, canUploadAvenantPieces, checkAvenantRecap, previewSoldesApresAvenant,
  type AvenantDepotForm, type AvenantRecapForm, canUploadAvenantDecision, avenantPiecesCommission,
  AVENANT_SANS_MARCHE, avenantMarcheOptions, creditsDuMarche } from "@/lib/avenants";
import { activeNavHref } from "@/lib/navActive";

const perms = (...p: string[]) => (x: string) => p.includes(x);

const depot = (o: Partial<AvenantDepotForm> = {}): AvenantDepotForm => ({
  marche: "3", certificatCreditId: "7", type: "JURIDIQUE", motif: "Prolongation", dateSignature: "2026-10-01",
  creditExterieurPropose: "", creditInterieurPropose: "", ...o,
});

const recap = (o: Partial<AvenantRecapForm> = {}): AvenantRecapForm => ({
  a: "1000", b: "100", c: "20", d: "30", f: "5000", g: "530",
  montantCordon: "150", montantTVAInterieure: "500", ...o,
});

describe("dépôt d'un avenant", () => {
  it("n'est proposé que sur un crédit OUVERT ou MODIFIE avec modification.submit", () => {
    const has = perms("modification.submit");
    expect(canDeposerAvenant("OUVERT", has)).toBe(true);
    expect(canDeposerAvenant("MODIFIE", has)).toBe(true);
    expect(canDeposerAvenant("CLOTURE", has)).toBe(false);
    expect(canDeposerAvenant("OUVERT", perms())).toBe(false);
  });

  it("exige les deux crédits proposés pour un avenant FINANCIER", () => {
    expect(avenantDepotErrors(depot({ type: "FINANCIER", creditExterieurPropose: "10" }), "2026-10-30")).toContain("credits_required");
    expect(avenantDepotErrors(depot({ type: "FINANCIER", creditExterieurPropose: "10", creditInterieurPropose: "0" }), "2026-10-30")).toEqual([]);
  });

  it("envoie des crédits nuls pour un avenant non financier et une date au format Instant", () => {
    const body = buildCreateAvenantRequest(depot({ creditExterieurPropose: "99" }));
    expect(body.creditExterieurPropose).toBeNull();
    expect(body.dateSignature).toBe("2026-10-01T00:00:00Z");
  });

  it("refuse une date de signature future", () => {
    expect(avenantDepotErrors(depot({ dateSignature: "2026-11-01" }), "2026-10-30")).toContain("date_signature_future");
  });

  it("n'autorise les pièces du déposant que tant que l'avenant est DEPOSE", () => {
    const has = perms("modification.document.upload", "modification.submit");
    expect(canUploadAvenantPieces({ statut: "DEPOSE" }, has)).toBe(true);
    expect(canUploadAvenantPieces({ statut: "EN_COURS_TRAITEMENT" }, has)).toBe(false);
  });

  it("ne propose pas le dépôt des pièces du déposant à une direction", () => {
    const direction = perms("modification.document.upload", "modification.dgtcp.analyze");
    expect(canUploadAvenantPieces({ statut: "DEPOSE" }, direction)).toBe(false);
  });
});

describe("décision de la commission", () => {
  it("Président : joignable en cours de traitement ou adopté seulement", () => {
    const president = perms("modification.president.validate");
    expect(canUploadAvenantDecision({ statut: "EN_COURS_TRAITEMENT" }, president)).toBe(true);
    expect(canUploadAvenantDecision({ statut: "ADOPTE" }, president)).toBe(true);
    expect(canUploadAvenantDecision({ statut: "DEPOSE" }, president)).toBe(false);
    expect(canUploadAvenantDecision({ statut: "APPLIQUE" }, president)).toBe(false);
  });

  it("administrateur : même règle ; déposant et DGTCP exclus", () => {
    expect(canUploadAvenantDecision({ statut: "ADOPTE" }, perms("modification.admin_override"))).toBe(true);
    expect(canUploadAvenantDecision({ statut: "ADOPTE" }, perms("modification.submit", "modification.document.upload"))).toBe(false);
    expect(canUploadAvenantDecision({ statut: "ADOPTE" }, perms("modification.dgtcp.analyze"))).toBe(false);
  });

  it("pièces de la Commission = toutes les pièces actives moins celles du dépôt", () => {
    const toutes = [
      { code: "AVENANT_SIGNE", label: "Avenant signé", obligatoire: true },
      { code: "DECISION_COMMISSION", label: "Décision de la commission", obligatoire: true },
      { code: "ANCIENNE", label: "Pièce désactivée", obligatoire: true, actif: false },
    ];
    const depot = [{ code: "AVENANT_SIGNE" }];
    expect(avenantPiecesCommission(toutes, depot).map((o) => o.code)).toEqual(["DECISION_COMMISSION"]);
  });
});

describe("gestes du circuit", () => {
  it("DGTCP : prise en charge au statut DEPOSE, sans rejet (note du 23/12/2026)", () => {
    const a = avenantActions({ statut: "DEPOSE" }, perms("modification.dgtcp.analyze"));
    expect(a.priseEnCharge).toBe("direct");
    expect(a.rejet).toBeNull();
    // Même avec les droits du Président : aucun rejet avant EN_COURS_TRAITEMENT.
    expect(avenantActions({ statut: "DEPOSE" }, perms("modification.dgtcp.analyze", "modification.president.reject")).rejet).toBeNull();
  });

  it("administrateur : prise en charge par substitution, sans rejet à l'examen", () => {
    const a = avenantActions({ statut: "DEPOSE" }, perms("modification.admin_override"));
    expect(a.priseEnCharge).toBe("admin");
    expect(a.rejet).toBeNull();
  });

  it("Président : valider/rejeter en cours de traitement sans demande de correction", () => {
    const has = perms("modification.president.validate", "modification.president.reject");
    expect(avenantActions({ statut: "EN_COURS_TRAITEMENT" }, has)).toMatchObject({ validation: "direct", rejet: "direct" });
    expect(avenantActions({ statut: "EN_COURS_TRAITEMENT", demandeCorrectionId: 12 }, has)).toMatchObject({ validation: null, rejet: null });
  });

  it("DGTCP : appliquer seulement au statut ADOPTE", () => {
    const has = perms("modification.dgtcp.propose");
    expect(avenantActions({ statut: "ADOPTE" }, has).application).toBe(true);
    expect(avenantActions({ statut: "APPLIQUE" }, has).application).toBe(false);
  });
});

describe("récapitulatif d'application", () => {
  it("accepte e = b + c + d et h = g − d", () => {
    expect(checkAvenantRecap(recap()).errors).toEqual([]);
  });

  it("tolère un écart de 1 MRU et signale l'écart signé au-delà", () => {
    expect(checkAvenantRecap(recap({ montantCordon: "151" })).errors).toEqual([]);
    const r = checkAvenantRecap(recap({ montantCordon: "152.5" }));
    expect(r.errors).toContain("cordon_mismatch");
    expect(r.ecartCordon).toBeCloseTo(2.5);
  });

  it("exige b et d quand le crédit extérieur est positif ; c facultatif", () => {
    expect(checkAvenantRecap(recap({ b: "" })).errors).toContain("bd_required");
    expect(checkAvenantRecap(recap({ c: "", montantCordon: "130" })).errors).toEqual([]);
  });

  it("envoie d sous tvaImportationDouaneAccordee", () => {
    expect(buildApplicationRequest(recap()).tvaImportationDouaneAccordee).toBe(30);
  });

  it("aperçu : consommé conservé, restant remplacé, signale un montant inférieur au consommé", () => {
    const cert = { montantCordon: 200, soldeCordon: 120, montantTVAInterieure: 600, soldeTVA: 600, tvaImportationDouaneAccordee: 30, tvaImportationDouane: 30 };
    const [cordon] = previewSoldesApresAvenant(cert, recap({ montantCordon: "150" }));
    expect(cordon.consomme).toBe(80);
    expect(cordon.soldeApres).toBe(70);
    expect(previewSoldesApresAvenant(cert, recap({ montantCordon: "50" }))[0].insuffisant).toBe(true);
  });
});

describe("pièces obligatoires d'un avenant (GED MODIFICATION_CI)", () => {
  const options = [
    { code: "AVENANT_SIGNE", label: "Avenant signé", obligatoire: true },
    { code: "NOTE", label: "Note", obligatoire: false },
    { code: "PV", label: "PV", obligatoire: true },
  ];
  it("ne liste que les pièces obligatoires et marque jointe celle qui a une version active", () => {
    const res = avenantPiecesObligatoires(options, [{ type: "AVENANT_SIGNE" }, { type: "PV", actif: false }]);
    expect(res).toEqual([
      { code: "AVENANT_SIGNE", label: "Avenant signé", jointe: true },
      { code: "PV", label: "PV", jointe: false },
    ]);
  });
  it("une pièce facultative absente n'est jamais signalée manquante", () => {
    expect(avenantPiecesObligatoires(options, []).map((p) => p.code)).not.toContain("NOTE");
  });
});

describe("dépôt d'un avenant : marché puis crédit", () => {
  const credits = [
    { id: 1, marcheId: 5, marcheNumero: "M-B", marcheIntitule: "Route" },
    { id: 2, marcheId: 4, marcheNumero: "M-A", marcheIntitule: "École" },
    { id: 3, marcheId: 5, marcheNumero: "M-B", marcheIntitule: "Route" },
    { id: 4, marcheId: null },
  ];

  it("regroupe les crédits par marché, « sans marché » en dernier", () => {
    expect(avenantMarcheOptions(credits).map((o) => [o.key, o.nbCredits])).toEqual([["4", 1], ["5", 2], [AVENANT_SANS_MARCHE, 1]]);
  });

  it("filtre les crédits sur le marché choisi", () => {
    expect(creditsDuMarche(credits, "5").map((c) => c.id)).toEqual([1, 3]);
    expect(creditsDuMarche(credits, AVENANT_SANS_MARCHE).map((c) => c.id)).toEqual([4]);
    expect(creditsDuMarche(credits, "")).toEqual([]);
  });

  it("exige un marché et n'envoie marcheId que pour un vrai marché", () => {
    expect(avenantDepotErrors(depot({ marche: "" }), "2026-10-30")).toContain("marche_required");
    expect(buildCreateAvenantRequest(depot({ marche: "3" })).marcheId).toBe(3);
    expect("marcheId" in buildCreateAvenantRequest(depot({ marche: AVENANT_SANS_MARCHE }))).toBe(false);
  });
});

describe("menu : entrée active par préfixe", () => {
  const hrefs = ["/dashboard", "/dashboard/marches", "/dashboard/modifications", "/dashboard/satisfaction", "/dashboard/satisfaction/enquetes"];
  it("garde l'entrée sur les fiches et choisit la plus précise", () => {
    expect(activeNavHref("/dashboard/marches/12", hrefs)).toBe("/dashboard/marches");
    expect(activeNavHref("/dashboard/modifications/5", hrefs)).toBe("/dashboard/modifications");
    expect(activeNavHref("/dashboard/satisfaction/enquetes/3", hrefs)).toBe("/dashboard/satisfaction/enquetes");
    expect(activeNavHref("/dashboard", hrefs)).toBe("/dashboard");
    expect(activeNavHref("/dashboard/relais", hrefs)).toBeNull();
    expect(activeNavHref("/dashboard/marchesx", hrefs)).toBeNull();
  });
});
