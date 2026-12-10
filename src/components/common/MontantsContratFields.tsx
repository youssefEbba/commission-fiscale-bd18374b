import { useTranslation } from "react-i18next";
import { Label } from "@/components/ui/label";
import { DecimalInput } from "@/components/ui/decimal-input";
import { erreurMontants, saisirMontant, type ChampMontant, type MontantsContrat } from "@/lib/montantsContrat";
import { cn } from "@/lib/utils";

/**
 * Montant HT, montant du crédit d'impôt et montant TTC d'un contrat : HT + crédit = TTC.
 * Deux montants saisis remplissent le troisième ; trois montants discordants affichent l'erreur.
 */
export function MontantsContratFields({ idPrefix, value, onChange, htRequired, labelClassName, disabled }: {
  idPrefix: string;
  value: MontantsContrat;
  onChange: (next: MontantsContrat) => void;
  htRequired?: boolean;
  labelClassName?: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation(["marches"]);
  const erreur = erreurMontants(value);
  const champs: { k: ChampMontant; label: string }[] = [
    { k: "ht", label: `${t("marches:montants.ht")}${htRequired ? " *" : ""}` },
    { k: "credit", label: t("marches:montants.credit") },
    { k: "ttc", label: t("marches:montants.ttc") },
  ];
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {champs.map(({ k, label }) => (
          <div key={k} className="space-y-1">
            <Label htmlFor={`${idPrefix}-${k}`} className={labelClassName}>{label}</Label>
            <DecimalInput
              id={`${idPrefix}-${k}`}
              value={value[k] ?? null}
              disabled={disabled}
              aria-invalid={!!erreur || undefined}
              className={cn(erreur && "border-destructive")}
              onValueChange={(n) => onChange(saisirMontant(value, k, n))}
            />
            {!value.saisis.includes(k) && value[k] != null && (
              <p className="text-[11px] text-muted-foreground">{t("marches:montants.calcule")}</p>
            )}
          </div>
        ))}
      </div>
      {erreur && <p role="alert" className="text-xs text-destructive">{t(`marches:montants.erreur_${erreur}`)}</p>}
    </div>
  );
}
