import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, FolderOpen } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RowNumberCell, RowNumberHead } from "@/components/ui/row-number";
import { cn } from "@/lib/utils";
import { formatAmount } from "@/i18n/format";
import type { LigneRepriseDto, RepriseResultatDto } from "@/lib/api";
import { demandeAction, entitesManquantesBilan, lignesBilan, RATTACHEMENTS_HREF, resteARattacher } from "@/lib/archiveReprise";

const money = (v: number | null | undefined) => (v == null ? "—" : formatAmount(v));

const RESULTAT_CLASS: Record<string, string> = {
  CREE: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
  COMPLETE: "border-sky-300 bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200",
  INCHANGE: "border-border bg-muted text-muted-foreground",
  A_VERIFIER: "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
  ERREUR: "border-destructive/40 bg-destructive/10 text-destructive",
  IGNORE: "border-border bg-muted text-muted-foreground",
};

export function RepriseResultatBadge({ resultat }: { resultat: string }) {
  const { t } = useTranslation("archive");
  return (
    <Badge variant="outline" className={cn("whitespace-nowrap font-normal", RESULTAT_CLASS[resultat] ?? RESULTAT_CLASS.INCHANGE)}>
      {t(`reprise.resultat.${resultat}`, { defaultValue: resultat })}
    </Badge>
  );
}

/** Badges « à rattacher plus tard » : une information, jamais une erreur. */
export function EntitesARattacherBadges({ entites }: { entites: readonly string[] | null | undefined }) {
  const { t } = useTranslation("archive");
  if (!entites?.length) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {entites.map((e) => (
        <Badge key={e} variant="outline" className="whitespace-nowrap font-normal text-[11px] border-sky-300 text-sky-800 dark:text-sky-200">
          {t(`reprise.entite.${e}`, { defaultValue: e })}
        </Badge>
      ))}
    </div>
  );
}

function Compteur({ label, valeur, accent }: { label: string; valeur: number; accent?: "warn" | "error" }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-semibold tabular-nums", accent === "warn" && valeur > 0 && "text-amber-700", accent === "error" && valeur > 0 && "text-destructive")}>{valeur}</p>
    </div>
  );
}

