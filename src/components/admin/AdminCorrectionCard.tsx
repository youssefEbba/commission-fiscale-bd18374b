import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShieldAlert, Loader2, Lock, CheckCircle2, XCircle, Info } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import {
  adminCorrectionApi,
  ApiRequestError,
  DocumentDto,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { cleanNumeros } from "@/lib/utilisationNumeros";

export type AdminCorrectionEntity = "DEMANDE" | "CERTIFICAT" | "UTILISATION";

export interface AdminCorrectionField {
  /** Clé du champ attendue par l'API (ex. `creditInterieur`). */
  key: string;
  label: string;
  /** `list` : saisie séparée par des virgules, envoyée en tableau (ex. `numerosDeclaration`). */
  type: "text" | "number" | "date" | "list";
  /** Valeur actuelle utilisée comme pré-remplissage et référence de diff. */
  value?: string | number | null;
  /** Explication affichée sous le champ : pourquoi il est figé, ou à quoi il est lié. */
  hint?: string;
  disabled?: boolean;
  /** Longueur maximale (champs texte). */
  maxLength?: number;
}

/** Résultat d'un contrôle en direct des valeurs saisies (ex. égalités du récapitulatif). */
export interface ControleCorrection {
  lignes: { texte: string; ok: boolean }[];
  /** Raison pour laquelle le serveur refuserait la correction : l'envoi est bloqué. */
  erreur: string | null;
  /** Information complémentaire, sans blocage. */
  note?: string | null;
}

interface AdminCorrectionCardProps {
  entity: AdminCorrectionEntity;
  entityId: number;
  /** Champs corrigeables pour cette entité, pré-remplis. */
  fields: AdminCorrectionField[];
  /** Contrôle recalculé à chaque saisie, avec les clés des champs modifiés. */
  controle?: (values: Record<string, string>, modifies: string[]) => ControleCorrection | null;
  /** Documents existants — sert à choisir celui à remplacer. */
  documents?: DocumentDto[];
  /** Codes de documents supplémentaires proposés (types attendus non encore uploadés). */
  extraDocTypes?: string[];
  /** Traduit un code document en libellé lisible. */
  docLabel?: (code: string) => string;
  /** Rechargement de la page appelante après succès. */
  onSuccess: () => void;
  /** Ce que la correction change, quand cela dépend du dossier (sinon, le texte de l'entité). */
  portee?: string;
}

const toInputValue = (v: string | number | null | undefined, type: AdminCorrectionField["type"]) => {
  if (v === null || v === undefined) return "";
  if (type === "date") return String(v).slice(0, 10);
  return String(v);
};

/**
 * Correction administrateur (ADMIN_SI) — disponible à tout moment du workflow,
 * quel que soit le statut de l'entité. Motif obligatoire, journalisé en audit
 * sous l'action ADMIN_CORRECTION.
 */
const AdminCorrectionCard = ({
  entity,
  entityId,
  fields,
  controle,
  documents = [],
  extraDocTypes = [],
  docLabel,
  onSuccess,
  portee,
}: AdminCorrectionCardProps) => {
  const { t } = useTranslation();
  const { hasRole } = useAuth();
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [motif, setMotif] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [docCode, setDocCode] = useState<string>("");
  const [docFile, setDocFile] = useState<File | null>(null);

  const initial = useMemo(() => {
    const map: Record<string, string> = {};
    fields.forEach((f) => { map[f.key] = toInputValue(f.value, f.type); });
    return map;
  }, [fields]);

  const docOptions = useMemo(() => {
    const codes = new Set<string>();
    documents.forEach((d) => {
      const code = d.codeDocument || d.type;
      if (code) codes.add(code);
    });
    extraDocTypes.forEach((c) => c && codes.add(c));
    return Array.from(codes).sort((a, b) =>
      (docLabel?.(a) ?? a).localeCompare(docLabel?.(b) ?? b, "fr", { sensitivity: "base" }),
    );
  }, [documents, extraDocTypes, docLabel]);

  if (!hasRole(["ADMIN_SI"])) return null;

  const openDialog = () => {
    setValues({ ...initial });
    setMotif("");
    setDocCode("");
    setDocFile(null);
    setOpen(true);
  };

  // Seuls les champs réellement modifiés sont envoyés (patch partiel).
  const changedFields = fields.filter((f) => !f.disabled && (values[f.key] ?? "") !== (initial[f.key] ?? ""));
  const etatControle = open && controle ? controle(values, changedFields.map((f) => f.key)) : null;
  const hasDocReplacement = !!docCode && !!docFile;
  const canSubmit = motif.trim().length > 0 && (changedFields.length > 0 || hasDocReplacement) && !etatControle?.erreur;

  const buildPayload = (): Record<string, unknown> => {
    const payload: Record<string, unknown> = {};
    changedFields.forEach((f) => {
      const raw = (values[f.key] ?? "").trim();
      if (raw === "") return;
      payload[f.key] = f.type === "number" ? Number(raw) : f.type === "list" ? cleanNumeros(raw.split(",")) : raw;
    });
    return payload;
  };

  const submit = async () => {
    const trimmedMotif = motif.trim();
    setSubmitting(true);
    try {
      const payload = buildPayload();
      if (Object.keys(payload).length > 0) {
        if (entity === "DEMANDE") await adminCorrectionApi.patchDemande(entityId, trimmedMotif, payload);
        else if (entity === "CERTIFICAT") await adminCorrectionApi.patchCertificat(entityId, trimmedMotif, payload);
        else await adminCorrectionApi.patchUtilisation(entityId, trimmedMotif, payload);
      }
      if (hasDocReplacement && docFile) {
        if (entity === "DEMANDE") await adminCorrectionApi.replaceDemandeDocument(entityId, docCode, trimmedMotif, docFile);
        else if (entity === "CERTIFICAT") await adminCorrectionApi.replaceCertificatDocument(entityId, docCode, trimmedMotif, docFile);
        else await adminCorrectionApi.replaceUtilisationDocument(entityId, docCode, trimmedMotif, docFile);
      }
      toast({
        title: t("common:admin_correction.toast.ok_titre"),
        description: t("common:admin_correction.toast.ok_texte"),
      });
      setConfirmOpen(false);
      setOpen(false);
      onSuccess();
    } catch (err) {
      const apiErr = err instanceof ApiRequestError ? err : null;
      toast({
        title: t(apiErr?.status === 409 ? "common:admin_correction.toast.bloquee" : "common:admin_correction.toast.echec"),
        description: apiErr?.message || t("common:admin_correction.toast.echec_texte"),
        variant: "destructive",
      });
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Card className="border-amber-300/70 bg-amber-50/40 dark:bg-amber-950/10">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            {t("common:admin_correction.titre")}
          </CardTitle>
          <CardDescription>{t("common:admin_correction.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={openDialog}>
            <ShieldAlert className="h-4 w-4 me-2" />
            {t("common:admin_correction.ouvrir")}
          </Button>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={(v) => { if (!submitting) setOpen(v); }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("common:admin_correction.titre")}</DialogTitle>
            <DialogDescription>{t("common:admin_correction.dialogue_description")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Ce que la correction change, et ce qu'elle ne change pas. */}
            <p className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50/60 p-3 text-xs text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{portee ?? t(`common:admin_correction.portee.${entity}`)}</span>
            </p>

            <div className="space-y-2">
              <Label htmlFor="admin-correction-motif">
                {t("common:admin_correction.motif")} <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="admin-correction-motif"
                value={motif}
                onChange={(e) => setMotif(e.target.value)}
                placeholder={t("common:admin_correction.motif_placeholder")}
                rows={3}
              />
            </div>

            {fields.length > 0 && (
              <div className="space-y-3">
                <p className="text-sm font-medium text-foreground">{t("common:admin_correction.informations")}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {fields.map((f) => (
                    <div key={f.key} className="space-y-1.5">
                      <Label htmlFor={`admin-field-${f.key}`} className="flex items-center gap-1.5">
                        {f.disabled && <Lock className="h-3 w-3 text-muted-foreground" aria-hidden />}
                        {f.label}
                      </Label>
                      <Input
                        id={`admin-field-${f.key}`}
                        type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                        value={values[f.key] ?? ""}
                        disabled={f.disabled}
                        step={f.type === "number" ? "0.01" : undefined}
                        maxLength={f.maxLength}
                        aria-describedby={f.hint ? `admin-hint-${f.key}` : undefined}
                        onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      />
                      {f.hint && <p id={`admin-hint-${f.key}`} className="text-xs text-muted-foreground">{f.hint}</p>}
                    </div>
                  ))}
                </div>

                {etatControle && (
                  <div className="space-y-1.5 rounded-md border bg-background p-3" data-testid="admin-correction-controle" aria-live="polite">
                    <p className="text-sm font-medium text-foreground">{t("common:admin_correction.controle.titre")}</p>
                    {etatControle.lignes.map((l, i) => (
                      <p key={i} className={cn("flex items-start gap-2 text-xs", l.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
                        {l.ok
                          ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                          : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />}
                        <span>{l.texte}</span>
                      </p>
                    ))}
                    {etatControle.erreur && <p className="text-xs font-medium text-destructive">{etatControle.erreur}</p>}
                    {etatControle.note && <p className="text-xs text-muted-foreground">{etatControle.note}</p>}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-3">
              <p className="text-sm font-medium text-foreground">{t("common:admin_correction.document.titre")}</p>
              <p className="text-xs text-muted-foreground">{t("common:admin_correction.document.aide")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{t("common:admin_correction.document.type")}</Label>
                  <Select value={docCode} onValueChange={setDocCode}>
                    <SelectTrigger aria-label={t("common:admin_correction.document.type")}>
                      <SelectValue placeholder={t("common:admin_correction.document.type_placeholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {docOptions.length === 0 ? (
                        <SelectItem value="__none" disabled>{t("common:admin_correction.document.aucun")}</SelectItem>
                      ) : docOptions.map((code) => (
                        <SelectItem key={code} value={code}>{docLabel?.(code) ?? code}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="admin-correction-file">{t("common:admin_correction.document.fichier")}</Label>
                  <Input
                    id="admin-correction-file"
                    type="file"
                    onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              {t("common:admin_correction.annuler")}
            </Button>
            <Button onClick={() => setConfirmOpen(true)} disabled={!canSubmit || submitting}>
              {t("common:admin_correction.appliquer")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={(v) => { if (!submitting) setConfirmOpen(v); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("common:admin_correction.confirmation.titre")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("common:admin_correction.confirmation.texte")}
              {changedFields.length > 0 && (
                <>
                  <br />
                  {t("common:admin_correction.confirmation.champs", { liste: changedFields.map((f) => f.label).join(", ") })}
                </>
              )}
              {hasDocReplacement && (
                <>
                  <br />
                  {t("common:admin_correction.confirmation.document", { libelle: docLabel?.(docCode) ?? docCode })}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>{t("common:admin_correction.annuler")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); submit(); }}
              disabled={submitting}
            >
              {submitting && <Loader2 className="h-4 w-4 me-2 animate-spin" />}
              {t("common:admin_correction.confirmation.confirmer")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default AdminCorrectionCard;
