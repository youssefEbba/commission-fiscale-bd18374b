import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useAuth } from "@/contexts/AuthContext";
import { useArchiveRefs } from "@/hooks/useArchiveRefs";
import { archiveRattachementApi, formatApiErrorMessage, type ArchiveEntite, type CreditARattacherDto } from "@/lib/api";
import { autoriteOptions, conventionOptions, entrepriseOptions, marcheOptions } from "@/lib/archiveCreditGestion";
import {
  buildCompletionBody,
  COMPLETION_VIDE,
  completionVide,
  estNifDifferent,
  reprisParMarche,
  type CibleRattachement,
  type CompletionForm,
} from "@/lib/archiveReprise";

/**
 * Rattacher les entités qui manquent à un crédit repris : seuls leurs champs s'affichent, avec les
 * listes de choix existantes. Un marché choisi apporte son autorité et sa convention. Si l'entreprise
 * choisie n'a pas le NIF du crédit (409 NIF_DIFFERENT), l'opérateur peut confirmer.
 */
export function RattacherCreditDialog({ cible, onClose, onDone }: {
  cible: CibleRattachement;
  onClose: () => void;
  onDone: (ligne: CreditARattacherDto) => void;
}) {
  const { t } = useTranslation(["archive", "common"]);
  const { user } = useAuth();
  const refs = useArchiveRefs(user);
  const [form, setForm] = useState<CompletionForm>(COMPLETION_VIDE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nifDifferent, setNifDifferent] = useState<string | null>(null);
  const manque = (e: ArchiveEntite) => cible.manquants.includes(e);

  const set = (patch: Partial<CompletionForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setNifDifferent(null);
    setError(null);
  };

  const entOpts = useMemo(() => entrepriseOptions(refs.entreprises), [refs.entreprises]);
  const acOpts = useMemo(() => autoriteOptions(refs.autorites), [refs.autorites]);
  const convOpts = useMemo(() => conventionOptions(refs.conventions, form.autoriteContractanteId), [refs.conventions, form.autoriteContractanteId]);
  const marOpts = useMemo(() => marcheOptions(refs.marches, form.conventionId), [refs.marches, form.conventionId]);

  const envoyer = async (confirmer: boolean) => {
    if (saving || completionVide(form, cible.manquants)) return;
    setSaving(true);
    setError(null);
    try {
      onDone(await archiveRattachementApi.completer(cible.certificatId, buildCompletionBody(form, cible.manquants, confirmer)));
    } catch (e) {
      const message = formatApiErrorMessage(e, t("archive:rattacher.erreur"));
      if (!confirmer && estNifDifferent(e)) setNifDifferent(message);
      else setError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("archive:rattacher.titre", { reference: cible.reference || "—" })}</DialogTitle>
          <DialogDescription>
            {cible.nif ? t("archive:rattacher.desc_nif", { nif: cible.nif }) : t("archive:rattacher.desc")}
          </DialogDescription>
        </DialogHeader>

        {cible.manquants.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("archive:rattacher.rien")}</p>
        ) : (
          <div className="space-y-4">
            {manque("ENTREPRISE") && (
              <div className="space-y-1.5">
                <Label>{t("archive:entreprise")}</Label>
                <SearchableSelect options={entOpts} value={form.entrepriseId} onValueChange={(v) => set({ entrepriseId: v })}
                  placeholder={t("archive:select_entreprise")} loading={refs.loading.entreprise} disabled={saving} clearable />
              </div>
            )}
            {manque("MARCHE") && (
              <div className="space-y-1.5">
                <Label>{t("archive:marche")}</Label>
                <SearchableSelect options={marOpts} value={form.marcheId} onValueChange={(v) => set({ marcheId: v })}
                  placeholder={t("archive:select_marche")} loading={refs.loading.marche} disabled={saving} clearable />
                {form.marcheId && (manque("AUTORITE") || manque("CONVENTION")) && (
                  <p className="text-xs text-muted-foreground">{t("archive:rattacher.marche_apporte")}</p>
                )}
              </div>
            )}
            {manque("AUTORITE") && !reprisParMarche(form, "autoriteContractanteId") && (
              <div className="space-y-1.5">
                <Label>{t("archive:autorite")}</Label>
                <SearchableSelect options={acOpts} value={form.autoriteContractanteId}
                  onValueChange={(v) => set(v === form.autoriteContractanteId ? {} : { autoriteContractanteId: v, conventionId: "" })}
                  placeholder={t("archive:select_autorite")} loading={refs.loading.autorite} disabled={saving} clearable />
              </div>
            )}
            {manque("CONVENTION") && !reprisParMarche(form, "conventionId") && (
              <div className="space-y-1.5">
                <Label>{t("archive:convention")}</Label>
                <SearchableSelect options={convOpts} value={form.conventionId} onValueChange={(v) => set({ conventionId: v })}
                  placeholder={t("archive:select_convention")} loading={refs.loading.convention} disabled={saving} clearable />
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t("archive:rattacher.partiel")}</p>
          </div>
        )}

        {nifDifferent && (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="whitespace-pre-wrap">{nifDifferent}</AlertDescription>
          </Alert>
        )}
        {error && <p role="alert" className="text-sm text-destructive whitespace-pre-wrap">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>{t("common:actions.cancel")}</Button>
          {nifDifferent ? (
            <Button className="bg-amber-600 hover:bg-amber-700" onClick={() => void envoyer(true)} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 me-2 animate-spin" />}
              {t("archive:rattacher.quand_meme")}
            </Button>
          ) : (
            <Button onClick={() => void envoyer(false)} disabled={saving || completionVide(form, cible.manquants)}>
              {saving && <Loader2 className="h-4 w-4 me-2 animate-spin" />}
              {t("archive:rattacher.bouton")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
