import i18n from "@/i18n";
import { formatNumber } from "@/i18n/format";
import type { CertificatCreditDto } from "@/lib/api";
import { canCorrectCertificatField, type UtilisationPresence } from "@/lib/certificatEditability";
import type { AdminCorrectionField, ControleCorrection } from "@/components/admin/AdminCorrectionCard";

/**
 * Correction administrateur d'un certificat : les montants du récapitulatif sont liés par deux
 * égalités, que le serveur vérifie à l'enregistrement —
 *   montant cordon = (b) + (c) + (d)      et      TVA intérieure = (g) − (d).
 * L'écran les montre en direct, pour que l'administrateur sache quels champs corriger ensemble,
 * au lieu de découvrir un refus après coup.
 */

/** Lignes liées par les égalités : même liste que `toucheLeRecapitulatif` côté serveur. */
export const CHAMPS_RECAPITULATIF: readonly string[] = [
  "montantCordon", "montantTVAInterieure", "valeurDouaneFournitures", "droitsEtTaxesDouaneHorsTva",
  "taxesConsommation", "tvaImportationDouane", "tvaCollecteeTravaux",
];

/** Montants dont dépendent les soldes, que la correction ne recalcule pas. */
const CHAMPS_DES_SOLDES: readonly string[] = [
  "montantCordon", "montantTVAInterieure", "droitsEtTaxesDouaneHorsTva", "taxesConsommation", "tvaImportationDouane",
];

/** Écart toléré par le serveur (RECAP_TOLERANCE_MRU). */
const TOLERANCE_MRU = 1;

export type RecapCertificat = Pick<CertificatCreditDto,
  "montantCordon" | "montantTVAInterieure" | "droitsEtTaxesDouaneHorsTva" | "taxesConsommation" |
  "tvaImportationDouane" | "tvaImportationDouaneAccordee" | "tvaCollecteeTravaux">;

const nombre = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
};

/** (d) du récapitulatif : l'accord initial ; à défaut (anciennes lignes), le restant. */
export const dDuRecapitulatif = (c: RecapCertificat) =>
  nombre(c.tvaImportationDouaneAccordee) ?? nombre(c.tvaImportationDouane);

export type Egalite =
  | { type: "cordon"; mc: number; b: number; c: number; d: number; somme: number; ok: boolean }
  | { type: "cordon_incomplet"; manque: "b" | "d" }
  | { type: "tva"; mt: number; g: number; d: number; net: number; ok: boolean };

export interface ControleRecapitulatif {
  /** Égalités applicables (cordon si montant cordon > 0, TVA si TVA intérieure > 0 et (g), (d) connus). */
  egalites: Egalite[];
  /** La correction touche une ligne liée : le serveur vérifiera les égalités. */
  touche: boolean;
  /** Le serveur refuserait cette correction. */
  bloquant: boolean;
  /** Un montant dont dépendent les soldes est modifié. */
  montantsDesSoldes: boolean;
}

/**
 * Valeurs après correction, telles que le serveur les verra : un champ non modifié — ou vidé, qui
 * n'est alors pas envoyé — garde sa valeur actuelle.
 */
export function controlerRecapitulatif(
  c: RecapCertificat,
  values: Record<string, string>,
  modifies: readonly string[],
): ControleRecapitulatif {
  const apres = (key: string, actuel: number | null) => {
    if (!modifies.includes(key)) return actuel;
    const saisi = (values[key] ?? "").trim();
    return saisi === "" ? actuel : nombre(saisi);
  };
  const mc = apres("montantCordon", nombre(c.montantCordon));
  const mt = apres("montantTVAInterieure", nombre(c.montantTVAInterieure));
  const b = apres("droitsEtTaxesDouaneHorsTva", nombre(c.droitsEtTaxesDouaneHorsTva));
  const cons = apres("taxesConsommation", nombre(c.taxesConsommation));
  const d = apres("tvaImportationDouane", dDuRecapitulatif(c));
  const g = apres("tvaCollecteeTravaux", nombre(c.tvaCollecteeTravaux));

  const egalites: Egalite[] = [];
  if (mc != null && mc > 0) {
    if (b == null || d == null) {
      egalites.push({ type: "cordon_incomplet", manque: b == null ? "b" : "d" });
    } else {
      const somme = b + (cons ?? 0) + d;
      egalites.push({ type: "cordon", mc, b, c: cons ?? 0, d, somme, ok: Math.abs(somme - mc) <= TOLERANCE_MRU });
    }
  }
  // Comme le serveur : la TVA nette ne concerne que les dossiers avec un crédit intérieur.
  if (g != null && d != null && mt != null && mt > 0) {
    const net = g - d;
    egalites.push({ type: "tva", mt, g, d, net, ok: Math.abs(net - mt) <= TOLERANCE_MRU });
  }

  const touche = modifies.some((k) => CHAMPS_RECAPITULATIF.includes(k));
  const respectees = egalites.every((e) => e.type !== "cordon_incomplet" && e.ok);
  return {
    egalites,
    touche,
    bloquant: touche && !respectees,
    montantsDesSoldes: modifies.some((k) => CHAMPS_DES_SOLDES.includes(k)),
  };
}

