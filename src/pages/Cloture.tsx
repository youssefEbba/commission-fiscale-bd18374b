import { useEffect, useState } from "react";
import { RowNumberHead, RowNumberCell } from "@/components/ui/row-number";
import { useTranslation } from "react-i18next";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import { useAuth, AppRole } from "@/contexts/AuthContext";
import {
  clotureCreditApi, ClotureCreditDto, CreateClotureCreditRequest,
  MotifCloture, TypeOperationCloture,
  MOTIF_CLOTURE_LABELS, TYPE_OPERATION_LABELS,
  certificatCreditApi, CertificatCreditDto, type ClotureQueueItemDto, formatApiErrorMessage,
} from "@/lib/api";
import { isRouteUnavailable } from "@/lib/submission";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Archive, Truck, RefreshCw, Loader2, Plus, CheckCircle2, XCircle, Lock, Search, Eye, Undo2,
} from "lucide-react";
import EquipementsBanner from "@/components/equipements/EquipementsBanner";
import { usePageTitle } from "@/hooks/usePageTitle";
import { tMotifCloture, tTypeOperationCloture } from "@/i18n/enums";
import { formatAmount, formatDate, formatDateTime } from "@/i18n/format";
import { MOTIFS_PAR_OPERATION } from "@/lib/api";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

