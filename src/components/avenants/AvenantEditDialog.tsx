import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { avenantApi, AvenantDto, TypeAvenant, formatApiErrorMessage } from "@/lib/api";
import { TYPES_AVENANT } from "@/lib/avenants";
import { tTypeAvenant } from "@/i18n/enums";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  avenant: AvenantDto;
  onSaved: (a: AvenantDto) => void;
}

const nombre = (v: string): number | null => {
  const n = Number(v.replace(",", "."));
  return v.trim() === "" || Number.isNaN(n) ? null : n;
};

/** Correction d'un avenant par son déposant, tant que la DGTCP ne l'a pas pris en charge. */
export default function AvenantEditDialog({ open, onOpenChange, avenant, onSaved }: Props) {
  const { t } = useTranslation(["modifications", "common"]);
  const today = new Date().toISOString().slice(0, 10);
  const [type, setType] = useState<TypeAvenant>(avenant.type);
  const [motif, setMotif] = useState("");
  const [dateSignature, setDateSignature] = useState("");
  const [ext, setExt] = useState("");
  const [int, setInt] = useState("");
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setType(avenant.type);
    setMotif(avenant.motif ?? "");
    setDateSignature(avenant.dateSignature ? avenant.dateSignature.slice(0, 10) : "");
    setExt(avenant.creditExterieurPropose != null ? String(avenant.creditExterieurPropose) : "");
    setInt(avenant.creditInterieurPropose != null ? String(avenant.creditInterieurPropose) : "");
    setErreur(null);
  }, [open, avenant]);

  const financier = type === "FINANCIER";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!motif.trim()) { setErreur(t("modifications:depot.errors.motif_required")); return; }
    if (dateSignature && dateSignature > today) { setErreur(t("modifications:depot.errors.date_signature_future")); return; }
    const e1 = nombre(ext), i1 = nombre(int);
    if (financier && (e1 == null || i1 == null)) { setErreur(t("modifications:depot.errors.credits_required")); return; }
    if (financier && ((e1 ?? 0) < 0 || (i1 ?? 0) < 0)) { setErreur(t("modifications:depot.errors.credits_negative")); return; }
    setBusy(true);
    setErreur(null);
    try {
      const res = await avenantApi.modifier(avenant.id, {
        type,
        motif: motif.trim(),
        dateSignature: dateSignature ? new Date(`${dateSignature}T00:00:00Z`).toISOString() : null,
        creditExterieurPropose: financier ? e1 : null,
        creditInterieurPropose: financier ? i1 : null,
      });
      onSaved(res);
      onOpenChange(false);
    } catch (err) {
      setErreur(formatApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("modifications:dialogs.modifier_title")}</DialogTitle>
          <DialogDescription>{t("modifications:dialogs.modifier_desc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>{t("modifications:depot.type")} *</Label>
              <Select value={type} onValueChange={(v) => setType(v as TypeAvenant)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TYPES_AVENANT.map((ty) => <SelectItem key={ty} value={ty}>{tTypeAvenant(ty)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="av-edit-date">{t("modifications:depot.date_signature")}</Label>
              <Input id="av-edit-date" type="date" max={today} value={dateSignature} onChange={(e) => setDateSignature(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="av-edit-motif">{t("modifications:depot.motif")} *</Label>
            <Textarea id="av-edit-motif" rows={3} value={motif} onChange={(e) => setMotif(e.target.value)} />
          </div>
          {financier && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-lg border border-border p-3">
              <div className="space-y-1.5">
                <Label htmlFor="av-edit-ext">{t("modifications:depot.credit_exterieur")} *</Label>
                <Input id="av-edit-ext" type="number" min="0" step="0.01" inputMode="decimal" value={ext} onChange={(e) => setExt(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="av-edit-int">{t("modifications:depot.credit_interieur")} *</Label>
                <Input id="av-edit-int" type="number" min="0" step="0.01" inputMode="decimal" value={int} onChange={(e) => setInt(e.target.value)} />
              </div>
            </div>
          )}
          {erreur && <p role="alert" className="text-sm text-destructive whitespace-pre-wrap">{erreur}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>{t("modifications:dialogs.cancel")}</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 me-1 animate-spin" />}{t("common:actions.save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
