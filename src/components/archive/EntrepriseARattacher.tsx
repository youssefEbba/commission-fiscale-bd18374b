import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ArchiveEntite } from "@/lib/api";
import { entitesARattacher, entrepriseARattacher } from "@/lib/archiveReprise";

type CreditEntites = {
  entrepriseId?: number | null;
  entrepriseRaisonSociale?: string | null;
  entrepriseNom?: string | null;
  nifArchive?: string | null;
  entitesManquantes?: readonly ArchiveEntite[] | null;
};

/** Raison sociale du titulaire, ou « Entreprise à rattacher (NIF …) » pour un crédit repris sans entreprise. */
export function EntrepriseARattacher({ credit: c }: { credit: CreditEntites }) {
  const { t } = useTranslation("archive");
  if (!entrepriseARattacher(c)) return <>{c.entrepriseRaisonSociale || c.entrepriseNom || "—"}</>;
  return (
    <span className="text-amber-800 dark:text-amber-200">
      {c.nifArchive ? t("reprise.entreprise_a_rattacher_nif", { nif: c.nifArchive }) : t("reprise.entreprise_a_rattacher")}
    </span>
  );
}

/** Badge « À rattacher » d'après les entités manquantes (information, pas une erreur). */
export function RattachementBadge({ credit: c, className }: { credit: CreditEntites; className?: string }) {
  const { t } = useTranslation("archive");
  const manquantes = entitesARattacher(c);
  if (!manquantes.length) return null;
  const detail = manquantes.map((e) => t(`reprise.entite.${e}`)).join(", ");
  return (
    <Badge variant="outline" className={cn("text-[10px] font-normal border-sky-300 text-sky-800 dark:text-sky-200", className)} title={detail}>
      {t("reprise.badge_a_rattacher")}
    </Badge>
  );
}
