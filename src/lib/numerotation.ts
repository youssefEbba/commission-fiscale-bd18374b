// Numérotation des dossiers sur le modèle de l'ancienne application (décision de l'utilisatrice) :
// crédit `52/2026` attribué à l'ouverture par le Trésor ; demande de correction `DC 52/2026` ;
// mise en place (même objet que le crédit) affichée `DM 52/2026` ; utilisation `UT 3/52/2026`.
// Avant l'ouverture, les dossiers gardent leur référence de dépôt (`DC-0012-12-2026`, `CR-…`, `DU-…`),
// conservée ensuite dans `referenceDepot`. Le serveur attribue les numéros ; le front ne fait qu'afficher.
import { displayRef, NO_REF } from "@/lib/displayRef";

interface AvecReferences {
  reference?: string | null;
  numero?: string | null;
  referenceDepot?: string | null;
}

/** Numéro de crédit attribué à l'ouverture : `N/AAAA` (archive comprise, sans préfixe). */
export const estNumeroCredit = (ref: string | null | undefined) => !!ref && /^\d+\/\d{4}$/.test(ref.trim());

/** Mise en place : `DM 52/2026` une fois le crédit numéroté, sinon sa référence de dépôt. */
export function refMiseEnPlace(c: AvecReferences | null | undefined): string {
  if (!c) return NO_REF;
  if (estNumeroCredit(c.reference)) return `DM ${c.reference!.trim()}`;
  return c.referenceDepot?.trim() || displayRef(c);
}

/** Référence de dépôt à rappeler sur une fiche, seulement quand elle a été remplacée par le numéro final. */
export function referenceDepotAffichee(x: AvecReferences | null | undefined): string | null {
  const dep = x?.referenceDepot?.trim();
  return dep && dep !== x?.reference?.trim() ? dep : null;
}

/** Référence imprimée sur le reçu de dépôt : celle du dépôt, qui prouve le dépôt. */
export const referencePourRecu = (x: AvecReferences) => x.referenceDepot?.trim() || displayRef(x);

/** Recherche locale : un dossier se retrouve par sa référence finale ou par sa référence de dépôt. */
export function correspondReference(x: AvecReferences, recherche: string): boolean {
  const q = recherche.trim().toLowerCase();
  if (!q) return true;
  return [x.reference, x.referenceDepot, x.numero].some((v) => !!v && v.toLowerCase().includes(q));
}
