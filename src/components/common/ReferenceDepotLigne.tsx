import { useTranslation } from "react-i18next";
import { referenceDepotAffichee } from "@/lib/numerotation";

/** « Référence de dépôt : … » sur une fiche dont la référence de dépôt a été remplacée par le numéro final. */
export function ReferenceDepotLigne({ dossier, className }: {
  dossier: { reference?: string | null; referenceDepot?: string | null } | null | undefined;
  className?: string;
}) {
  const { t } = useTranslation(["common"]);
  const ref = referenceDepotAffichee(dossier);
  if (!ref) return null;
  return (
    <p className={className ?? "text-xs text-muted-foreground mt-0.5"}>
      {t("common:numerotation.reference_depot", { ref })}
    </p>
  );
}
