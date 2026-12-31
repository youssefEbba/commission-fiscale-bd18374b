import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatApiErrorMessage, utilisationCreditApi, type UtilisationCreditDto } from "@/lib/api";
import { displayRef } from "@/lib/displayRef";
import { corpsEtapeDirection, motifEtapeValide, type ActeurEtape } from "@/lib/utilisationCircuit";

export type EtapeDirection = "validation_dgd" | "visa_dgi";

/**
 * Circuit « Trésor » : la Douane valide le bulletin (POST /validation-dgd) ou la DGI vise la
 * liquidation de TVA (POST /visa-dgi). Motif facultatif ; obligatoire quand l'administrateur
 * supplée la direction. Le serveur décide (403 / 409 affichés tels quels).
 */
export function EtapeDirectionDialog({ etape, acteur, utilisation: u, onClose, onDone }: {
  etape: EtapeDirection;
  acteur: ActeurEtape;
  utilisation: UtilisationCreditDto;
  onClose: () => void;
  onDone: (next: UtilisationCreditDto) => void;
}) {
  const { t } = useTranslation(["utilisations", "common"]);
  const [motif, setMotif] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const k = `utilisations:etapes_directions.${etape}`;
  const valide = motifEtapeValide(acteur, motif);

  const submit = async () => {
    if (!valide || saving) return;
    setSaving(true);
    setError(null);
    try {
      const body = corpsEtapeDirection(motif);
      onDone(etape === "validation_dgd"
        ? await utilisationCreditApi.validerBulletinDgd(u.id, body)
        : await utilisationCreditApi.viserLiquidationDgi(u.id, body));
    } catch (e) {
      setError(formatApiErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`${k}.titre`, { ref: displayRef(u) })}</DialogTitle>
          <DialogDescription>{t(`${k}.texte`)}</DialogDescription>
        </DialogHeader>
        {acteur === "admin" && (
          <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{t(`${k}.suppleance`)}</p>
        )}
        <div className="space-y-1">
          <Label htmlFor="etape-direction-motif">
            {t("utilisations:etapes_directions.motif")}
            {acteur === "admin" ? " *" : ` ${t("utilisations:etapes_directions.facultatif")}`}
          </Label>
          <Textarea id="etape-direction-motif" value={motif} onChange={(e) => setMotif(e.target.value)} rows={3} />
        </div>
        {error && <p role="alert" className="text-sm text-destructive whitespace-pre-wrap">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>{t("common:actions.cancel")}</Button>
          <Button onClick={submit} disabled={!valide || saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin me-2" />}
            {t(`${k}.bouton`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