const t = (key: string, options?: Record<string, unknown>) => i18n.t(`common:admin_correction.${key}`, options);
const mru = (n: number) => formatNumber(n, { maximumFractionDigits: 2 });

/**
 * Champs de la carte, avec les liens expliqués sous chaque champ.
 * Dès qu'une utilisation existe (ou que ce n'est pas vérifiable), le montant cordon, la TVA
 * intérieure et (d) sont figés ; (b) et (c) ne se corrigent plus qu'ensemble, et (g) n'a plus
 * qu'une valeur possible.
 */
export function champsCorrectionCertificat(c: CertificatCreditDto, presence: UtilisationPresence): AdminCorrectionField[] {
  const verrou = (key: string) => !canCorrectCertificatField(key, presence);
  const motifVerrou = i18n.t(`common:editability.${presence === "present" ? "quota_used" : "usage_unknown"}`);
  const figes = presence !== "none";

  const d = dDuRecapitulatif(c);
  const mc = nombre(c.montantCordon);
  const mt = nombre(c.montantTVAInterieure);
  const g = nombre(c.tvaCollecteeTravaux);
  const sommeBC = figes && mc != null && mc > 0 && d != null ? mc - d : null;
  const gAttendu = figes && mt != null && mt > 0 && d != null ? mt + d : null;
  const gFige = gAttendu != null && g != null && Math.abs(g - gAttendu) <= TOLERANCE_MRU;
  const lienBC = sommeBC != null ? t("lien.b_c_ensemble", { somme: mru(sommeBC) }) : undefined;

  return [
    { key: "dateValidite", label: t("champs.date_validite"), type: "date", value: c.dateValidite ?? "" },
    {
      key: "montantCordon", label: t("champs.montant_cordon"), type: "number", value: c.montantCordon ?? "",
      disabled: verrou("montantCordon"), hint: verrou("montantCordon") ? motifVerrou : t("lien.cordon"),
    },
    {
      key: "montantTVAInterieure", label: t("champs.montant_tva_interieure"), type: "number", value: c.montantTVAInterieure ?? "",
      disabled: verrou("montantTVAInterieure"), hint: verrou("montantTVAInterieure") ? motifVerrou : t("lien.tva_interieure"),
    },
    { key: "valeurDouaneFournitures", label: t("champs.a"), type: "number", value: c.valeurDouaneFournitures ?? "" },
    { key: "droitsEtTaxesDouaneHorsTva", label: t("champs.b"), type: "number", value: c.droitsEtTaxesDouaneHorsTva ?? "", hint: lienBC },
    { key: "taxesConsommation", label: t("champs.c"), type: "number", value: c.taxesConsommation ?? "", hint: lienBC },
    {
      // L'accord, pas le restant : c'est la valeur des égalités (le restant baisse à chaque liquidation).
      key: "tvaImportationDouane", label: t("champs.d"), type: "number", value: d ?? "",
      disabled: verrou("tvaImportationDouane"), hint: verrou("tvaImportationDouane") ? motifVerrou : undefined,
    },
    { key: "montantMarcheHt", label: t("champs.f"), type: "number", value: c.montantMarcheHt ?? "" },
    {
      key: "tvaCollecteeTravaux", label: t("champs.g"), type: "number", value: c.tvaCollecteeTravaux ?? "",
      disabled: gFige,
      hint: gAttendu == null ? undefined : t(gFige ? "lien.g_fige" : "lien.g_attendu", { montant: mru(gAttendu) }),
    },
  ];
}

/** Contrôle affiché dans la carte, recalculé à chaque saisie. */
export function controleCorrectionCertificat(c: RecapCertificat) {
  return (values: Record<string, string>, modifies: readonly string[]): ControleCorrection | null => {
    const r = controlerRecapitulatif(c, values, modifies);
    if (r.egalites.length === 0) return null;
    const lignes = r.egalites.map((e) => {
      if (e.type === "cordon_incomplet") {
        return { ok: false, texte: t("controle.cordon_incomplet", { ligne: e.manque === "b" ? "(b)" : "(d)" }) };
      }
      if (e.type === "cordon") {
        return {
          ok: e.ok,
          texte: t(e.ok ? "controle.cordon_ok" : "controle.cordon_ecart", {
            mc: mru(e.mc), b: mru(e.b), c: mru(e.c), d: mru(e.d), somme: mru(e.somme), ecart: mru(Math.abs(e.mc - e.somme)),
          }),
        };
      }
      return {
        ok: e.ok,
        texte: t(e.ok ? "controle.tva_ok" : "controle.tva_ecart", {
          mt: mru(e.mt), g: mru(e.g), d: mru(e.d), net: mru(e.net), ecart: mru(Math.abs(e.mt - e.net)),
        }),
      };
    });
    return {
      lignes,
      erreur: r.bloquant ? t("controle.bloquant") : null,
      note: r.montantsDesSoldes ? t("controle.soldes_non_recalcules") : null,
    };
  };
}
