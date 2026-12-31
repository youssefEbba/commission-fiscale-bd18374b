import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, PlayCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { UploadRow } from "@/components/ui/upload-row";
import { archiveLotApi, formatApiErrorMessage, type RepriseResultatDto } from "@/lib/api";
import { relanceAvecConfirmationPossible } from "@/lib/archiveReprise";
import { isRouteUnavailable } from "@/lib/submission";
import { RepriseBilan } from "./RepriseBilan";

/**
 * Reprise 2026 en une action : un fichier, un bouton. Tous les crédits entrent, même sans
 * entreprise ni autorité ; le bilan dit ce qui reste à rattacher ou à vérifier.
 */
export function RepriseSituation() {
  const { t } = useTranslation(["archive", "common"]);
  const [file, setFile] = useState<File | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultat, setResultat] = useState<RepriseResultatDto | null>(null);

  const lancer = async (confirmerAnomalies: boolean) => {
    if (!file || running) return;
    setRunning(true);
    setError(null);
    try {
      setResultat(await archiveLotApi.reprendre(file, confirmerAnomalies));
    } catch (e) {
      // Le fichier reste choisi : l'opérateur peut relancer.
      setError(isRouteUnavailable(e) ? t("archive:reprise.indisponible") : formatApiErrorMessage(e, t("archive:reprise.erreur")));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("archive:reprise.titre")}</CardTitle>
          <CardDescription>{t("archive:reprise.explication")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <UploadRow
            id="archive-reprise-file"
            label={t("archive:reprise.fichier_label")}
            helperText={t("archive:reprise.fichier_aide")}
            accept=".xls,.xlsx"
            file={file}
            disabled={running}
            onFileChange={(f) => { setFile(f); setError(null); }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void lancer(false)} disabled={!file || running}>
              {running ? <Loader2 className="h-4 w-4 me-2 animate-spin" /> : <PlayCircle className="h-4 w-4 me-2" />}
              {t("archive:reprise.bouton")}
            </Button>
            {resultat && relanceAvecConfirmationPossible(resultat) && (
              <Button variant="outline" onClick={() => void lancer(true)} disabled={!file || running}>
                {t("archive:reprise.relancer_confirmer")}
              </Button>
            )}
          </div>
          {running && (
            <p className="text-sm text-muted-foreground flex items-center gap-2" role="status">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("archive:reprise.en_cours")}
            </p>
          )}
          {error && <p role="alert" className="text-sm text-destructive whitespace-pre-wrap">{error}</p>}
        </CardContent>
      </Card>
      {resultat && <RepriseBilan resultat={resultat} />}
    </div>
  );
}
