import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import { RowNumberHead, RowNumberCell } from "@/components/ui/row-number";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Coins, Loader2, Pencil, Power, RefreshCw } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePageTitle } from "@/hooks/usePageTitle";
import { showApiError, showSuccess } from "@/lib/feedback";
import { bailleurApi, deviseApi, estActif, formatApiErrorMessage, type BailleurDto, type DeviseDto } from "@/lib/api";
import BailleurFormDialog from "@/components/conventions/BailleurFormDialog";

const trier = <T,>(l: T[], cle: (x: T) => string) =>
  [...l].sort((a, b) => cle(a).localeCompare(cle(b), "fr", { sensitivity: "base" }));

/**
 * Devises et bailleurs : modifier, désactiver, réactiver. Désactiver retire l'élément des listes de
 * choix sans toucher aux conventions qui le citent. Le code d'une devise ne se modifie pas.
 */
const ReferentielFinancement = () => {
  const { t } = useTranslation(["referentiel", "common"]);
  usePageTitle("referentiel:financement.title");
  const { hasPermission } = useAuth();
  const gereDevises = hasPermission("devise.update");
  const gereBailleurs = hasPermission("bailleur.update");

  const [devises, setDevises] = useState<DeviseDto[]>([]);
  const [bailleurs, setBailleurs] = useState<BailleurDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [basculeEnCours, setBasculeEnCours] = useState<string | null>(null);

  const [devise, setDevise] = useState<DeviseDto | null>(null);
  const [formDevise, setFormDevise] = useState({ libelle: "", symbole: "" });
  const [saving, setSaving] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [bailleur, setBailleur] = useState<BailleurDto | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [d, b] = await Promise.all([deviseApi.getAll(), bailleurApi.getAll()]);
      setDevises(trier(d, (x) => x.code));
      setBailleurs(trier(b, (x) => x.nom));
    } catch (e) {
      showApiError(e);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const basculer = async (genre: "devise" | "bailleur", id: number, actif: boolean) => {
    setBasculeEnCours(`${genre}-${id}`);
    try {
      if (genre === "devise") await deviseApi.setActif(id, actif);
      else await bailleurApi.setActif(id, actif);
      showSuccess(actif ? t("referentiel:financement.reactive") : t("referentiel:financement.desactive"));
      await load();
    } catch (e) {
      showApiError(e);
    } finally {
      setBasculeEnCours(null);
    }
  };

  const ouvrirDevise = (d: DeviseDto) => {
    setDevise(d);
    setFormDevise({ libelle: d.libelle, symbole: d.symbole ?? "" });
    setErreur(null);
  };

  const enregistrerDevise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devise) return;
    setSaving(true);
    setErreur(null);
    try {
      await deviseApi.update(devise.id, { libelle: formDevise.libelle.trim(), symbole: formDevise.symbole.trim() || null });
      showSuccess(t("referentiel:financement.enregistre"));
      setDevise(null);
      await load();
    } catch (e2) {
      setErreur(formatApiErrorMessage(e2));
    } finally {
      setSaving(false);
    }
  };

  const Statut = ({ actif }: { actif: boolean }) => (
    <Badge variant={actif ? "secondary" : "outline"}>{actif ? t("referentiel:financement.actif") : t("referentiel:financement.inactif")}</Badge>
  );

  const BoutonBascule = ({ genre, id, actif }: { genre: "devise" | "bailleur"; id: number; actif: boolean }) => (
    <Button variant="ghost" size="sm" disabled={basculeEnCours === `${genre}-${id}`} onClick={() => void basculer(genre, id, !actif)}>
      {basculeEnCours === `${genre}-${id}` ? <Loader2 className="h-4 w-4 animate-spin me-1" /> : <Power className="h-4 w-4 me-1" />}
      {actif ? t("referentiel:financement.desactiver") : t("referentiel:financement.reactiver")}
    </Button>
  );

  const ligneChargement = (colonnes: number) => (
    <TableRow><TableCell colSpan={colonnes} className="py-10 text-center"><Loader2 className="h-5 w-5 animate-spin inline text-muted-foreground" /></TableCell></TableRow>
  );

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Coins className="h-6 w-6 text-primary" /> {t("referentiel:financement.title")}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">{t("referentiel:financement.subtitle")}</p>
          </div>
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 me-1 ${loading ? "animate-spin" : ""}`} />{t("common:actions.refresh")}
          </Button>
        </div>

        <Tabs defaultValue="devises">
          <TabsList>
            <TabsTrigger value="devises">{t("referentiel:financement.devises")}</TabsTrigger>
            <TabsTrigger value="bailleurs">{t("referentiel:financement.bailleurs")}</TabsTrigger>
          </TabsList>

          <TabsContent value="devises">
            <Card>
              <CardContent className="p-0 overflow-x-auto">
                <Table className="min-w-[560px]">
                  <TableHeader>
                    <TableRow>
                      <RowNumberHead />
                      <TableHead>{t("referentiel:financement.code")}</TableHead>
                      <TableHead>{t("referentiel:financement.libelle")}</TableHead>
                      <TableHead>{t("referentiel:financement.symbole")}</TableHead>
                      <TableHead>{t("referentiel:financement.statut")}</TableHead>
                      {gereDevises && <TableHead />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? ligneChargement(6) : devises.length === 0 ? (
                      <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">{t("referentiel:financement.vide")}</TableCell></TableRow>
                    ) : devises.map((d, i) => (
                      <TableRow key={d.id}>
                        <RowNumberCell n={i + 1} />
                        <TableCell className="font-mono text-xs">{d.code}</TableCell>
                        <TableCell className="font-medium">{d.libelle}</TableCell>
                        <TableCell>{d.symbole || "—"}</TableCell>
                        <TableCell><Statut actif={estActif(d)} /></TableCell>
                        {gereDevises && (
                          <TableCell className="text-end whitespace-nowrap">
                            <Button variant="ghost" size="icon" onClick={() => ouvrirDevise(d)} aria-label={t("common:actions.edit")}><Pencil className="h-4 w-4" /></Button>
                            <BoutonBascule genre="devise" id={d.id} actif={estActif(d)} />
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="bailleurs">
            <Card>
              <CardContent className="p-0 overflow-x-auto">
                <Table className="min-w-[560px]">
                  <TableHeader>
                    <TableRow>
                      <RowNumberHead />
                      <TableHead>{t("referentiel:financement.nom")}</TableHead>
                      <TableHead>{t("referentiel:financement.statut")}</TableHead>
                      {gereBailleurs && <TableHead />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? ligneChargement(4) : bailleurs.length === 0 ? (
                      <TableRow><TableCell colSpan={4} className="py-10 text-center text-muted-foreground">{t("referentiel:financement.vide")}</TableCell></TableRow>
                    ) : bailleurs.map((b, i) => (
                      <TableRow key={b.id}>
                        <RowNumberCell n={i + 1} />
                        <TableCell className="font-medium">{b.nom}</TableCell>
                        <TableCell><Statut actif={estActif(b)} /></TableCell>
                        {gereBailleurs && (
                          <TableCell className="text-end whitespace-nowrap">
                            <Button variant="ghost" size="icon" onClick={() => setBailleur(b)} aria-label={t("common:actions.edit")}><Pencil className="h-4 w-4" /></Button>
                            <BoutonBascule genre="bailleur" id={b.id} actif={estActif(b)} />
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <Dialog open={!!devise} onOpenChange={(o) => { if (!o && !saving) setDevise(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{t("referentiel:financement.modifier_devise", { code: devise?.code ?? "" })}</DialogTitle></DialogHeader>
          <form onSubmit={enregistrerDevise} className="space-y-3">
            <p className="text-xs text-muted-foreground">{t("referentiel:financement.code_fige")}</p>
            <div className="space-y-1">
              <Label htmlFor="devise-libelle">{t("referentiel:financement.libelle")} *</Label>
              <Input id="devise-libelle" value={formDevise.libelle} onChange={(e) => setFormDevise({ ...formDevise, libelle: e.target.value })} required />
            </div>
            <div className="space-y-1">
              <Label htmlFor="devise-symbole">{t("referentiel:financement.symbole")}</Label>
              <Input id="devise-symbole" value={formDevise.symbole} onChange={(e) => setFormDevise({ ...formDevise, symbole: e.target.value })} />
            </div>
            {erreur && <p role="alert" className="text-sm text-destructive whitespace-pre-wrap">{erreur}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDevise(null)} disabled={saving}>{t("common:actions.cancel")}</Button>
              <Button type="submit" disabled={saving || !formDevise.libelle.trim()}>
                {saving && <Loader2 className="h-4 w-4 animate-spin me-1" />}{t("common:actions.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <BailleurFormDialog
        open={!!bailleur}
        onOpenChange={(o) => { if (!o) setBailleur(null); }}
        bailleur={bailleur}
        onSaved={() => { setBailleur(null); void load(); }}
      />
    </DashboardLayout>
  );
};

export default ReferentielFinancement;
