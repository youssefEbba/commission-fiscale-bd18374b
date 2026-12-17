import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Eye, FileText, RefreshCw, RotateCcw, Save, Undo2 } from "lucide-react";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { formatApiErrorMessage, texteDocumentApi, TEXTE_DOCUMENT_MAX, type TexteDocumentDto } from "@/lib/api";
import {
  DEFINITIONS_TEXTES, DOCUMENTS_TEXTES, invaliderTextesDocuments, textesDepuis, variablesInconnues,
  type DefinitionTexte, type DocumentTextes,
} from "@/lib/documentTextes";
import { genererApercu } from "@/lib/documentTextesApercu";

/**
 * Textes des documents de sortie : la Commission réécrit les titres, phrases, mentions et
 * signataires de ses documents, et voit le résultat sur un dossier fictif avant d'enregistrer.
 */
const TextesDocuments = () => {
  const { t, i18n } = useTranslation("referentiel");
  const { toast } = useToast();
  const [modifies, setModifies] = useState<Record<string, TexteDocumentDto>>({});
  const [brouillons, setBrouillons] = useState<Record<string, string>>({});
  const [onglet, setOnglet] = useState<DocumentTextes>("adoption");
  const [chargement, setChargement] = useState(true);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [aRetablir, setARetablir] = useState<DefinitionTexte | null>(null);
  const [apercuUrl, setApercuUrl] = useState<string | null>(null);
  const [apercuErreur, setApercuErreur] = useState<string | null>(null);
  const [apercuEnCours, setApercuEnCours] = useState(false);
  const zones = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({});
  const apercuUrlRef = useRef<string | null>(null);

  const enVigueur = useCallback(
    (def: DefinitionTexte) => modifies[def.cle]?.valeur ?? def.defaut,
    [modifies],
  );

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      const liste = await texteDocumentApi.list();
      const parCle = Object.fromEntries((Array.isArray(liste) ? liste : []).map((x) => [x.cle, x]));
      setModifies(parCle);
      setBrouillons(Object.fromEntries(DEFINITIONS_TEXTES.map((d) => [d.cle, parCle[d.cle]?.valeur ?? d.defaut])));
    } catch (err) {
      toast({ title: t("textes_documents.erreur_chargement"), description: formatApiErrorMessage(err), variant: "destructive" });
    } finally {
      setChargement(false);
    }
  }, [t, toast]);
  useEffect(() => { void charger(); }, [charger]);

  const definitions = useMemo(() => DEFINITIONS_TEXTES.filter((d) => d.document === onglet), [onglet]);
  const nonEnregistres = DEFINITIONS_TEXTES.filter((d) => (brouillons[d.cle] ?? enVigueur(d)) !== enVigueur(d));

  // Aperçu : le document de l'onglet, sur un dossier fictif, avec les textes tels qu'ils sont saisis.
  const apercuDoc: Exclude<DocumentTextes, "entete"> = onglet === "entete" ? "certificat" : onglet;
  useEffect(() => {
    if (chargement) return;
    let annule = false;
    setApercuEnCours(true);
    const minuteur = setTimeout(async () => {
      try {
        const blob = await genererApercu(apercuDoc, textesDepuis(brouillons));
        if (annule) return;
        const url = URL.createObjectURL(blob);
        if (apercuUrlRef.current) URL.revokeObjectURL(apercuUrlRef.current);
        apercuUrlRef.current = url;
        setApercuUrl(url);
        setApercuErreur(null);
      } catch (err) {
        if (!annule) setApercuErreur(err instanceof Error ? err.message : String(err));
      } finally {
        if (!annule) setApercuEnCours(false);
      }
    }, 600);
    return () => { annule = true; clearTimeout(minuteur); };
  }, [apercuDoc, brouillons, chargement]);
  useEffect(() => () => { if (apercuUrlRef.current) URL.revokeObjectURL(apercuUrlRef.current); }, []);

  const enregistrer = async (def: DefinitionTexte) => {
    const valeur = brouillons[def.cle] ?? "";
    setEnCours(def.cle);
    try {
      // Revenir mot pour mot au texte d'origine, c'est le rétablir : pas de copie figée en base.
      if (valeur === def.defaut && modifies[def.cle]) {
        await texteDocumentApi.retablir(def.cle);
        setModifies((m) => { const n = { ...m }; delete n[def.cle]; return n; });
      } else {
        const dto = await texteDocumentApi.update(def.cle, valeur);
        setModifies((m) => ({ ...m, [def.cle]: dto }));
      }
      invaliderTextesDocuments();
      toast({ title: t("textes_documents.enregistre") });
    } catch (err) {
      toast({ title: t("textes_documents.erreur_enregistrement"), description: formatApiErrorMessage(err), variant: "destructive" });
    } finally {
      setEnCours(null);
    }
  };

  const retablir = async (def: DefinitionTexte) => {
    setEnCours(def.cle);
    try {
      await texteDocumentApi.retablir(def.cle);
      setModifies((m) => { const n = { ...m }; delete n[def.cle]; return n; });
      setBrouillons((b) => ({ ...b, [def.cle]: def.defaut }));
      invaliderTextesDocuments();
      toast({ title: t("textes_documents.retabli") });
    } catch (err) {
      toast({ title: t("textes_documents.erreur_enregistrement"), description: formatApiErrorMessage(err), variant: "destructive" });
    } finally {
      setEnCours(null);
      setARetablir(null);
    }
  };

  /** Insère « {variable} » à l'endroit du curseur. */
  const inserer = (def: DefinitionTexte, variable: string) => {
    const zone = zones.current[def.cle];
    const actuel = brouillons[def.cle] ?? "";
    const debut = zone?.selectionStart ?? actuel.length;
    const fin = zone?.selectionEnd ?? actuel.length;
    const jeton = `{${variable}}`;
    setBrouillons((b) => ({ ...b, [def.cle]: actuel.slice(0, debut) + jeton + actuel.slice(fin) }));
    requestAnimationFrame(() => {
      zone?.focus();
      zone?.setSelectionRange(debut + jeton.length, debut + jeton.length);
    });
  };

  const fmtDate = (v?: string | null) => (v ? new Date(v).toLocaleString(i18n.language === "ar" ? "ar" : "fr-FR") : "");
  const champ = (def: DefinitionTexte) => def.cle.slice(def.cle.indexOf(".") + 1);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <FileText className="h-6 w-6 text-primary" /> {t("textes_documents.title")}
          </h1>
          <p className="text-muted-foreground text-sm mt-1 max-w-3xl">{t("textes_documents.subtitle")}</p>
        </div>

        <Tabs value={onglet} onValueChange={(v) => setOnglet(v as DocumentTextes)}>
          <TabsList className="flex-wrap h-auto">
            {DOCUMENTS_TEXTES.map((d) => {
              const n = DEFINITIONS_TEXTES.filter((x) => x.document === d && modifies[x.cle]).length;
              return (
                <TabsTrigger key={d} value={d} className="gap-2">
                  {t(`textes_documents.documents.${d}`)}
                  {n > 0 && <Badge variant="secondary" className="h-5 px-1.5">{n}</Badge>}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>

        {nonEnregistres.length > 0 && (
          <p className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {t("textes_documents.non_enregistres", { count: nonEnregistres.length })}
          </p>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            {onglet === "entete" && (
              <p className="text-sm text-muted-foreground">{t("textes_documents.entete_note")}</p>
            )}
            {chargement ? (
              <div className="flex items-center text-muted-foreground text-sm"><RefreshCw className="h-4 w-4 me-2 animate-spin" /></div>
            ) : definitions.map((def) => {
              const valeur = brouillons[def.cle] ?? "";
              const vigueur = enVigueur(def);
              const modifie = modifies[def.cle];
              const sale = valeur !== vigueur;
              const vide = valeur.trim() === "";
              const tropLong = valeur.length > TEXTE_DOCUMENT_MAX;
              const inconnues = variablesInconnues(def.cle, valeur);
              const id = `texte-${def.cle}`;
              return (
                <Card key={def.cle} className={sale ? "border-amber-400" : undefined}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="text-sm">
                        <Label htmlFor={id}>{t(`textes_documents.libelles.${def.document}.${champ(def)}`)}</Label>
                      </CardTitle>
                      {modifie ? (
                        <Badge variant="outline" className="font-normal">
                          {t("textes_documents.modifie", { date: fmtDate(modifie.dateModification), auteur: modifie.modifiePar || "—" })}
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="font-normal">{t("textes_documents.origine")}</Badge>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {def.multiligne ? (
                      <Textarea
                        id={id}
                        dir="ltr"
                        rows={Math.min(8, Math.max(2, Math.ceil(valeur.length / 70) + (valeur.match(/\n/g)?.length ?? 0)))}
                        value={valeur}
                        ref={(el) => { zones.current[def.cle] = el; }}
                        onChange={(e) => setBrouillons((b) => ({ ...b, [def.cle]: e.target.value }))}
                      />
                    ) : (
                      <Input
                        id={id}
                        dir="ltr"
                        value={valeur}
                        ref={(el) => { zones.current[def.cle] = el; }}
                        onChange={(e) => setBrouillons((b) => ({ ...b, [def.cle]: e.target.value }))}
                      />
                    )}

                    {def.variables && def.variables.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-muted-foreground me-1">{t("textes_documents.variables_label")}</span>
                        {def.variables.map((v) => (
                          <Button key={v} type="button" variant="outline" size="sm" className="h-6 px-2 text-xs"
                            title={`{${v}}`} onClick={() => inserer(def, v)}>
                            {t(`textes_documents.variables.${v}`)}
                          </Button>
                        ))}
                      </div>
                    )}

                    {inconnues.length > 0 && (
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        {t("textes_documents.variables_inconnues", { liste: inconnues.map((v) => `{${v}}`).join(", ") })}
                      </p>
                    )}
                    {vide && <p className="text-xs text-destructive">{t("textes_documents.vide")}</p>}
                    {tropLong && <p className="text-xs text-destructive">{t("textes_documents.trop_long", { max: TEXTE_DOCUMENT_MAX })}</p>}

                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => void enregistrer(def)} disabled={!sale || vide || tropLong || enCours === def.cle}>
                        {enCours === def.cle ? <RefreshCw className="h-4 w-4 me-2 animate-spin" /> : <Save className="h-4 w-4 me-2" />}
                        {t("textes_documents.enregistrer")}
                      </Button>
                      {sale && (
                        <Button size="sm" variant="ghost" onClick={() => setBrouillons((b) => ({ ...b, [def.cle]: vigueur }))}>
                          <Undo2 className="h-4 w-4 me-2" />{t("textes_documents.annuler")}
                        </Button>
                      )}
                      {modifie && (
                        <Button size="sm" variant="outline" onClick={() => setARetablir(def)} disabled={enCours === def.cle}>
                          <RotateCcw className="h-4 w-4 me-2" />{t("textes_documents.retablir")}
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="lg:sticky lg:top-4 self-start space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Eye className="h-4 w-4 text-primary" />
                {t("textes_documents.apercu_titre", { document: t(`textes_documents.documents.${apercuDoc}`) })}
              </h2>
              {apercuEnCours && <RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" />}
            </div>
            <p className="text-xs text-muted-foreground">{t("textes_documents.apercu_note")}</p>
            {apercuErreur ? (
              <p className="text-sm text-destructive">{t("textes_documents.apercu_erreur")} {apercuErreur}</p>
            ) : apercuUrl ? (
              <iframe
                title={t("textes_documents.apercu_titre", { document: t(`textes_documents.documents.${apercuDoc}`) })}
                src={`${apercuUrl}#toolbar=0&navpanes=0`}
                className="w-full h-[75vh] rounded-md border bg-white"
              />
            ) : (
              <div className="h-[75vh] rounded-md border flex items-center justify-center text-muted-foreground">
                <RefreshCw className="h-5 w-5 animate-spin" />
              </div>
            )}
          </div>
        </div>
      </div>

      <AlertDialog open={!!aRetablir} onOpenChange={(o) => { if (!o) setARetablir(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("textes_documents.retablir_titre")}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>{t("textes_documents.retablir_description")}</p>
                {aRetablir && (
                  <p dir="ltr" className="whitespace-pre-line rounded bg-muted p-2 text-xs text-foreground">{aRetablir.defaut}</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("textes_documents.annuler")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => aRetablir && void retablir(aRetablir)}>{t("textes_documents.retablir")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
};

export default TextesDocuments;