/** Bilan de « Reprendre la situation » : compteurs, entités à rattacher et tableau par crédit. */
export function RepriseBilan({ resultat: r }: { resultat: RepriseResultatDto }) {
  const { t } = useTranslation(["archive", "common"]);
  const [aTraiter, setATraiter] = useState(false);
  const lignes = lignesBilan(r, aTraiter);
  const manquantes = entitesManquantesBilan(r);
  const nbATraiter = (r.credits ?? []).filter(demandeAction).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("archive:reprise.bilan_titre", { fichier: r.nomFichier })}</CardTitle>
        <CardDescription>{t("archive:reprise.bilan_desc", { count: r.nbCredits })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label={t("archive:reprise.compteurs")}>
          <Compteur label={t("archive:reprise.c_crees")} valeur={r.crees} />
          <Compteur label={t("archive:reprise.c_completes")} valeur={r.completes} />
          <Compteur label={t("archive:reprise.c_inchanges")} valeur={r.inchanges} />
          <Compteur label={t("archive:reprise.c_utilisations")} valeur={r.utilisationsAjoutees} />
          <Compteur label={t("archive:reprise.c_laisses")} valeur={r.laissesDeCote} accent="warn" />
          <Compteur label={t("archive:reprise.c_ecarts")} valeur={r.ecartsDeSolde} accent="warn" />
          <Compteur label={t("archive:reprise.c_erreurs")} valeur={r.erreurs} accent="error" />
        </div>

        {manquantes.length > 0 && (
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950/30 dark:text-sky-100 space-y-2">
            <p>{t("archive:reprise.a_rattacher_info")}</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {manquantes.map((m) => (
                <li key={m.entite}>{t(`archive:reprise.manque.${m.entite}`, { count: m.nombre })}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Checkbox id="reprise-a-traiter" checked={aTraiter} onCheckedChange={(v) => setATraiter(v === true)} />
            <Label htmlFor="reprise-a-traiter" className="font-normal">{t("archive:reprise.filtre_a_traiter", { count: nbATraiter })}</Label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to={`/dashboard/archive/lots/${r.lotId}`}><FolderOpen className="h-4 w-4 me-2" />{t("archive:reprise.ouvrir_analyse")}</Link>
            </Button>
            {resteARattacher(r) && (
              <Button size="sm" asChild>
                <Link to={RATTACHEMENTS_HREF}>{t("archive:reprise.voir_a_rattacher")}<ArrowRight className="h-4 w-4 ms-2 rtl:rotate-180" /></Link>
              </Button>
            )}
          </div>
        </div>

        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <RowNumberHead />
                <TableHead>{t("archive:reprise.col_credit")}</TableHead>
                <TableHead>{t("archive:reprise.col_entreprise")}</TableHead>
                <TableHead>{t("archive:reprise.col_resultat")}</TableHead>
                <TableHead className="text-end">{t("archive:reprise.col_utilisations")}</TableHead>
                <TableHead className="text-end">{t("archive:reprise.col_solde_douanier")}</TableHead>
                <TableHead className="text-end">{t("archive:reprise.col_solde_interieur")}</TableHead>
                <TableHead>{t("archive:reprise.col_a_rattacher")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lignes.length === 0 ? (
                <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground py-6">{t("archive:reprise.rien_a_traiter")}</TableCell></TableRow>
              ) : lignes.map((l, i) => <LigneBilan key={l.creditId} ligne={l} n={i + 1} />)}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function SoldeCompare({ fichier, application, ecart }: { fichier: number | null; application: number | null; ecart: boolean }) {
  const { t } = useTranslation("archive");
  return (
    <div className="text-xs whitespace-nowrap tabular-nums">
      <div title={t("reprise.solde_fichier")}><span className="text-muted-foreground">{t("reprise.fichier")} </span>{money(fichier)}</div>
      <div title={t("reprise.solde_application")} className={cn(ecart && "text-amber-700 font-medium")}>
        <span className="text-muted-foreground">{t("reprise.application")} </span>{money(application)}
      </div>
    </div>
  );
}

function LigneBilan({ ligne: l, n }: { ligne: LigneRepriseDto; n: number }) {
  const { t } = useTranslation("archive");
  const ecart = l.soldesConformes === false;
  const libelle = l.reference || l.numeroCredit || "—";
  const remarques = [l.message, ...(l.anomalies ?? [])].filter((m): m is string => !!m?.trim());
  const fond = cn(demandeAction(l) && "bg-amber-50/40 dark:bg-amber-950/10");
  return (
    <>
    <TableRow className={cn(fond, remarques.length > 0 && "border-b-0")}>
      <RowNumberCell n={n} />
      <TableCell className="whitespace-nowrap">
        {l.certificatId != null ? <Link className="text-primary hover:underline" to={`/dashboard/certificats/${l.certificatId}`}>{libelle}</Link> : libelle}
        {l.nif && <div className="text-xs text-muted-foreground">{t("reprise.nif", { nif: l.nif })}</div>}
      </TableCell>
      <TableCell className="max-w-[16rem] [overflow-wrap:anywhere]">
        {l.entrepriseRaisonSociale || <span className="text-muted-foreground italic">{t("reprise.entreprise_a_rattacher")}</span>}
      </TableCell>
      <TableCell><RepriseResultatBadge resultat={l.resultat} /></TableCell>
      <TableCell className="text-end tabular-nums whitespace-nowrap">
        {l.utilisationsAjoutees > 0 ? t("reprise.utilisations_ajoutees", { ajoutees: l.utilisationsAjoutees, total: l.utilisationsDuFichier }) : l.utilisationsDuFichier}
      </TableCell>
      <TableCell className="text-end"><SoldeCompare fichier={l.soldeDouanierFichier} application={l.soldeDouanier} ecart={ecart} /></TableCell>
      <TableCell className="text-end"><SoldeCompare fichier={l.soldeInterieurFichier} application={l.soldeInterieur} ecart={ecart} /></TableCell>
      <TableCell><EntitesARattacherBadges entites={l.entitesManquantes} /></TableCell>
    </TableRow>
    {/* Remarques du serveur sur toute la largeur du tableau, pour être lues en entier (erreurs surtout). */}
    {remarques.length > 0 && (
      <TableRow className={fond}>
        <TableCell />
        <TableCell colSpan={7} className={cn("pt-0 text-xs whitespace-pre-line [overflow-wrap:anywhere]", l.resultat === "ERREUR" ? "text-destructive" : "text-muted-foreground")}>
          <span className="font-medium">{t("reprise.col_message")} : </span>
          {remarques.length === 1 ? remarques[0] : (
            <ul className="list-disc ps-5">{remarques.map((m, i) => <li key={i}>{m}</li>)}</ul>
          )}
        </TableCell>
      </TableRow>
    )}
    </>
  );
}
