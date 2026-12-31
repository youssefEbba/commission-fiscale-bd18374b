import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Link2, Loader2, RefreshCw, Search } from "lucide-react";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RowNumberCell, RowNumberHead } from "@/components/ui/row-number";
import { useToast } from "@/hooks/use-toast";
import { usePageTitle } from "@/hooks/usePageTitle";
import { formatAmount, formatDate } from "@/i18n/format";
import { cn } from "@/lib/utils";
import { ARCHIVE_ENTITES, archiveRattachementApi, formatApiErrorMessage, type CreditARattacherDto } from "@/lib/api";
import { filtrerARattacher, sansEntreprise, type CibleRattachement, type FiltreEntite } from "@/lib/archiveReprise";
import { isRouteUnavailable } from "@/lib/submission";
import { EntitesARattacherBadges } from "@/components/archive/RepriseBilan";
import { RattacherCreditDialog } from "@/components/archive/RattacherCreditDialog";

const money = (v: number | null | undefined) => (v == null ? "—" : formatAmount(v));

/** « Crédits à rattacher » : crédits repris auxquels il manque l'entreprise, l'autorité, la convention ou le marché. */
const ArchiveRattachements = () => {
  const { t } = useTranslation(["archive", "common"]);
  usePageTitle("archive:rattachements.titre");
  const { toast } = useToast();
  const [rows, setRows] = useState<CreditARattacherDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recherche, setRecherche] = useState("");
  const [filtre, setFiltre] = useState<FiltreEntite>("TOUTES");
  const [cible, setCible] = useState<CibleRattachement | null>(null);
  const [rapprochement, setRapprochement] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    archiveRattachementApi.list()
      .then((v) => setRows(Array.isArray(v) ? v : []))
      .catch((e) => {
        setRows([]);
        setError(isRouteUnavailable(e) ? t("archive:rattachements.indisponible") : formatApiErrorMessage(e, t("archive:rattachements.erreur")));
      })
      .finally(() => setLoading(false));
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const visibles = useMemo(() => filtrerARattacher(rows, recherche, filtre), [rows, recherche, filtre]);

  const rapprocher = async () => {
    setRapprochement(true);
    try {
      const { completes } = await archiveRattachementApi.rapprocher();
      toast({ title: t("archive:rattachements.rapprochement_fait", { count: completes ?? 0 }) });
      load();
    } catch (e) {
      toast({ title: t("common:errors.generic_title"), description: formatApiErrorMessage(e, t("archive:rattachements.erreur")), variant: "destructive" });
    } finally {
      setRapprochement(false);
    }
  };

  /** Ligne à jour : complète, elle quitte la liste. */
  const apresRattachement = (ligne: CreditARattacherDto) => {
    setCible(null);
    setRows((cur) => (ligne.manquants?.length
      ? cur.map((r) => (r.certificatId === ligne.certificatId ? ligne : r))
      : cur.filter((r) => r.certificatId !== ligne.certificatId)));
    toast({ title: ligne.manquants?.length ? t("archive:rattacher.fait_partiel") : t("archive:rattacher.fait") });
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><Link2 className="h-6 w-6 text-primary" />{t("archive:rattachements.titre")}</h1>
            <p className="text-sm text-muted-foreground mt-1">{t("archive:rattachements.sous_titre")}</p>
          </div>
          <Button variant="outline" onClick={() => void rapprocher()} disabled={rapprochement || loading}>
            {rapprochement ? <Loader2 className="h-4 w-4 me-2 animate-spin" /> : <RefreshCw className="h-4 w-4 me-2" />}
            {t("archive:rattachements.rapprocher")}
          </Button>
        </div>

        <Card>
          <CardContent className="pt-6 space-y-4">
            <div className="flex flex-wrap gap-3">
              <div className="relative flex-1 min-w-[16rem]">
                <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input value={recherche} onChange={(e) => setRecherche(e.target.value)} className="ps-9"
                  placeholder={t("archive:rattachements.recherche")} aria-label={t("archive:rattachements.recherche")} />
              </div>
              <Select value={filtre} onValueChange={(v) => setFiltre(v as FiltreEntite)}>
                <SelectTrigger className="w-56" aria-label={t("archive:rattachements.filtre")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="TOUTES">{t("archive:rattachements.filtre_toutes")}</SelectItem>
                  {ARCHIVE_ENTITES.map((e) => <SelectItem key={e} value={e}>{t(`archive:rattachements.filtre_${e}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {error ? (
              <p role="alert" className="text-sm text-destructive whitespace-pre-wrap">{error}</p>
            ) : (
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <RowNumberHead />
                      <TableHead>{t("archive:rattachements.col_credit")}</TableHead>
                      <TableHead>{t("archive:rattachements.col_entreprise")}</TableHead>
                      <TableHead>{t("archive:rattachements.col_marche")}</TableHead>
                      <TableHead className="text-end">{t("archive:rattachements.col_soldes")}</TableHead>
                      <TableHead>{t("archive:rattachements.col_manque")}</TableHead>
                      <TableHead className="text-end">{t("archive:rattachements.col_action")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow><TableCell colSpan={7} className="text-center py-8"><Loader2 className="h-5 w-5 animate-spin inline" /></TableCell></TableRow>
                    ) : visibles.length === 0 ? (
                      <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                        {rows.length === 0 ? t("archive:rattachements.vide") : t("archive:rattachements.aucun_resultat")}
                      </TableCell></TableRow>
                    ) : visibles.map((r, i) => (
                      <TableRow key={r.certificatId} className={cn(sansEntreprise(r) && "bg-amber-50/60 dark:bg-amber-950/20")}>
                        <RowNumberCell n={i + 1} />
                        <TableCell className="whitespace-nowrap">
                          <Link className="text-primary hover:underline" to={`/dashboard/certificats/${r.certificatId}`}>{r.reference || "—"}</Link>
                          {r.dateCredit && <div className="text-xs text-muted-foreground">{formatDate(r.dateCredit)}</div>}
                        </TableCell>
                        <TableCell className="max-w-[16rem] [overflow-wrap:anywhere]">
                          {r.entrepriseRaisonSociale || (
                            <span className="font-medium text-amber-800 dark:text-amber-200">
                              {r.nif ? t("archive:reprise.entreprise_a_rattacher_nif", { nif: r.nif }) : t("archive:reprise.entreprise_a_rattacher")}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[14rem] [overflow-wrap:anywhere]">{r.marcheNumero || r.referenceMarche || "—"}</TableCell>
                        <TableCell className="text-end text-xs tabular-nums whitespace-nowrap">
                          <div>{t("archive:rattachements.solde_douanier", { montant: money(sommeOuNull(r.soldeDroits, r.soldeTvaImportation)) })}</div>
                          <div>{t("archive:rattachements.solde_interieur", { montant: money(r.soldeInterieur) })}</div>
                        </TableCell>
                        <TableCell><EntitesARattacherBadges entites={r.manquants} /></TableCell>
                        <TableCell className="text-end">
                          <Button size="sm" onClick={() => setCible({ certificatId: r.certificatId, reference: r.reference, nif: r.nif, manquants: r.manquants ?? [] })}>
                            {t("archive:rattacher.ouvrir")}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      {cible && <RattacherCreditDialog cible={cible} onClose={() => setCible(null)} onDone={apresRattachement} />}
    </DashboardLayout>
  );
};

/** Solde douanier = droits + TVA à l'importation ; aucun des deux connu → null (« — »). */
function sommeOuNull(a: number | null, b: number | null): number | null {
  if (a == null && b == null) return null;
  return Number(a ?? 0) + Number(b ?? 0);
}

export default ArchiveRattachements;