const Cloture = () => {
  const { t } = useTranslation(["cloture", "common", "mise_en_place"]);
  const equipBadge = (on?: boolean | null) => on ? (
    <Badge variant="outline" className="ms-2 border-accent bg-accent/10 text-foreground text-[10px]"><Truck className="h-3 w-3 me-1" />{t("mise_en_place:equipements.badge")}</Badge>
  ) : null;
  usePageTitle("cloture:list.title");
  const { user } = useAuth();
  const role = user?.role as AppRole;
  const { toast } = useToast();

  const approbationBadge = (approuvee: boolean | null | undefined) => {
    if (approuvee === null || approuvee === undefined)
      return <Badge className="bg-yellow-100 text-yellow-800">{t("cloture:approbation.pending")}</Badge>;
    if (approuvee) return <Badge className="bg-green-100 text-green-800">{t("cloture:approbation.approved")}</Badge>;
    return <Badge className="bg-red-100 text-red-800">{t("cloture:approbation.rejected")}</Badge>;
  };

  const [propositions, setPropositions] = useState<ClotureCreditDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  // Approuver, rejeter et finaliser une clôture sont des décisions définitives : confirmation (A37).
  const [aConfirmer, setAConfirmer] = useState<{ p: ClotureCreditDto; action: "valider" | "rejeter" | "finaliser" | "retirer" } | null>(null);

  // File de clôture (GET /clotures-credit/queue) : éléments proposables, détectés en tête.
  const [queue, setQueue] = useState<ClotureQueueItemDto[]>([]);
  const [certificats, setCertificats] = useState<CertificatCreditDto[]>([]);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [showPropose, setShowPropose] = useState(false);
  const [form, setForm] = useState<Partial<CreateClotureCreditRequest>>({});
  const [creating, setCreating] = useState(false);

  const [selected, setSelected] = useState<ClotureCreditDto | null>(null);

  const isDGTCP = role === "DGTCP";
  const isPresident = role === "PRESIDENT";

  const fetchPropositions = async () => {
    setLoading(true);
    try {
      const res = await clotureCreditApi.getPropositions();
      setPropositions(res);
    } catch (e: any) {
      toast({ title: t("cloture:toast.error"), description: e.message || t("cloture:toast.load_error"), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const fetchEligible = async () => {
    setEligibleLoading(true);
    // Les certificats servent au bandeau équipements ; leur échec ne bloque pas la file.
    const certsLoad = certificatCreditApi.getAll().catch(() => [] as CertificatCreditDto[]);
    try {
      let items: ClotureQueueItemDto[];
      try {
        items = await clotureCreditApi.getQueue();
      } catch (e) {
        if (!isRouteUnavailable(e)) throw e;
        // Serveur non redéployé : ancienne liste d'identifiants, indicateurs recalculés depuis les certificats.
        const [ids, certs] = await Promise.all([clotureCreditApi.getEligible(), certsLoad]);
        const today = new Date().toISOString().slice(0, 10);
        items = certs.filter((c) => ids.includes(c.id)).map((c) => {
          const soldesEpuises = (c.soldeCordon ?? 0) <= 0 && (c.soldeTVA ?? 0) <= 0;
          const validiteDepassee = !!c.dateValidite && c.dateValidite.slice(0, 10) < today;
          return {
            certificatCreditId: c.id, reference: c.reference, numero: c.numero, statut: c.statut,
            eligiblePourCloture: true, detecteAutomatiquement: soldesEpuises || validiteDepassee,
            soldesEpuises, validiteDepassee, dateValidite: c.dateValidite,
            soldesRestants: soldesEpuises ? [] : [formatAmount(c.soldeCordon), formatAmount(c.soldeTVA)],
          };
        });
      }
      setQueue(items
        .filter((i) => i.eligiblePourCloture)
        .sort((a, b) => Number(b.detecteAutomatiquement) - Number(a.detecteAutomatiquement)));
    } catch (e) {
      toast({ title: t("cloture:toast.error"), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally {
      setCertificats(await certsLoad);
      setEligibleLoading(false);
    }
  };

  useEffect(() => {
    fetchPropositions();
    if (isDGTCP) fetchEligible();
  }, []);

  const queueLabel = (q: ClotureQueueItemDto) => q.reference || q.numero || "—";
  /** Motif proposable : solde à zéro seulement si soldes épuisés, expiration seulement si validité dépassée. */
  const motifAllowed = (k: MotifCloture, q?: ClotureQueueItemDto) =>
    (!form.typeOperation || MOTIFS_PAR_OPERATION[form.typeOperation].includes(k)) &&
    (!q || (k === "SOLDE_ZERO" ? q.soldesEpuises : k === "EXPIRATION_VALIDITE" ? q.validiteDepassee : true));
  const [confirmPropose, setConfirmPropose] = useState(false);
  const precisionManquante = form.motif === "AUTRE" && !form.precisionMotif?.trim();
  const selectedQueueItem = queue.find((q) => q.certificatCreditId === form.certificatCreditId);

  const handlePropose = async () => {
    if (!form.certificatCreditId || !form.motif || !form.typeOperation || precisionManquante) {
      toast({ title: t("cloture:toast.propose_required_title"), description: t("cloture:toast.propose_required_desc"), variant: "destructive" });
      return;
    }
    setCreating(true);
    try {
      const body: CreateClotureCreditRequest = {
        certificatCreditId: form.certificatCreditId,
        motif: form.motif,
        typeOperation: form.typeOperation,
        ...(form.precisionMotif?.trim() ? { precisionMotif: form.precisionMotif.trim() } : {}),
      };
      await clotureCreditApi.proposer(body);
      toast({ title: t("cloture:toast.propose_success") });
      setShowPropose(false);
      setForm({});
      fetchPropositions();
      fetchEligible();
    } catch (e: any) {
      toast({ title: t("cloture:toast.error"), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally {
      setCreating(false);
      setConfirmPropose(false);
    }
  };

  const handleAction = async (id: number, action: "valider" | "rejeter" | "finaliser" | "retirer") => {
    setActionLoading(id);
    try {
      if (action === "valider") await clotureCreditApi.valider(id);
      else if (action === "rejeter") await clotureCreditApi.rejeter(id);
      else if (action === "retirer") await clotureCreditApi.retirer(id);
      else await clotureCreditApi.finaliser(id);
      toast({
        title:
          action === "valider"
            ? t("cloture:toast.approved")
            : action === "rejeter"
              ? t("cloture:toast.rejected")
              : action === "retirer"
                ? t("cloture:toast.retiree")
                : t("cloture:toast.finalized"),
      });
      fetchPropositions();
      if (action === "retirer" && isDGTCP) fetchEligible();
    } catch (e: any) {
      toast({ title: t("cloture:toast.error"), description: e.message, variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Archive className="h-6 w-6 text-primary" /> {t("cloture:list.title")}
            </h1>
            <p className="text-muted-foreground text-sm mt-1">{t("cloture:list.subtitle")}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => { fetchPropositions(); if (isDGTCP) fetchEligible(); }}>
              <RefreshCw className="h-4 w-4 me-1" /> {t("cloture:list.refresh")}
            </Button>
            {isDGTCP && (
              <Button size="sm" onClick={() => setShowPropose(true)}>
                <Plus className="h-4 w-4 me-1" /> {t("cloture:list.propose")}
              </Button>
            )}
          </div>
        </div>

        {/* DGTCP: Eligible certificates */}
        {isDGTCP && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Search className="h-4 w-4" /> {t("cloture:list.eligible.title")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {eligibleLoading ? (
                <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
              ) : queue.length === 0 ? (
                <p className="text-muted-foreground text-sm text-center py-4">{t("cloture:list.eligible.empty")}</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow><RowNumberHead />
                      <TableHead>{t("cloture:list.eligible.columns.numero")}</TableHead>
                      <TableHead>{t("cloture:list.eligible.columns.soldes")}</TableHead>
                      <TableHead>{t("cloture:list.eligible.columns.date_validite")}</TableHead>
                      <TableHead className="text-end">{t("cloture:list.eligible.columns.action")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {queue.map((q, rowIdx) => (
                      <TableRow key={q.certificatCreditId} className={q.detecteAutomatiquement ? "bg-accent/5" : undefined}>
                        <RowNumberCell n={rowIdx + 1} />
                        <TableCell className="font-medium">
                          {queueLabel(q)}
                          {equipBadge(certificats.find((c) => c.id === q.certificatCreditId)?.equipementsPresents)}
                          {q.detecteAutomatiquement && <Badge variant="secondary" className="ms-2 text-[10px]">{t("cloture:list.eligible.auto_badge")}</Badge>}
                        </TableCell>
                        <TableCell className="text-sm">
                          {q.soldesEpuises ? t("cloture:list.eligible.soldes_epuises") : (q.soldesRestants?.length ? q.soldesRestants.join(" · ") : "—")}
                        </TableCell>
                        <TableCell>
                          {formatDate(q.dateValidite)}
                          {q.validiteDepassee && <Badge variant="outline" className="ms-2 text-[10px]">{t("cloture:list.eligible.validite_depassee")}</Badge>}
                        </TableCell>
                        <TableCell className="text-end">
                          <Button size="sm" variant="outline" onClick={() => {
                            setForm({ certificatCreditId: q.certificatCreditId });
                            setShowPropose(true);
                          }}>
                            <Plus className="h-3 w-3 me-1" /> {t("cloture:list.eligible.propose_btn")}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        )}

        {/* Propositions list */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              {isPresident ? t("cloture:list.propositions.title_president") : t("cloture:list.propositions.title_default")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : propositions.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-6">{t("cloture:list.propositions.empty")}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow><RowNumberHead />
                    <TableHead>{t("cloture:list.propositions.columns.id")}</TableHead>
                    <TableHead>{t("cloture:list.propositions.columns.certificat")}</TableHead>
                    <TableHead>{t("cloture:list.propositions.columns.type")}</TableHead>
                    <TableHead>{t("cloture:list.propositions.columns.motif")}</TableHead>
                    <TableHead>{t("cloture:list.propositions.columns.solde_restant")}</TableHead>
                    <TableHead>{t("cloture:list.propositions.columns.date_proposition")}</TableHead>
                    <TableHead>{t("cloture:list.propositions.columns.statut")}</TableHead>
                    <TableHead className="text-end">{t("cloture:list.propositions.columns.actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {propositions.map((p, rowIdx) => (
                    <TableRow key={p.id}>
                      <RowNumberCell n={rowIdx + 1} />
                      <TableCell className="font-medium whitespace-nowrap">{p.reference || "—"}</TableCell>
                      <TableCell className="font-medium">{p.certificatReference || p.certificatNumero || "—"}{equipBadge(p.equipementsPresents)}</TableCell>
                      <TableCell>
                        <Badge variant={p.typeOperation === "ANNULATION" ? "destructive" : "secondary"}>
                          {tTypeOperationCloture(p.typeOperation)}
                        </Badge>
                      </TableCell>
                      <TableCell>{tMotifCloture(p.motif)}</TableCell>
                      <TableCell>{formatAmount(p.soldeRestant)}</TableCell>
                      <TableCell>{formatDate(p.dateProposition)}</TableCell>
                      <TableCell>{approbationBadge(p.approuvee)}</TableCell>
                      <TableCell className="text-end">
                        <div className="flex gap-1 justify-end" onClick={(e) => e.stopPropagation()}>
                          <Button size="sm" variant="ghost" onClick={() => setSelected(p)}>
                            <Eye className="h-4 w-4" />
                          </Button>
                          {isPresident && p.approuvee === null && (
                            <>
                              <Button size="sm" variant="default" disabled={actionLoading === p.id}
                                onClick={() => p.equipementsPresents ? setSelected(p) : setAConfirmer({ p, action: "valider" })} title={t("cloture:step2.approve")}>
                                {actionLoading === p.id ? <Loader2 className="h-4 w-4 animate-spin me-1" /> : <CheckCircle2 className="h-4 w-4 me-1" />} {t("cloture:step2.approve")}
                              </Button>
                              <Button size="sm" variant="destructive" disabled={actionLoading === p.id}
                                onClick={() => setAConfirmer({ p, action: "rejeter" })} title={t("cloture:step2.reject")}>
                                <XCircle className="h-4 w-4 me-1" /> {t("cloture:step2.reject")}
                              </Button>
                            </>
                          )}
                          {/* Tant que le Président n'a pas tranché, la DGTCP peut retirer sa proposition. */}
                          {isDGTCP && (p.approuvee === null || p.approuvee === undefined) && !p.dateCloture && (
                            <Button size="sm" variant="outline" disabled={actionLoading === p.id}
                              onClick={() => setAConfirmer({ p, action: "retirer" })}>
                              <Undo2 className="h-4 w-4 me-1" /> {t("cloture:actions_retrait.retirer")}
                            </Button>
                          )}
                          {isDGTCP && p.approuvee === true && !p.dateCloture && (
                            <Button size="sm" variant="default" disabled={actionLoading === p.id}
                              onClick={() => p.equipementsPresents ? setSelected(p) : setAConfirmer({ p, action: "finaliser" })}>
                              {actionLoading === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Lock className="h-4 w-4 me-1" /> {t("cloture:step3.finalize")}</>}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* Propose dialog (DGTCP) */}
        <Dialog open={showPropose} onOpenChange={setShowPropose}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("cloture:step1.title")}</DialogTitle>
              <DialogDescription>{t("cloture:step1.description")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label>{t("cloture:step1.certificat_label")}</Label>
                <SearchableSelect
                  value={form.certificatCreditId?.toString() || ""}
                  onValueChange={(v) => {
                    const q = queue.find((i) => i.certificatCreditId === Number(v));
                    setForm({ ...form, certificatCreditId: Number(v), motif: form.motif && motifAllowed(form.motif, q) ? form.motif : undefined });
                  }}
                  placeholder={t("cloture:step1.certificat_placeholder")}
                  searchPlaceholder={t("cloture:step1.certificat_search")}
                  options={queue.map((q) => ({
                    value: q.certificatCreditId.toString(),
                    label: q.detecteAutomatiquement ? `${queueLabel(q)} — ${t("cloture:list.eligible.auto_badge")}` : queueLabel(q),
                    keywords: `${q.reference || ""} ${q.numero || ""}`,
                  }))}
                />
              </div>
              <div>
                <Label>{t("cloture:step1.type_label")}</Label>
                <Select value={form.typeOperation || ""} onValueChange={(v) => setForm({ ...form, typeOperation: v as TypeOperationCloture, motif: form.motif && MOTIFS_PAR_OPERATION[v as TypeOperationCloture].includes(form.motif) ? form.motif : undefined })}>
                  <SelectTrigger><SelectValue placeholder={t("cloture:step1.type_placeholder")} /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(TYPE_OPERATION_LABELS) as TypeOperationCloture[]).map((k) => (
                      <SelectItem key={k} value={k}>{tTypeOperationCloture(k)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{t("cloture:step1.motif_label")}</Label>
                <Select value={form.motif || ""} onValueChange={(v) => setForm({ ...form, motif: v as MotifCloture })}>
                  <SelectTrigger><SelectValue placeholder={t("cloture:step1.motif_placeholder")} /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(MOTIF_CLOTURE_LABELS) as MotifCloture[]).filter((k) => motifAllowed(k, selectedQueueItem)).map((k) => (
                      <SelectItem key={k} value={k}>{tMotifCloture(k)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.motif === "AUTRE" && (
                  <div className="mt-2 space-y-1">
                    <Label htmlFor="cloture-precision">{t("cloture:step1.precision_label")} *</Label>
                    <Textarea id="cloture-precision" rows={2} value={form.precisionMotif || ""} onChange={(e) => setForm({ ...form, precisionMotif: e.target.value })} />
                  </div>
                )}
                {selectedQueueItem && !selectedQueueItem.soldesEpuises && (
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("cloture:step1.soldes_restants", { list: selectedQueueItem.soldesRestants?.join(" · ") || "—" })}
                  </p>
                )}
              </div>
              {(() => {
                const cert = certificats.find((c) => c.id === form.certificatCreditId);
                return cert ? <EquipementsBanner variant="cloture" present={cert.equipementsPresents} demandeId={cert.demandeCorrectionId} certificatId={cert.id} /> : null;
              })()}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowPropose(false)}>{t("cloture:step1.cancel")}</Button>
              <Button onClick={() => setConfirmPropose(true)} disabled={creating || !form.certificatCreditId || !form.motif || !form.typeOperation || precisionManquante}>
                {creating ? <Loader2 className="h-4 w-4 animate-spin me-1" /> : <Plus className="h-4 w-4 me-1" />}
                {t("cloture:step1.submit")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog open={confirmPropose} onOpenChange={(o) => { if (!creating) setConfirmPropose(o); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("cloture:step1.confirm_title", { operation: form.typeOperation ? tTypeOperationCloture(form.typeOperation) : "" })}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("cloture:step1.confirm_desc", { credit: selectedQueueItem ? queueLabel(selectedQueueItem) : "—", motif: form.motif ? tMotifCloture(form.motif) : "—" })}
                {selectedQueueItem && !selectedQueueItem.soldesEpuises && (
                  <span className="block mt-2 font-medium text-foreground">{t("cloture:step1.soldes_restants", { list: selectedQueueItem.soldesRestants?.join(" · ") || "—" })}</span>
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={creating}>{t("common:actions.cancel")}</AlertDialogCancel>
              <AlertDialogAction disabled={creating} onClick={(e) => { e.preventDefault(); void handlePropose(); }}>
                {creating && <Loader2 className="h-4 w-4 animate-spin me-1" />} {t("cloture:step1.submit")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Detail dialog */}
        <Dialog open={!!selected} onOpenChange={() => setSelected(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("cloture:detail.title", { ref: selected?.reference || "—" })}</DialogTitle>
            </DialogHeader>
            {selected && (
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div><span className="text-muted-foreground">{t("cloture:detail.certificat")}</span> <span className="font-medium">{selected.certificatReference || selected.certificatNumero || "—"}</span></div>
                  <div><span className="text-muted-foreground">{t("cloture:detail.type")}</span> <Badge variant={selected.typeOperation === "ANNULATION" ? "destructive" : "secondary"}>{tTypeOperationCloture(selected.typeOperation)}</Badge></div>
                  <div><span className="text-muted-foreground">{t("cloture:detail.motif")}</span> <span className="font-medium">{tMotifCloture(selected.motif)}</span></div>
                  <div><span className="text-muted-foreground">{t("cloture:detail.solde_restant")}</span> <span className="font-medium">{formatAmount(selected.soldeRestant)}</span></div>
                  <div><span className="text-muted-foreground">{t("cloture:detail.proposition")}</span> <span>{formatDateTime(selected.dateProposition)}</span></div>
                  <div><span className="text-muted-foreground">{t("cloture:detail.cloture")}</span> <span>{selected.dateCloture ? formatDateTime(selected.dateCloture) : t("cloture:detail.cloture_not_done")}</span></div>
                </div>
                <div className="pt-2">
                  <span className="text-muted-foreground">{t("cloture:detail.approbation")}</span> {approbationBadge(selected.approuvee)}
                </div>
                <EquipementsBanner variant="cloture" present={selected.equipementsPresents} certificatId={selected.certificatCreditId} />
                {((isPresident && selected.approuvee === null) || (isDGTCP && selected.approuvee === true && !selected.dateCloture)) && (
                  <DialogFooter className="pt-2">
                    {isPresident && selected.approuvee === null ? (
                      <>
                        <Button variant="destructive" disabled={actionLoading === selected.id} onClick={async () => { await handleAction(selected.id, "rejeter"); setSelected(null); }}>
                          <XCircle className="h-4 w-4 me-1" /> {t("cloture:step2.reject")}
                        </Button>
                        <Button disabled={actionLoading === selected.id} onClick={async () => { await handleAction(selected.id, "valider"); setSelected(null); }}>
                          {actionLoading === selected.id ? <Loader2 className="h-4 w-4 animate-spin me-1" /> : <CheckCircle2 className="h-4 w-4 me-1" />} {t("cloture:step2.approve")}
                        </Button>
                      </>
                    ) : (
                      <Button disabled={actionLoading === selected.id} onClick={async () => { await handleAction(selected.id, "finaliser"); setSelected(null); }}>
                        {actionLoading === selected.id ? <Loader2 className="h-4 w-4 animate-spin me-1" /> : <Lock className="h-4 w-4 me-1" />} {t("cloture:step3.finalize")}
                      </Button>
                    )}
                  </DialogFooter>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
      <Dialog open={!!aConfirmer} onOpenChange={(o) => { if (!o) setAConfirmer(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{aConfirmer ? t(`cloture:confirm_dialog.${aConfirmer.action}.title`) : ""}</DialogTitle>
            <DialogDescription>
              {aConfirmer ? t(`cloture:confirm_dialog.${aConfirmer.action}.desc`, {
                credit: aConfirmer.p.certificatReference || aConfirmer.p.certificatNumero || "—",
                solde: formatAmount(aConfirmer.p.soldeRestant),
              }) : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAConfirmer(null)}>{t("common:actions.cancel")}</Button>
            <Button variant={aConfirmer?.action === "rejeter" || aConfirmer?.action === "retirer" ? "destructive" : "default"} disabled={!aConfirmer || actionLoading === aConfirmer.p.id}
              onClick={async () => { const c = aConfirmer; setAConfirmer(null); if (c) await handleAction(c.p.id, c.action); }}>
              {aConfirmer ? t(`cloture:confirm_dialog.${aConfirmer.action}.btn`) : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
};

export default Cloture;
