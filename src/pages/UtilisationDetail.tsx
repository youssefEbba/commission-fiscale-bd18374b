import { montantOuguiyaEnLettres } from "@/lib/pdfText";
import { DROITS } from "@/lib/droitsActions";
import { formatApiErrorMessage, isApiError } from "@/lib/api";
import { UTILISATION_STATUT_COLORS } from "@/lib/statutColors";
import { useEffect, useState } from "react";
import ConfirmAmountDialog from "@/components/common/ConfirmAmountDialog";
import { GedPiecesChecklist } from "@/components/documents/GedPiecesChecklist";
import { useParams, useNavigate } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import CreditLink from "@/components/credits/CreditLink";
import { useTranslation, Trans } from "react-i18next";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import { useAuth, AppRole } from "@/contexts/AuthContext";
import {
  utilisationCreditApi, UtilisationCreditDto, UtilisationStatut, UtilisationType,
  UTILISATION_DOC_TYPES_DOUANE, UTILISATION_DOC_TYPES_TVA, getUtilisationDocTypesTVA, UTILISATION_DOCUMENT_TYPES,
  TypeDocumentUtilisation, DocumentDto,
  DecisionCorrectionDto, RejetTempResponseDto,
  certificatCreditApi, CertificatCreditDto,
  LigneBulletinDto, AffectationTaxe, QuittanceTresorDto,
} from "@/lib/api";
import {
  tTypeDocument, tStatutUtilisation, tUtilisationStatutContextualise, tTypeDecision,
} from "@/i18n/enums";
import { formatAmount, formatDate, formatDateTime } from "@/i18n/format";
import { usePageTitle } from "@/hooks/usePageTitle";
import DiscussionCommissionPanel from "@/components/explication/DiscussionCommissionPanel";
import AdminCorrectionCard from "@/components/admin/AdminCorrectionCard";

import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  ArrowLeft, Loader2, Landmark, Ship, Building2, FileText, Upload, Info,
  AlertTriangle, CheckCircle2, CreditCard, XCircle, CircleDollarSign,
  TrendingDown, Minus, Download, ShieldCheck, Send, PenLine, Clock
} from "lucide-react";
import { generateLiquidationPdf } from "@/lib/liquidationPdf";
import { trackDocumentTask, type OpenableDoc } from "@/lib/openDocument";
import { DocumentButton } from "@/components/documents/DocumentButton";
import { useDocumentTaskPending } from "@/hooks/useDocumentTasks";
import { generateUtilisationTvaPdf } from "@/lib/utilisationTvaPdf";
import { certificatUtilisationVisible, isDeposantUtilisation, utilisationClotureMode } from "@/lib/utilisationCloture";
import { isRouteUnavailable } from "@/lib/submission";
import PresidentSignDialog from "@/components/signatures/PresidentSignDialog";
import { RecuDepotCard } from "@/components/documents/RecuDepotCard";
import { peutVoirRecu } from "@/lib/recuDepot";
import { recuUtilisation } from "@/lib/recuDepotPdf";
import { joinNumeros, numerosDeclaration, numerosFacture } from "@/lib/utilisationNumeros";
import { MontantsPresidentDialog } from "@/components/utilisations/MontantsPresidentDialog";
import {
  carteCertificatVisible, etapeSuivante, peutDeposerQuittanceDgi, peutEnvoyerTresor, peutEtreRejete,
  peutModifierMontantsPresident, peutTransmettrePresident, resultatDebitVisible, apercuApurementTva, montantQuittanceDgiInitial,
  estCircuitTresor, peutDemanderCorrectionDgd, peutValiderLiquidationTresor, peutCorrigerDgd,
  chequeAttendu, peutSaisirQuittancesTresor, acteurValidationDgd, acteurVisaDgi, rejetTempAutorise, mentionsEtapesDirections,
} from "@/lib/utilisationCircuit";
import { EtapeDirectionDialog, type EtapeDirection } from "@/components/utilisations/EtapeDirectionDialog";
import { displayRef } from "@/lib/displayRef";
import { ReferenceDepotLigne } from "@/components/common/ReferenceDepotLigne";
import { chequeInferieurAPayer, typePieceReponse } from "@/lib/recette1812";

// Statuts où le certificat d'utilisation peut déjà être émis (CERTIFICAT_EMIS, ou ancien ordre : émis avant le débit).
const CU_POST_EMISSION: string[] = ["CERTIFICAT_EMIS", "ENVOYEE_AU_TRESOR", "QUITTANCES_ENREGISTREES", "QUITTANCE_DGI_ENREGISTREE", "LIQUIDEE", "APUREE"];
const STATUT_COLORS = UTILISATION_STATUT_COLORS;

const fmtAmt = (v: any) => formatAmount(v, { currency: "MRU", maximumFractionDigits: 2 });
const fmtNum = (v: any) => {
  if (v == null || isNaN(Number(v))) return "—";
  const n = Number(v);
  // Préserve les décimales (centimes) si présentes, pour éviter les écarts d'arrondi
  // entre la somme des lignes et le Montant total.
  const hasDecimals = Math.abs(n - Math.round(n)) > 1e-9;
  return n.toLocaleString("fr-FR", hasDecimals ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });
};

// Conversion d'un nombre en lettres (français) — usage bulletin de liquidation.
// REVIEW: conservé en FR uniquement ; la traduction des montants en lettres en AR
// n'est pas spécifiée dans ce lot.
const numberToFrenchWords = montantOuguiyaEnLettres;

const UtilisationDetail = () => {
  const { t } = useTranslation(["utilisations", "common", "errors"]);
  const { user, hasPermission } = useAuth();
  const role = user?.role as AppRole;
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const smartBack = useSmartBack("/dashboard/utilisations");
  const { toast } = useToast();
  const tSuccess = () => t("common:states.success", { defaultValue: "Succès" });
  const tError = () => t("common:states.error", { defaultValue: "Erreur" });

  const [util, setUtil] = useState<UtilisationCreditDto | null>(null);
  const [cert, setCert] = useState<CertificatCreditDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [docs, setDocs] = useState<DocumentDto[]>([]);
  // Un bulletin annoté déjà déposé rend le fichier facultatif (ré-annotation), comme côté serveur.
  const bulletinAnnoteDepose = docs.some(d => d.type === "BULLETIN_ANNOTE" && d.actif !== false);
  const [decisions, setDecisions] = useState<DecisionCorrectionDto[]>([]);
  const [actionLoading, setActionLoading] = useState(false);

  // Liquidation dialog
  const [showLiq, setShowLiq] = useState(false);
  const [liqDecisions, setLiqDecisions] = useState<Record<number, AffectationTaxe>>({});
  const [liqValeurs, setLiqValeurs] = useState<Record<number, string>>({});
  const [liqBulletinFile, setLiqBulletinFile] = useState<File | null>(null);
  const [liqLoading, setLiqLoading] = useState(false);
  // Circuit « Trésor » : le même tableau sert à la Douane pour corriger le bulletin à la demande du Trésor.
  const [liqMode, setLiqMode] = useState<"visa" | "correction">("visa");
  const [showDemandeCorrection, setShowDemandeCorrection] = useState(false);
  const [motifCorrection, setMotifCorrection] = useState("");
  const [correctionLoading, setCorrectionLoading] = useState(false);

  // Apurement dialog
  const [showApur, setShowApur] = useState(false);
  const [showQDgi, setShowQDgi] = useState(false);
  const [qDgiForm, setQDgiForm] = useState({ numeroQuittance: "", dateQuittance: "", montant: "" });
  const [qDgiFile, setQDgiFile] = useState<File | null>(null);
  const [qDgiLoading, setQDgiLoading] = useState(false);
  const [tvaPdfLoading, setTvaPdfLoading] = useState(false);
  const liqPdfKey = `generate:cu-douane:${id}`;
  const liqPdfPending = useDocumentTaskPending(liqPdfKey);
  const [cuEtat, setCuEtat] = useState<Awaited<ReturnType<typeof utilisationCreditApi.getCertificatUtilisationEtat>> | null>(null);
  const [cuSignOpen, setCuSignOpen] = useState(false);
  const [montantsOpen, setMontantsOpen] = useState(false);
  const [etapeDirection, setEtapeDirection] = useState<EtapeDirection | null>(null);
  const [rejetDefOpen, setRejetDefOpen] = useState(false);
  const [rejetDefMotif, setRejetDefMotif] = useState("");
  const [responseFileType, setResponseFileType] = useState("");
  const [cuAdminOpen, setCuAdminOpen] = useState(false);
  const [cuAdminMotif, setCuAdminMotif] = useState("");
  const [cuAdminFile, setCuAdminFile] = useState<File | null>(null);
  const [cuAdminLoading, setCuAdminLoading] = useState(false);
  const [apurLoading, setApurLoading] = useState(false);

  // Montants en lettres (éditables)
  const [lettresAPayer, setLettresAPayer] = useState<string | null>(null);
  const [lettresAuCi, setLettresAuCi] = useState<string | null>(null);
  const [lettresAPayerLiq, setLettresAPayerLiq] = useState<string | null>(null);
  const [lettresAuCiLiq, setLettresAuCiLiq] = useState<string | null>(null);

  // Chèque dialog
  const [showCheque, setShowCheque] = useState(false);
  const [chequeForm, setChequeForm] = useState({ banqueNom: "", numeroCheque: "", montantCheque: "", dateCheque: "" });
  const [chequeFile, setChequeFile] = useState<File | null>(null);
  const [chequeLoading, setChequeLoading] = useState(false);

  // Quittances dialog
  const [showQuittances, setShowQuittances] = useState(false);
  const [quittancesForm, setQuittancesForm] = useState<QuittanceTresorDto[]>([]);
  const [quittancesFiles, setQuittancesFiles] = useState<Record<number, File | null>>({});
  const [quittancesLoading, setQuittancesLoading] = useState(false);

  const [envoiLoading, setEnvoiLoading] = useState(false);
  // Clôture DGTCP (ou substitution ADMIN_SI avec motif)
  const [showCloture, setShowCloture] = useState(false);
  // Confirmations avec montant : validation TVA (DGTCP) et liquidation douane.
  const [confirmGeste, setConfirmGeste] = useState<null | "VALIDER_TVA" | "LIQUIDER_DOUANE" | "VALIDER_LIQUIDATION_TRESOR">(null);
  const [clotureMotif, setClotureMotif] = useState("");
  const [clotureLoading, setClotureLoading] = useState(false);

  // Rejet temp dialog
  const [showRejet, setShowRejet] = useState(false);
  const [rejetMotif, setRejetMotif] = useState("");
  const [rejetDocs, setRejetDocs] = useState<string[]>([]);
  const [rejetLoading, setRejetLoading] = useState(false);

  // Upload
  const [showUpload, setShowUpload] = useState(false);
  const [docType, setDocType] = useState<TypeDocumentUtilisation>("DEMANDE_UTILISATION");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Rejet temp response
  const [respondDecision, setRespondDecision] = useState<DecisionCorrectionDto | null>(null);
  const [respondWithUpload, setRespondWithUpload] = useState(false);
  const [responseFiles, setResponseFiles] = useState<Record<string, File>>({});
  const [responseMsg, setResponseMsg] = useState("");
  const [responseFile, setResponseFile] = useState<File | null>(null);
  const [responding, setResponding] = useState(false);

  const utilId = Number(id);

  usePageTitle("utilisations:detail.title", {
    reference: util ? displayRef(util) : "—",
  });

  const fetchAll = async () => {
    setLoading(true);
    try {
      const u = await utilisationCreditApi.getById(utilId);
      const [d, dec, lignesFallback] = await Promise.all([
        utilisationCreditApi.getDocuments(utilId).catch(() => []),
        utilisationCreditApi.getDecisions(utilId).catch(() => []),
        (!u.lignes || u.lignes.length === 0) && u.type === "DOUANIER"
          ? utilisationCreditApi.getLignesBulletin(utilId).catch(() => [])
          : Promise.resolve(null),
      ]);
      // Totaux invalidés par une correction du bulletin pendant un rejet temporaire : à recalculer après nouveau visa DGD.
      (u as any)._totauxARecalculer = u.type === "DOUANIER" && u.totalPrisEnCharge == null && u.totalAPayer == null
        && ["INCOMPLETE", "A_RECONTROLER"].includes(u.statut) && (dec as any[]).some((d: any) => d.role === "DGD" && d.decision === "VISA");
      if (lignesFallback && Array.isArray(lignesFallback) && lignesFallback.length > 0 && !(u as any)._totauxARecalculer) {
        u.lignes = lignesFallback;
        if (u.totalPrisEnCharge == null) {
          u.totalPrisEnCharge = lignesFallback
            .filter(l => l.affectation === "AU_CI")
            .reduce((s, l) => s + (Number(l.valeur) || 0), 0);
        }
        if (u.totalAPayer == null) {
          u.totalAPayer = lignesFallback
            .filter(l => l.affectation === "A_PAYER")
            .reduce((s, l) => s + (Number(l.valeur) || 0), 0);
        }
      }
      setUtil(u);
      setDocs(d);
      setDecisions(dec);
      if ((role === "PRESIDENT" || role === "ADMIN_SI") && carteCertificatVisible(u)) {
        utilisationCreditApi.getCertificatUtilisationEtat(utilId).then(setCuEtat).catch(() => setCuEtat(null));
      } else {
        setCuEtat(null);
      }
      if (u.certificatCreditId) {
        certificatCreditApi.getById(u.certificatCreditId).then(setCert).catch(() => {});
      }
    } catch {
      toast({ title: tError(), description: t("utilisations:detail.load_error"), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (id) fetchAll(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  const handleStatut = async (statut: UtilisationStatut, motif?: string) => {
    setActionLoading(true);
    try {
      await utilisationCreditApi.updateStatut(utilId, statut, motif);
      toast({ title: tSuccess(), description: t("utilisations:toast.statut_updated", { label: tStatutUtilisation(statut) }) });
      setConfirmGeste(null);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setActionLoading(false); }
  };

  const handleVisaDgd = async () => {
    if (!util) return;
    const lignes = util.lignes || [];
    const missing = lignes.filter(l => (Number(l.valeur) || 0) > 0 && !liqDecisions[l.id]);
    if (missing.length > 0) {
      toast({ title: t("utilisations:toast.decisions_missing_title"), description: t("utilisations:toast.decisions_missing_desc", { count: missing.length }), variant: "destructive" });
      return;
    }
    // Le serveur exige le bulletin annoté au premier visa ; il n'est facultatif qu'en ré-annotation
    // (bulletin déjà déposé). Le bouton reste grisé tant qu'il manque (cf. bulletinAnnoteDepose).
    setLiqLoading(true);
    try {
      const dec = lignes.filter(l => liqDecisions[l.id]).map(l => {
        const raw = liqValeurs[l.id];
        const overrideNum = raw !== undefined && raw !== "" ? Number(raw) : NaN;
        const hasOverride = !isNaN(overrideNum) && overrideNum !== Number(l.valeur);
        return { ligneId: l.id, affectation: liqDecisions[l.id], ...(hasOverride ? { valeurTaxe: overrideNum } : {}) };
      });
      if (liqMode === "correction") {
        if (!liqBulletinFile) return;
        await utilisationCreditApi.corrigerParDgd(utilId, dec, liqBulletinFile);
        toast({ title: tSuccess(), description: t("utilisations:circuit_tresor.correction_renvoyee") });
      } else {
        await utilisationCreditApi.visaDgd(utilId, dec, liqBulletinFile);
        toast({ title: t("utilisations:toast.visa_apposed_title"), description: t("utilisations:toast.visa_apposed_desc") });
      }
      setShowLiq(false);
      setLiqDecisions({});
      setLiqValeurs({});
      setLiqBulletinFile(null);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setLiqLoading(false); }
  };

  const handleLiquidationDgtcp = async () => {
    setLiqLoading(true);
    try {
      await utilisationCreditApi.liquiderDouane(utilId);
      toast({ title: t("utilisations:toast.liquidation_done_title"), description: t("utilisations:toast.liquidation_done_desc") });
      setShowLiq(false);
      setConfirmGeste(null);
      const u2 = await utilisationCreditApi.getById(utilId);
      const cert2 = u2.certificatCreditId
        ? await certificatCreditApi.getById(u2.certificatCreditId).catch(() => null)
        : null;
      setUtil(u2);
      if (cert2) setCert(cert2);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setLiqLoading(false); }
  };

  const handleSaisirCheque = async () => {
    if (!chequeForm.banqueNom.trim() || !chequeForm.numeroCheque.trim() || !chequeForm.montantCheque) return;
    if (chequeInferieurAPayer(chequeForm.montantCheque, u?.totalAPayer)) return;
    if (!chequeFile) {
      toast({ title: t("utilisations:toast.scan_required_title"), description: t("utilisations:toast.scan_required_desc"), variant: "destructive" });
      return;
    }
    setChequeLoading(true);
    try {
      await utilisationCreditApi.saisirCheque(utilId, {
        banqueNom: chequeForm.banqueNom.trim(),
        numeroCheque: chequeForm.numeroCheque.trim(),
        montantCheque: Number(chequeForm.montantCheque),
        dateCheque: chequeForm.dateCheque ? new Date(chequeForm.dateCheque).toISOString() : undefined,
        file: chequeFile,
      });
      toast({ title: t("utilisations:toast.cheque_saved_title"), description: t("utilisations:toast.cheque_saved_desc") });
      setShowCheque(false);
      setChequeForm({ banqueNom: "", numeroCheque: "", montantCheque: "", dateCheque: "" });
      setChequeFile(null);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setChequeLoading(false); }
  };

  const [transmissionLoading, setTransmissionLoading] = useState(false);
  const handleTransmettrePresident = async () => {
    setTransmissionLoading(true);
    try {
      if (util && estCircuitTresor(util)) {
        // Le certificat porte son numéro : réservé d'abord, puis composé et joint à la transmission.
        const reserve = await utilisationCreditApi.reserverNumeroCertificatUtilisation(utilId);
        const fresh = await utilisationCreditApi.getById(utilId).catch(() => reserve);
        const prepared = {
          ...util, ...fresh,
          numeroCertificatUtilisation: fresh?.numeroCertificatUtilisation || reserve?.numeroCertificatUtilisation,
          lignes: fresh?.lignes?.length ? fresh.lignes : util.lignes,
        } as UtilisationCreditDto;
        const blob = await generateCuPdf(prepared, { save: false });
        const fichier = new File([blob as Blob], `certificat-utilisation-a-signer-${util.id}.pdf`, { type: "application/pdf" });
        await utilisationCreditApi.transmettrePresident(utilId, fichier);
        toast({ title: tSuccess(), description: t("utilisations:circuit_tresor.transmis_president") });
      } else {
        await utilisationCreditApi.transmettrePresident(utilId);
        toast({ title: tSuccess(), description: t("utilisations:transmission_president.done") });
      }
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setTransmissionLoading(false); }
  };

  const handleDemanderCorrection = async () => {
    const motif = motifCorrection.trim();
    if (!motif) return;
    setCorrectionLoading(true);
    try {
      await utilisationCreditApi.demanderCorrectionDgd(utilId, motif);
      toast({ title: tSuccess(), description: t("utilisations:circuit_tresor.correction_demandee") });
      setShowDemandeCorrection(false);
      setMotifCorrection("");
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setCorrectionLoading(false); }
  };

  const handleValiderLiquidationTresor = async () => {
    setActionLoading(true);
    try {
      await utilisationCreditApi.validerLiquidationTresor(utilId);
      toast({ title: tSuccess(), description: t("utilisations:circuit_tresor.liquidation_validee") });
      setConfirmGeste(null);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setActionLoading(false); }
  };

  const handleEnvoyerTresor = async () => {
    setEnvoiLoading(true);
    try {
      await utilisationCreditApi.envoyerAuTresor(utilId);
      toast({ title: t("utilisations:toast.envoi_tresor_title"), description: t("utilisations:toast.envoi_tresor_desc") });
      fetchAll();
    } catch (e: unknown) {
      const description = (isApiError(e) ? e.code : undefined) === "CERTIFICAT_UTILISATION_NON_EMIS" ? (formatApiErrorMessage(e) || t("utilisations:certificat_utilisation.non_emis_envoi_error")) : formatApiErrorMessage(e);
      toast({ title: tError(), description, variant: "destructive" });
    } finally { setEnvoiLoading(false); }
  };

  const handleSaisirQuittances = async () => {
    const validIdx: number[] = [];
    quittancesForm.forEach((q, i) => {
      if (q.numeroQuittance.trim() && q.dateQuittance && Number(q.montant) > 0) validIdx.push(i);
    });
    if (validIdx.length === 0) {
      toast({ title: t("utilisations:toast.no_valid_quittance_title"), description: t("utilisations:toast.no_valid_quittance_desc"), variant: "destructive" });
      return;
    }
    setQuittancesLoading(true);
    try {
      const valid = validIdx.map(i => {
        const q = quittancesForm[i];
        return {
          numeroQuittance: q.numeroQuittance.trim(),
          dateQuittance: new Date(q.dateQuittance).toISOString(),
          montant: Number(q.montant),
          referencePaiement: q.referencePaiement?.trim() || undefined,
        };
      });
      const files = validIdx.map(i => quittancesFiles[i] || null);
      await utilisationCreditApi.saisirQuittances(utilId, valid, files);
      toast({ title: t("utilisations:toast.quittances_saved_title"), description: t("utilisations:toast.quittances_saved_desc", { count: valid.length }) });
      setShowQuittances(false);
      setQuittancesFiles({});
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setQuittancesLoading(false); }
  };

  const handleCloturer = async (withMotif: boolean) => {
    const motif = clotureMotif.trim();
    if (withMotif && !motif) return;
    setClotureLoading(true);
    try {
      await utilisationCreditApi.cloturer(utilId, withMotif ? motif : undefined);
      toast({ title: t("utilisations:toast.cloture_done_title"), description: t("utilisations:toast.cloture_done_desc") });
      setShowCloture(false);
      setClotureMotif("");
      fetchAll();
    } catch (e: unknown) {
      const msg = (isApiError(e) ? e.code : undefined) === "CERTIFICAT_UTILISATION_NON_EMIS" ? (formatApiErrorMessage(e) || t("utilisations:certificat_utilisation.non_emis_error")) : formatApiErrorMessage(e);
      toast({ title: tError(), description: msg, variant: "destructive" });
    } finally { setClotureLoading(false); }
  };

  const handleApurement = async () => {
    setApurLoading(true);
    try {
      await utilisationCreditApi.apurerTVA(utilId);
      toast({ title: tSuccess(), description: t("utilisations:toast.apurement_done") });
      setShowApur(false);
      const u2 = await utilisationCreditApi.getById(utilId);
      const cert2 = u2.certificatCreditId ? await certificatCreditApi.getById(u2.certificatCreditId).catch(() => null) : null;
      setUtil(u2);
      if (cert2) setCert(cert2);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setApurLoading(false); }
  };

  const handleSaisirQuittanceDgi = async () => {
    const montant = Number(qDgiForm.montant);
    if (!qDgiForm.numeroQuittance.trim() || !qDgiForm.dateQuittance || !(montant > 0)) return;
    if (!qDgiFile && !util?.quittanceDgi) return;
    setQDgiLoading(true);
    try {
      await utilisationCreditApi.saisirQuittanceDgi(utilId, {
        numeroQuittance: qDgiForm.numeroQuittance.trim(),
        dateQuittance: `${qDgiForm.dateQuittance}T00:00:00Z`,
        montant,
      }, qDgiFile);
      toast({ title: tSuccess(), description: t("utilisations:quittance_dgi.saved") });
      setShowQDgi(false);
      setQDgiFile(null);
      fetchAll();
    } catch (e: unknown) {
      const description = (isApiError(e) ? e.code : undefined) === "CERTIFICAT_UTILISATION_NON_EMIS" ? (formatApiErrorMessage(e) || t("utilisations:certificat_utilisation.non_emis_quittance_error")) : formatApiErrorMessage(e);
      toast({ title: tError(), description, variant: "destructive" });
    } finally { setQDgiLoading(false); }
  };

  const handleDownloadTvaPdf = async () => {
    if (!util) return;
    setTvaPdfLoading(true);
    try { await trackDocumentTask(`generate:cu-tva:${util.id}`, "generate", undefined, () => generateUtilisationTvaPdf(util, cert)); }
    catch (e: unknown) { toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" }); }
    finally { setTvaPdfLoading(false); }
  };

  const handleCuAdmin = async () => {
    if (!cuAdminMotif.trim()) return;
    setCuAdminLoading(true);
    try {
      const u2 = await utilisationCreditApi.emettreCertificatUtilisationAdmin(utilId, cuAdminMotif.trim(), cuAdminFile);
      toast({ title: tSuccess(), description: t("utilisations:certificat_utilisation.emis_toast", { numero: u2?.numeroCertificatUtilisation || "" }) });
      setCuAdminOpen(false); setCuAdminMotif(""); setCuAdminFile(null);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setCuAdminLoading(false); }
  };

  const generateCuPdf = (target: UtilisationCreditDto, opts?: Parameters<typeof generateUtilisationTvaPdf>[2]) =>
    target.type === "DOUANIER" ? generateLiquidationPdf(target, cert, opts) : generateUtilisationTvaPdf(target, cert, opts);

  const handleRejetTemp = async () => {
    if (!rejetMotif.trim() || rejetDocs.length === 0) return;
    setRejetLoading(true);
    try {
      await utilisationCreditApi.postDecision(utilId, "REJET_TEMP", rejetMotif.trim(), rejetDocs);
      toast({ title: tSuccess(), description: t("utilisations:toast.rejet_temp_simple") });
      setShowRejet(false);
      setRejetMotif("");
      setRejetDocs([]);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setRejetLoading(false); }
  };

  const handleUpload = async () => {
    if (!docFile) return;
    setUploading(true);
    try {
      await utilisationCreditApi.uploadDocument(utilId, docType, docFile);
      toast({ title: tSuccess(), description: t("utilisations:toast.doc_uploaded") });
      setDocFile(null);
      setShowUpload(false);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setUploading(false); }
  };

  const handleRespondRejet = async () => {
    if (!respondDecision) return;
    const files = respondWithUpload ? Object.values(responseFiles) : (responseFile ? [responseFile] : []);
    if (!responseMsg.trim() && files.length === 0) return;
    setResponding(true);
    try {
      if (files.length === 0) {
        await utilisationCreditApi.postRejetTempResponse(respondDecision.id, responseMsg.trim(), undefined, undefined);
      } else if (respondWithUpload && respondDecision.documentsDemandes?.length) {
        const entries = Object.entries(responseFiles);
        for (let i = 0; i < entries.length; i++) {
          const [dt, file] = entries[i];
          const msg = i === 0 ? (responseMsg.trim() || t("utilisations:respond_dialog.default_doc_msg")) : t("utilisations:respond_dialog.default_doc_msg");
          await utilisationCreditApi.postRejetTempResponse(respondDecision.id, msg, file, dt);
        }
      } else if (responseFile) {
        const type = typePieceReponse(respondDecision.documentsDemandes, responseFileType);
        await utilisationCreditApi.postRejetTempResponse(respondDecision.id, responseMsg.trim() || t("utilisations:respond_dialog.default_doc_msg"), responseFile, type);
      }
      toast({
        title: tSuccess(),
        description: files.length > 1
          ? t("utilisations:toast.documents_sent_n", { count: files.length })
          : t("utilisations:toast.response_sent"),
      });
      setRespondDecision(null);
      setRespondWithUpload(false);
      setResponseFiles({});
      setResponseMsg("");
      setResponseFile(null);
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    } finally { setResponding(false); }
  };

  const handleResolveRejet = async (decisionId: number) => {
    try {
      await utilisationCreditApi.resolveRejetTemp(decisionId);
      toast({ title: tSuccess(), description: t("utilisations:toast.rejet_resolved") });
      fetchAll();
    } catch (e: unknown) {
      toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });
    }
  };

  // Toujours via GET /documents/{id}/download (applique la règle de confidentialité, 403 explicite).
  const fileDoc = (doc: { id?: number; chemin?: string; nomFichier?: string }): OpenableDoc =>
    doc.id ? { id: doc.id, nomFichier: doc.nomFichier } : { chemin: doc.chemin, nomFichier: doc.nomFichier };
  const onFileError = (e: any) => toast({ title: tError(), description: formatApiErrorMessage(e), variant: "destructive" });

  if (loading) {
    return <DashboardLayout><div className="flex justify-center items-center py-24"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div></DashboardLayout>;
  }

  if (!util) {
    return <DashboardLayout><div className="text-center py-24 text-muted-foreground">{t("utilisations:detail.not_found")}</div></DashboardLayout>;
  }

  const u = util;
  const isDouane = u.type === "DOUANIER";
  const isTVA = u.type === "TVA_INTERIEURE";
  const tvaDocTypes = isTVA ? getUtilisationDocTypesTVA(u.typeAchat) : [];
  const canUploadDoc = DROITS.deposerPieceUtilisation(hasPermission);

  // Circuit « Trésor » (note du 23/12/2026) : la Douane valide le bulletin avant la DGTCP, la DGI
  // vise la liquidation de TVA avant la quittance ; la DGTCP instruit ensuite.
  const circuitTresor = estCircuitTresor(u);
  const acteurDgd = acteurValidationDgd(role, hasPermission, u);
  const acteurDgi = acteurVisaDgi(role, hasPermission, u);
  const acteurEtapeOuverte = etapeDirection === "validation_dgd" ? acteurDgd : etapeDirection === "visa_dgi" ? acteurDgi : null;
  const canDGDVerify = !circuitTresor && role === "DGD" && isDouane && u.statut === "DEMANDEE";
  const canDGDAnnoterEtViser = !circuitTresor && role === "DGD" && isDouane && ["DEMANDEE", "EN_VERIFICATION", "A_RECONTROLER"].includes(u.statut) && (u.lignes?.length || 0) > 0;
  const canDGDCorriger = role === "DGD" && peutCorrigerDgd(u) && (u.lignes?.length || 0) > 0;
  const canDGTCPDemanderCorrection = role === "DGTCP" && peutDemanderCorrectionDgd(u);
  const canDGTCPValiderLiquidation = role === "DGTCP" && peutValiderLiquidationTresor(u);
  // Une direction qui suit son propre rejet temporaire a encore une action (le résoudre).
  const monRejetOuvert = decisions.some(d => d.role === role && d.decision === "REJET_TEMP" && d.rejetTempStatus === "OUVERT");
  const informeSeulement = circuitTresor && ["DGD", "DGI", "DGB"].includes(role as string) && !canDGDCorriger && !acteurDgd && !acteurDgi && !monRejetOuvert;
  const isEntreprise = role === "ENTREPRISE" || role === "SOUS_TRAITANT" || role === "COMMISSION_RELAIS";
  const canEntrepriseCheque = isEntreprise && chequeAttendu(u);
  // Nouvel ordre : débit avant le certificat (utilisationCircuit) ; l'ancien ordre se termine d'après `creditDebite`.
  const canDGTCPTransmettre = role === "DGTCP" && peutTransmettrePresident(u);
  const canDGTCPEnvoyerTresor = role === "DGTCP" && peutEnvoyerTresor(u);
  const canModifierMontants = (role === "PRESIDENT" || role === "ADMIN_SI") && peutModifierMontantsPresident(u);
  const canEntrepriseCorriger = isEntreprise && u.statut === "INCOMPLETE" && decisions.some(d => d.decision === "REJET_TEMP" && d.rejetTempStatus === "OUVERT");
  // Déposant : le certificat d'utilisation et les pièces de sortie ne sont visibles qu'une fois communicables (serveur).
  const cuVisible = certificatUtilisationVisible(role, u);
  const piecesAdminReservees = isDeposantUtilisation(role) && !u.certificatUtilisationCommunicable;
  const canDGTCPQuittances = role === "DGTCP" && isDouane && (u.statut === "ENVOYEE_AU_TRESOR" || u.statut === "QUITTANCES_ENREGISTREES" || peutSaisirQuittancesTresor(u));
  const canDGTCPLiquider = role === "DGTCP" && isDouane && (u.statut === "QUITTANCES_ENREGISTREES" || (u.statut === "VISE" && !circuitTresor));
  const clotureMode = utilisationClotureMode(role, hasPermission, u);
  // Circuit « Trésor » : la quittance DGI est saisie par la DGTCP, la DGI n'intervient plus.
  const canDGIQuittance = role === (circuitTresor ? "DGTCP" : "DGI") && peutDeposerQuittanceDgi(u);
  // Circuit « Trésor » : le numéro réservé par la DGTCP avant la transmission ne vaut pas émission.
  const cuEmis = CU_POST_EMISSION.includes(u.statut) && (u.statut === "CERTIFICAT_EMIS" || (!circuitTresor && !!u.numeroCertificatUtilisation));
  const canDGTCPVerifyTVA = role === "DGTCP" && isTVA && u.statut === "DEMANDEE";
  const canDGTCPValideTVA = role === "DGTCP" && isTVA && u.statut === "EN_VERIFICATION";
  const canDGTCPApurer = role === "DGTCP" && isTVA && u.statut === "QUITTANCE_DGI_ENREGISTREE";
  const myHasVisa = decisions.some(d => d.role === role && d.decision === "VISA");
  // Dossier débité : plus de rejet temporaire ni définitif (409 serveur).
  const canRejetTemp = peutEtreRejete(u) && !myHasVisa && rejetTempAutorise(role, u);
  const canReject = peutEtreRejete(u) && ((!circuitTresor && role === "DGD" && isDouane && ["DEMANDEE", "EN_VERIFICATION", "A_RECONTROLER"].includes(u.statut)) ||
    (role === "DGTCP" && isTVA && ["DEMANDEE", "EN_VERIFICATION", "VALIDEE"].includes(u.statut)) ||
    (circuitTresor && role === "DGTCP" && isDouane && ["EN_VERIFICATION", "EN_CORRECTION_DGD"].includes(u.statut)) ||
    (role === "DGTCP" && isDouane && ["VISE", "EN_CONTROLE_DGD", "CHEQUE_SAISI", "TRANSMISE_AU_PRESIDENT", "ENVOYEE_AU_TRESOR", "QUITTANCES_ENREGISTREES"].includes(u.statut)));
  const canDGDReVerify = !circuitTresor && role === "DGD" && isDouane && u.statut === "A_RECONTROLER";
  const canDGTCPReVerifyTVA = role === "DGTCP" && isTVA && u.statut === "A_RECONTROLER";

  const openRejets = decisions.filter(d => d.decision === "REJET_TEMP" && d.rejetTempStatus === "OUVERT");
  const resolvedRejets = decisions.filter(d => d.decision === "REJET_TEMP" && d.rejetTempStatus === "RESOLU");
  const visaDecisions = decisions.filter(d => d.decision === "VISA");
  const rejetDecisions = decisions.filter(d => (d.decision as string) === "REJET");
  const shownDecisionsCount = openRejets.length + resolvedRejets.length + visaDecisions.length + rejetDecisions.length;
  // Documents listés = versions actives seulement ; le compteur de la carte compte exactement cette liste.
  const visibleDocs = (() => {
    // La pièce « à signer » préparée par le Trésor n'est servie qu'aux directions : la garder visible.
    const allowedTvaTypes = isTVA ? new Set<string>([...tvaDocTypes, "CERTIFICAT_UTILISATION_A_SIGNER"]) : null;
    const maxVersion = new Map<string, number>();
    for (const d of docs) {
      if (d.actif === false || !d.type) continue;
      maxVersion.set(d.type, Math.max(maxVersion.get(d.type) ?? 0, d.version ?? 1));
    }
    return docs.filter(d => {
      if (d.actif === false) return false;
      // Sans indicateur `actif` explicite, une version remplacée par une plus récente n'est pas active.
      if (d.actif !== true && d.type && (d.version ?? 1) < (maxVersion.get(d.type) ?? 0)) return false;
      if (!allowedTvaTypes) return true;
      return allowedTvaTypes.has(d.type as TypeDocumentUtilisation);
    });
  })();

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3 flex-wrap">
          <Button variant="ghost" size="sm" onClick={smartBack}>
            <ArrowLeft className="h-4 w-4 me-1 rtl:rotate-180" /> {t("utilisations:detail.back")}
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              {isDouane ? <Ship className="h-6 w-6 text-primary" /> : <Building2 className="h-6 w-6 text-primary" />}
              {isDouane
                ? t("utilisations:detail.header.title_douane", { ref: displayRef(u) })
                : t("utilisations:detail.header.title_tva", { ref: displayRef(u) })}
            </h1>
            <ReferenceDepotLigne dossier={u} />
            <p className="text-muted-foreground text-sm mt-1">
              {t("utilisations:detail.header.credit_label")}{" "}<CreditLink id={u.certificatCreditId} reference={u.certificatReference || cert?.reference} numero={u.certificatNumero || cert?.numero} />
              {u.entrepriseNom && <> — {t("utilisations:detail.header.subtitle_company", { name: u.entrepriseNom })}</>}
              {u.demandeurEstSousTraitant && (
                <Badge variant="outline" className="ms-2 text-[10px] border-orange-300 text-orange-700 bg-orange-50">
                  {t("utilisations:detail.header.sous_traite_badge")}
                </Badge>
              )}
            </p>
            {u.demandeurEstSousTraitant && u.certificatTitulaireRaisonSociale && (
              <p className="text-xs text-muted-foreground mt-0.5">
                {t("utilisations:detail.header.titulaire_label")} <span className="font-medium">{u.certificatTitulaireRaisonSociale}</span>
              </p>
            )}
          </div>
          <Badge className={`text-sm px-3 py-1 ${STATUT_COLORS[u.statut]}`}>
            {tUtilisationStatutContextualise(u.statut, { circuitTresor: u.circuitTresor, type: u.type })}
          </Badge>
        </div>

        {(() => {
          const stepKey = etapeSuivante(u);
          if (!stepKey) return null;
          return (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-primary shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-foreground">{t("utilisations:next_step.title")}</p>
                <p className="text-muted-foreground mt-0.5">{t(`utilisations:next_step.${stepKey}`)}</p>
              </div>
            </div>
          );
        })()}



        {circuitTresor && u.statut === "EN_CORRECTION_DGD" && u.motifCorrectionDgd && !isDeposantUtilisation(role) && (
          <div className="rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm flex items-start gap-3 text-orange-900">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">{t("utilisations:circuit_tresor.motif_correction_titre")}</p>
              <p className="mt-0.5 whitespace-pre-wrap">{u.motifCorrectionDgd}</p>
            </div>
          </div>
        )}

        {mentionsEtapesDirections(u).map((m) => (
          <div key={m.cle} className={`rounded-lg border p-3 text-sm flex items-start gap-3 ${m.cle === "echeance_dgd" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
            {m.cle === "echeance_dgd" ? <Clock className="h-5 w-5 shrink-0 mt-0.5" /> : <ShieldCheck className="h-5 w-5 shrink-0 mt-0.5" />}
            <p>{t(`utilisations:etapes_directions.mentions.${m.cle}`, { date: formatDateTime(m.date), par: m.par })}</p>
          </div>
        ))}

        {informeSeulement && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm flex items-start gap-3 text-blue-900">
            <Info className="h-5 w-5 shrink-0 mt-0.5" />
            <p>{t("utilisations:circuit_tresor.informe_seulement")}</p>
          </div>
        )}

        {peutVoirRecu(role, u.statut) && <RecuDepotCard documents={docs} modele={recuUtilisation(u, { regenerated: true })} />}

        {u.statut === "REJETEE" && (u.motifRejet || u.dateRejet) && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm flex items-start gap-3" role="status">
            <XCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-foreground">{u.dateRejet ? t("utilisations:rejet_definitif.rejetee_le", { date: formatDate(u.dateRejet) }) : t("utilisations:rejet_definitif.rejetee")}</p>
              {u.motifRejet && <p className="text-muted-foreground mt-0.5 whitespace-pre-wrap">{u.motifRejet}</p>}
            </div>
          </div>
        )}

        {/* KPIs — 4 cartes harmonisées */}
        {(() => {
          const beforeVisa = ["BROUILLON","DEMANDEE","INCOMPLETE","A_RECONTROLER","EN_VERIFICATION"].includes(u.statut);
          const lignes = u.lignes || [];
          const propAuCi = lignes.filter(l => l.affectationEntreprise === "AU_CI").reduce((s,l)=>s+(Number(l.valeur)||0),0);
          const propAPayer = lignes.filter(l => l.affectationEntreprise === "A_PAYER").reduce((s,l)=>s+(Number(l.valeur)||0),0);
          const showCi = (u.totalPrisEnCharge != null && u.totalPrisEnCharge > 0) ? u.totalPrisEnCharge : (beforeVisa ? propAuCi : (u.totalPrisEnCharge ?? 0));
          const showAP = (u.totalAPayer != null && u.totalAPayer > 0) ? u.totalAPayer : (beforeVisa ? propAPayer : (u.totalAPayer ?? 0));
          const isPreview = beforeVisa && (propAuCi > 0 || propAPayer > 0) && (!u.totalPrisEnCharge && !u.totalAPayer);
          const montantTotal = isDouane && lignes.length > 0 ? lignes.reduce((s, l) => s + (Number(l.valeur) || 0), 0) : u.montant;
          const aRecalculer = !!(u as any)._totauxARecalculer;
          const previewNote = isPreview ? <span className="block text-[10px] italic text-muted-foreground">{t("utilisations:detail.kpi.preview_note")}</span> : null;

          const Kpi = ({ icon: Icon, label, value, note, tone = "primary" }: { icon: any; label: string; value: React.ReactNode; note?: React.ReactNode; tone?: "primary" | "accent" | "muted" }) => (
            <Card className="h-full border-t-4 border-t-primary/70 shadow-sm">
              <CardContent className="flex h-full items-start gap-3 p-5">
                <div className={`shrink-0 rounded-lg p-2 ${tone === "accent" ? "bg-accent/15 text-accent-foreground" : tone === "muted" ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary"}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
                  <div className="mt-1 text-lg font-bold tabular-nums text-foreground">{value}</div>
                  {note}
                </div>
              </CardContent>
            </Card>
          );

          return (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Kpi icon={CreditCard} label={t("utilisations:detail.kpi.montant_total")} value={fmtAmt(montantTotal)} />
              {isDouane && <Kpi icon={TrendingDown} label={t("utilisations:detail.kpi.total_au_ci")} value={aRecalculer ? <span className="text-sm font-medium italic text-muted-foreground">{t("utilisations:correction_rejet.a_recalculer")}</span> : fmtAmt(showCi)} note={aRecalculer ? null : previewNote} />}
              {isDouane && <Kpi icon={CircleDollarSign} tone="accent" label={t("utilisations:detail.kpi.total_a_payer")} value={aRecalculer ? <span className="text-sm font-medium italic text-muted-foreground">{t("utilisations:correction_rejet.a_recalculer")}</span> : fmtAmt(showAP)} note={aRecalculer ? null : previewNote} />}
              {isTVA && <Kpi icon={Building2} label={t("utilisations:detail.kpi.tva_collectee")} value={fmtAmt(u.montantTVAInterieure)} />}
              {cert && (
                <Kpi
                  icon={Info}
                  tone="muted"
                  label={t("utilisations:detail.kpi.soldes_cert")}
                  value={
                    <div className="space-y-1 text-sm font-normal">
                      <div className="flex justify-between gap-2"><span className="text-muted-foreground">{t("utilisations:detail.kpi.solde_cordon")}</span><span className="font-semibold">{fmtAmt(cert.soldeCordon)}</span></div>
                      <div className="flex justify-between gap-2"><span className="text-muted-foreground">{t("utilisations:detail.kpi.tva_import_restante")}</span><span className="font-semibold">{fmtAmt(cert.tvaImportationDouane)}</span></div>
                      <div className="flex justify-between gap-2"><span className="text-muted-foreground">{t("utilisations:detail.kpi.solde_tva_int")}</span><span className="font-semibold">{fmtAmt(cert.soldeTVA)}</span></div>
                    </div>
                  }
                />
              )}
            </div>
          );
        })()}

        {/* Info métier */}
        <Card>
          <CardHeader><CardTitle className="text-base">{t("utilisations:detail.info.title")}</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              {isDouane && (
                <>
                  <div><p className="text-muted-foreground">{t("utilisations:detail.info.numero_declaration")}</p><p className="font-medium">{joinNumeros(numerosDeclaration(u)) || "—"}</p></div>
                  <div><p className="text-muted-foreground">{t("utilisations:detail.info.numero_bulletin")}</p><p className="font-medium">{u.numeroBulletin || "—"}</p></div>
                  <div><p className="text-muted-foreground">{t("utilisations:detail.info.date_declaration")}</p><p className="font-medium">{formatDate(u.dateDeclaration)}</p></div>
                  <div><p className="text-muted-foreground">{t("utilisations:detail.info.sydonia")}</p><p className="font-medium">{u.enregistreeSYDONIA ? t("utilisations:detail.info.sydonia_yes") : t("utilisations:detail.info.sydonia_no")}</p></div>
                </>
              )}
              {isTVA && (
                <>
                  <div>
                    <p className="text-muted-foreground">{t("utilisations:detail.info.type_achat")}</p>
                    <p className="font-medium">{u.typeAchat === "ACHAT_LOCAL" ? t("utilisations:detail.info.achat_local") : u.typeAchat === "DECOMPTE" ? t("utilisations:detail.info.decompte") : (u.typeAchat || "—")}</p>
                  </div>
                  <div><p className="text-muted-foreground">{t("utilisations:detail.info.numero_facture")}</p><p className="font-medium">{joinNumeros(numerosFacture(u)) || "—"}</p></div>
                  <div><p className="text-muted-foreground">{t("utilisations:detail.info.numero_decompte")}</p><p className="font-medium">{u.numeroDecompte || "—"}</p></div>
                  <div><p className="text-muted-foreground">{t("utilisations:detail.info.date_facture")}</p><p className="font-medium">{formatDate(u.dateFacture)}</p></div>
                </>
              )}
              {u.origineArchiveLibelle && (
                <div className="col-span-2 md:col-span-4">
                  <p className="text-muted-foreground">{t("utilisations:detail.info.libelle_importe")}</p>
                  <p className="font-medium">{u.origineArchiveLibelle}</p>
                </div>
              )}
              <div><p className="text-muted-foreground">{t("utilisations:detail.info.numero_credit")}</p><p><CreditLink id={u.certificatCreditId} reference={u.certificatReference || cert?.reference} numero={u.certificatNumero || cert?.numero} /></p></div>
              <div><p className="text-muted-foreground">{t("utilisations:detail.info.date_creation")}</p><p className="font-medium">{formatDate(u.dateDemande ?? u.dateCreation)}</p></div>
              {u.dateLiquidation && <div><p className="text-muted-foreground">{t("utilisations:detail.info.date_liquidation")}</p><p className="font-medium">{formatDate(u.dateLiquidation)}</p></div>}
            </div>
          </CardContent>
        </Card>

        {/* Bulletin */}
        {isDouane && u.lignes && u.lignes.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                {t("utilisations:bulletin.title", { count: u.lignes.length })}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-20">{t("utilisations:bulletin.col_code")}</TableHead>
                    <TableHead>{t("utilisations:bulletin.col_name")}</TableHead>
                    <TableHead className="text-end w-40">{t("utilisations:bulletin.col_value")}</TableHead>
                    <TableHead className="w-36">{t("utilisations:bulletin.col_proposition")}</TableHead>
                    <TableHead className="w-44">{t("utilisations:bulletin.col_affectation")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {u.lignes.map(l => {
                    const val = Number(l.valeur) || 0;
                    const propose = l.affectationEntreprise ?? null;
                    return (
                      <TableRow key={l.id}>
                        <TableCell className="font-mono text-xs">{l.code}</TableCell>
                        <TableCell className="text-sm">{l.libelle}</TableCell>
                        <TableCell className="text-end font-medium">{fmtNum(l.valeur)}</TableCell>
                        <TableCell>
                          {val === 0 ? (
                            <span className="text-[10px] text-muted-foreground">—</span>
                          ) : propose === "AU_CI" ? (
                            <Badge variant="outline" className="border-emerald-300 text-emerald-700 text-[10px]">{t("utilisations:bulletin.affectation_au_ci")}</Badge>
                          ) : propose === "A_PAYER" ? (
                            <Badge variant="outline" className="border-amber-300 text-amber-700 text-[10px]">{t("utilisations:bulletin.affectation_a_payer")}</Badge>
                          ) : (
                            <span className="text-[10px] text-muted-foreground">{t("utilisations:bulletin.proposition_none")}</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {val === 0 ? (
                            <span className="text-[10px] text-muted-foreground">{t("utilisations:bulletin.affectation_not_required")}</span>
                          ) : (
                            <div className="flex flex-col gap-1 items-start">
                              {l.affectation === "AU_CI" ? (
                                <Badge className="bg-emerald-100 text-emerald-800 text-[10px]">{t("utilisations:bulletin.affectation_au_ci")}</Badge>
                              ) : l.affectation === "A_PAYER" ? (
                                <Badge className="bg-amber-100 text-amber-800 text-[10px]">{t("utilisations:bulletin.affectation_a_payer")}</Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px]">{t("utilisations:bulletin.affectation_pending")}</Badge>
                              )}
                              {l.affectationModifieeParDgd === true && (
                                <span className="text-[10px] text-amber-700 font-medium">{t("utilisations:bulletin.dgd_modified")}</span>
                              )}
                              {l.affectationModifieeParDgd === false && (
                                // Circuit « Trésor » : c'est le Trésor qui valide la liquidation ; la Douane
                                // n'apparaît que si elle a modifié la ligne à sa demande.
                                <span className="text-[10px] text-emerald-700 font-medium">
                                  {circuitTresor ? t("utilisations:bulletin.tresor_validated") : t("utilisations:bulletin.dgd_validated")}
                                </span>
                              )}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              {(() => {
                const visaStatuts: UtilisationStatut[] = ["EN_CONTROLE_DGD","VISE","VALIDEE","LIQUIDEE","APUREE","CLOTUREE","CERTIFICAT_EMIS","CHEQUE_SAISI","TRANSMISE_AU_PRESIDENT","ENVOYEE_AU_TRESOR","QUITTANCES_ENREGISTREES"];
                if (!visaStatuts.includes(u.statut)) return null;
                const lignesAuCi = (u.lignes || []).filter(l => l.affectation === "AU_CI" && (Number(l.valeur) || 0) > 0);
                const lignesAPayer = (u.lignes || []).filter(l => l.affectation === "A_PAYER" && (Number(l.valeur) || 0) > 0);
                const totalAuCi = lignesAuCi.reduce((s,l)=>s+(Number(l.valeur)||0),0);
                const totalAPayer = lignesAPayer.reduce((s,l)=>s+(Number(l.valeur)||0),0);
                const codesAPayer = lignesAPayer.map(l=>l.code).join(" + ");
                const codesAuCi = lignesAuCi.map(l=>l.code).join(" + ");
                const dateVisa = u.dateMiseAJour || u.dateDemande || u.dateCreation;
                const dateStr = formatDate(dateVisa || new Date());
                return (
                  <div className="border-t bg-muted/20 p-4">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold mb-3">
                      {circuitTresor ? t("utilisations:bulletin.annotation_title_tresor") : t("utilisations:bulletin.annotation_title")}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                      <div className="rounded-lg border-2 border-amber-400 bg-amber-50 p-4">
                        <p className="text-xs uppercase tracking-wide text-amber-700 font-semibold">{t("utilisations:bulletin.a_payer_box")}</p>
                        <p className="text-2xl font-bold text-amber-800 mt-1">{fmtAmt(totalAPayer)}</p>
                      </div>
                      <div className="rounded-lg border-2 border-primary bg-primary/5 p-4">
                        <p className="text-xs uppercase tracking-wide text-primary font-semibold">{t("utilisations:bulletin.au_ci_box")}</p>
                        <p className="text-2xl font-bold text-primary mt-1">{fmtAmt(totalAuCi)}</p>
                      </div>
                    </div>
                    <div className="rounded-lg border bg-background p-4 space-y-2 font-serif">
                      <p className="text-sm"><span className="font-semibold">{t("utilisations:bulletin.date_prefix", { date: dateStr })}</span></p>
                      {totalAPayer > 0 && (
                        <p className="text-sm">
                          <span className="underline font-semibold">{t("utilisations:bulletin.a_payer_line")}</span>{codesAPayer && <> : {codesAPayer}</>} (<span className="font-semibold">{fmtAmt(totalAPayer)}</span>) — <em
                            contentEditable
                            suppressContentEditableWarning
                            onBlur={(e) => setLettresAPayer(e.currentTarget.textContent || "")}
                            className="outline-none border-b border-dashed border-muted-foreground/40 focus:border-primary cursor-text"
                            title={t("utilisations:bulletin.edit_letters_title")}
                          >{lettresAPayer ?? numberToFrenchWords(totalAPayer)}</em>
                        </p>
                      )}
                      {totalAuCi > 0 && (
                        <p className="text-sm">
                          <span className="underline font-semibold">{t("utilisations:bulletin.au_ci_line")}</span>{codesAuCi && <> : {codesAuCi}</>} (<span className="font-semibold">{fmtAmt(totalAuCi)}</span>) — <em
                            contentEditable
                            suppressContentEditableWarning
                            onBlur={(e) => setLettresAuCi(e.currentTarget.textContent || "")}
                            className="outline-none border-b border-dashed border-muted-foreground/40 focus:border-primary cursor-text"
                            title={t("utilisations:bulletin.edit_letters_title")}
                          >{lettresAuCi ?? numberToFrenchWords(totalAuCi)}</em>
                        </p>
                      )}
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        )}

        {/* Chèque */}
        {isDouane && u.numeroCheque && (
          <Card className="border-s-4 border-s-indigo-500">
            <CardHeader><CardTitle className="text-base flex items-center gap-2"><CreditCard className="h-5 w-5 text-indigo-500" /> {t("utilisations:cheque.title")}</CardTitle></CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div><p className="text-muted-foreground">{t("utilisations:cheque.banque")}</p><p className="font-medium">{u.banqueNom || "—"}</p></div>
                <div><p className="text-muted-foreground">{t("utilisations:cheque.numero")}</p><p className="font-mono font-medium">{u.numeroCheque}</p></div>
                <div><p className="text-muted-foreground">{t("utilisations:cheque.montant")}</p><p className="font-bold">{fmtAmt(u.montantCheque)}</p></div>
                <div><p className="text-muted-foreground">{t("utilisations:cheque.date")}</p><p className="font-medium">{formatDate(u.dateCheque)}</p></div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Quittances */}
        {isDouane && u.quittances && u.quittances.length > 0 && (
          <Card className="border-s-4 border-s-teal-500">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-5 w-5 text-teal-500" />
                {t("utilisations:quittances.title", { count: u.quittances.length })}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("utilisations:quittances.col_numero")}</TableHead>
                    <TableHead>{t("utilisations:quittances.col_date")}</TableHead>
                    <TableHead className="text-end">{t("utilisations:quittances.col_montant")}</TableHead>
                    <TableHead>{t("utilisations:quittances.col_reference")}</TableHead>
                    <TableHead>{t("utilisations:quittances.col_justificatif")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {u.quittances.map((q, i) => (
                    <TableRow key={q.id ?? i}>
                      <TableCell className="font-mono">{q.numeroQuittance}</TableCell>
                      <TableCell>{formatDate(q.dateQuittance)}</TableCell>
                      <TableCell className="text-end font-medium">{fmtNum(q.montant)}</TableCell>
                      <TableCell className="text-xs">{q.referencePaiement || "—"}</TableCell>
                      <TableCell>
                        {((q as any).documentId || q.documentChemin) ? (
                          <DocumentButton doc={fileDoc({ id: (q as any).documentId, chemin: q.documentChemin, nomFichier: q.documentNomFichier })} onError={onFileError} icon={FileText} variant="link" size="sm" className="h-auto p-0 text-xs">
                            {q.documentNomFichier || t("utilisations:quittances.see_doc")}
                          </DocumentButton>
                        ) : <span className="text-xs text-muted-foreground">{piecesAdminReservees ? t("utilisations:documents.reservees_admin_short") : "—"}</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/40 font-medium">
                    <TableCell colSpan={2} className="text-end">{t("utilisations:quittances.total")}</TableCell>
                    <TableCell className="text-end">{fmtNum(u.quittances.reduce((s, q) => s + Number(q.montant || 0), 0))}</TableCell>
                    <TableCell colSpan={2} />
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Traçabilité Liquidation Douane */}
        {cuVisible && isDouane && resultatDebitVisible(u) && (
          <Card className="border-s-4 border-s-blue-500">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2"><TrendingDown className="h-5 w-5 text-blue-500" /> {t("utilisations:traceability_liq.title")}</CardTitle>
              <Button size="sm" variant="outline" disabled={liqPdfPending} aria-busy={liqPdfPending || undefined} onClick={() => {
                trackDocumentTask(liqPdfKey, "generate", t("utilisations:traceability_liq.download_pdf"), () => generateLiquidationPdf(u, cert)).catch(onFileError);
              }}>
                {liqPdfPending ? <Loader2 className="h-4 w-4 animate-spin me-2" /> : <Download className="h-4 w-4 me-2" />} {t("utilisations:traceability_liq.download_pdf")}
              </Button>
            </CardHeader>
            <CardContent>
              {/* Le cordon porte les droits ; la TVA d'importation est retirée du solde de TVA du cordon. Afficher
                  le total imputé entre « avant » et « après » donnait 700 000 − 800 000 = 400 000.
                  Avant liquidation, les soldes ne sont pas encore connus : « — » plutôt que « 0 ». */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div><p className="text-muted-foreground">{t("utilisations:traceability_liq.solde_avant")}</p><p className="font-bold">{u.soldeCordonAvant != null ? fmtAmt(u.soldeCordonAvant) : "—"}</p></div>
                <div><p className="text-muted-foreground">{t("utilisations:traceability_liq.montant_impute_cordon")}</p><p className="font-bold text-destructive">{u.soldeCordonAvant != null && u.soldeCordonApres != null ? `- ${fmtAmt(Number(u.soldeCordonAvant) - Number(u.soldeCordonApres))}` : "—"}</p></div>
                <div><p className="text-muted-foreground">{t("utilisations:traceability_liq.solde_apres")}</p><p className="font-bold text-emerald-600">{u.soldeCordonApres != null ? fmtAmt(u.soldeCordonApres) : "—"}</p></div>
                <div><p className="text-muted-foreground">{t("utilisations:traceability_liq.tva_to_stock")}</p><p className="font-bold text-blue-600">{u.montantTVADouane != null ? `− ${fmtAmt(u.montantTVADouane)}` : "—"}</p></div>
              </div>
              {u.soldeCordonApres != null && (
                <p className="text-xs text-muted-foreground mt-3">{t("utilisations:traceability_liq.total_ci", { montant: fmtAmt(u.montant) })}</p>
              )}
            </CardContent>
          </Card>
        )}

        {/* Traçabilité Apurement TVA */}
        {isTVA && u.quittanceDgi && (
          <Card className="border-s-4 border-s-teal-500">
            <CardHeader><CardTitle className="text-base flex items-center gap-2"><FileText className="h-5 w-5 text-teal-500" /> {t("utilisations:quittance_dgi.title")}</CardTitle></CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div><p className="text-muted-foreground">{t("utilisations:quittance_dgi.numero")}</p><p className="font-bold">{u.quittanceDgi.numeroQuittance}</p></div>
                <div><p className="text-muted-foreground">{t("utilisations:quittance_dgi.date")}</p><p className="font-medium">{formatDate(u.quittanceDgi.dateQuittance)}</p></div>
                <div><p className="text-muted-foreground">{t("utilisations:quittance_dgi.montant")}</p><p className="font-bold">{fmtAmt(u.quittanceDgi.montant)}</p></div>
                <div>
                  <p className="text-muted-foreground">{t("utilisations:quittance_dgi.justificatif")}</p>
                  {(u.quittanceDgi.documentChemin || u.quittanceDgi.documentId) ? (
                    <DocumentButton doc={fileDoc({ id: u.quittanceDgi.documentId, chemin: u.quittanceDgi.documentChemin, nomFichier: u.quittanceDgi.documentNomFichier })} onError={onFileError} icon={FileText} variant="link" size="sm" className="h-auto p-0">
                      {u.quittanceDgi.documentNomFichier || t("utilisations:quittance_dgi.voir")}
                    </DocumentButton>
                  ) : <p className="text-xs text-muted-foreground">{piecesAdminReservees ? t("utilisations:documents.reservees_admin_short") : "—"}</p>}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {cuVisible && carteCertificatVisible(u) && (
          <Card className="border-s-4 border-s-primary">
            <CardHeader className="flex flex-row items-center justify-between gap-2 flex-wrap">
              <CardTitle className="text-base flex items-center gap-2"><FileText className="h-5 w-5 text-primary" /> {t("utilisations:certificat_utilisation.title")}</CardTitle>
              {cuEtat && (
                <Badge variant="outline">{cuEtat.certificatSigneDepose ? t("utilisations:certificat_utilisation.signe_depose") : t("utilisations:certificat_utilisation.signe_absent")}</Badge>
              )}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-4">
                <div><p className="text-muted-foreground">{t("utilisations:certificat_utilisation.numero")}</p><p className="font-bold">{u.numeroCertificatUtilisation || (u.repriseArchive ? t("utilisations:certificat_utilisation.reprise_archive") : t("utilisations:certificat_utilisation.non_emis"))}</p></div>
                <div><p className="text-muted-foreground">{t("utilisations:certificat_utilisation.date")}</p><p className="font-medium">{u.dateCertificatUtilisation ? formatDate(u.dateCertificatUtilisation) : "—"}</p></div>
              </div>
              {u.statut === "CLOTUREE" && !u.numeroCertificatUtilisation && (
                <p className="text-xs text-muted-foreground">{t("utilisations:certificat_utilisation.historique")}</p>
              )}
              {role === "PRESIDENT" && cuEtat && !cuEtat.emissible && !cuEmis && u.statut !== "CLOTUREE" && cuEtat.motifBlocage && (
                <p className="text-xs text-muted-foreground">{cuEtat.motifBlocage}</p>
              )}
              {u.montantImputeAvantModification != null && (
                <p className="text-xs rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 px-2 py-1.5">
                  {t("utilisations:montants_president.mention", { avant: fmtAmt(u.montantImputeAvantModification), date: u.dateModificationPresident ? formatDate(u.dateModificationPresident) : "—" })}
                  {u.motifModificationPresident && <> — {u.motifModificationPresident}</>}
                </p>
              )}
              <div className="flex flex-wrap gap-2 justify-end">
                {canModifierMontants && (
                  <Button size="sm" variant="outline" onClick={() => setMontantsOpen(true)}>
                    <PenLine className="h-4 w-4 me-2" /> {t("utilisations:montants_president.button")}
                  </Button>
                )}
                {role === "PRESIDENT" && (cuEtat?.emissible || cuEmis) && (
                  <Button size="sm" onClick={() => setCuSignOpen(true)}>
                    <ShieldCheck className="h-4 w-4 me-2" />
                    {cuEmis ? t("utilisations:certificat_utilisation.resigner") : t("utilisations:certificat_utilisation.emettre")}
                  </Button>
                )}
                {role === "ADMIN_SI" && u.statut !== "CLOTUREE" && (
                  <Button size="sm" variant="outline" onClick={() => setCuAdminOpen(true)}>
                    <ShieldCheck className="h-4 w-4 me-2" /> {t("utilisations:certificat_utilisation.admin_title")}
                  </Button>
                )}
                {role === "ADMIN_SI" && u.numeroCertificatUtilisation && (
                  <Button size="sm" variant="outline" onClick={() => { void generateCuPdf(u, { apposition: { mode: "MANUSCRIT_SCANNE" } }); }}>
                    <Download className="h-4 w-4 me-2" /> {t("utilisations:certificat_utilisation.admin_model")}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {cuVisible && isTVA && !!u.numeroCertificatUtilisation && (
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={handleDownloadTvaPdf} disabled={tvaPdfLoading}>
              {tvaPdfLoading ? <Loader2 className="h-4 w-4 animate-spin me-2" /> : <FileText className="h-4 w-4 me-2" />}
              {t("utilisations:quittance_dgi.telecharger_certificat")}
            </Button>
          </div>
        )}

        {isTVA && resultatDebitVisible(u) && (
          <Card className="border-s-4 border-s-emerald-500">
            <CardHeader><CardTitle className="text-base flex items-center gap-2"><CircleDollarSign className="h-5 w-5 text-emerald-500" /> {t("utilisations:traceability_apur.title")}</CardTitle></CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                  <div><p className="text-muted-foreground">{t("utilisations:traceability_apur.tva")}</p><p className="font-bold">{fmtAmt(u.montantTVAInterieure)}</p></div>
                  <div><p className="text-muted-foreground">{t("utilisations:traceability_apur.credit_used")}</p><p className="font-bold">{fmtAmt(u.creditInterieurUtilise)}</p></div>
                  <div><p className="text-muted-foreground">{t("utilisations:traceability_apur.paiement_entreprise")}</p><p className={`font-bold ${(u.paiementEntreprise ?? 0) > 0 ? "text-amber-600" : ""}`}>{fmtAmt(u.paiementEntreprise)}</p></div>
                  <div>
                    <p className="text-muted-foreground">{t("utilisations:traceability_apur.solde_tva")}</p>
                    <p className="font-medium">{fmtAmt(u.soldeTVAAvant)} → <span className="font-bold">{fmtAmt(u.soldeTVAApres)}</span></p>
                  </div>
                </div>
                <div className={`p-3 rounded-lg text-sm ${(u.montantTVAInterieure ?? 0) === 0 ? "bg-muted" : "bg-amber-50 border border-amber-200 dark:bg-amber-950/30"}`}>
                  {(u.montantTVAInterieure ?? 0) === 0 && <p className="flex items-center gap-2"><Minus className="h-4 w-4" /> {t("utilisations:traceability_apur.cas1")}</p>}
                  {(u.montantTVAInterieure ?? 0) > 0 && (u.paiementEntreprise ?? 0) === 0 && (
                    <p className="flex items-center gap-2"><TrendingDown className="h-4 w-4 text-amber-600" /> {t("utilisations:traceability_apur.cas2a", { montant: fmtAmt(u.creditInterieurUtilise) })}</p>
                  )}
                  {(u.paiementEntreprise ?? 0) > 0 && (
                    <p className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-600" /> {t("utilisations:traceability_apur.cas2b", { interne: fmtAmt(u.creditInterieurUtilise), paiement: fmtAmt(u.paiementEntreprise) })}</p>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Documents */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                {t("utilisations:documents.title", { count: visibleDocs.length })}
              </CardTitle>
              {canUploadDoc && (
                <Button size="sm" variant="outline" onClick={() => setShowUpload(true)}>
                  <Upload className="h-4 w-4 me-2" /> {t("utilisations:documents.add")}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {(() => {
              return visibleDocs.length === 0 ? (
                <p className="text-center text-muted-foreground py-4">{piecesAdminReservees ? t("utilisations:documents.reservees_admin") : t("utilisations:documents.empty")}</p>
              ) : (
                <div className="space-y-2">
                  {visibleDocs.map(d => (
                    <div key={d.id} className="flex items-center justify-between p-3 rounded-lg border">
                      <div>
                        <p className="font-medium text-sm">{d.nomFichier}</p>
                        <p className="text-xs text-muted-foreground">
                          {d.type ? `${tTypeDocument(d.type) || d.type.replace(/_/g, " ")} · ` : ""}
                          {t("utilisations:documents.version_short", { n: d.version || 1 })}
                        </p>
                      </div>
                      {(d.id || d.chemin) && (
                        <DocumentButton doc={fileDoc(d)} onError={onFileError} variant="ghost" size="sm">{t("utilisations:documents.open")}</DocumentButton>
                      )}
                    </div>
                  ))}
                </div>
              );
            })()}
          </CardContent>
        </Card>

        {/* Decisions / Rejets */}
        {shownDecisionsCount > 0 && (
          <Card>
            <CardHeader><CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="h-5 w-5" /> {t("utilisations:decisions_section.title", { count: shownDecisionsCount })}</CardTitle></CardHeader>
            <CardContent>
              <div className="space-y-3">
                {openRejets.map(d => (
                  <div key={d.id} className="p-3 rounded-lg border-2 border-amber-400 bg-amber-50/50 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="destructive" className="text-xs">{t("utilisations:decisions_section.rejet_ouvert")}</Badge>
                      <span className="text-sm font-medium">{d.utilisateurNom || d.role}</span>
                      {d.dateDecision && <span className="text-xs text-muted-foreground">{formatDate(d.dateDecision)}</span>}
                    </div>
                    {d.motifRejet && <p className="text-sm">{d.motifRejet}</p>}
                    {d.documentsDemandes && d.documentsDemandes.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        <span className="text-xs text-muted-foreground">{t("utilisations:decisions_section.documents_demandes")}</span>
                        {d.documentsDemandes.map(doc => <Badge key={doc} variant="outline" className="text-[10px]">{tTypeDocument(doc) || doc.replace(/_/g, " ")}</Badge>)}
                      </div>
                    )}
                    {d.rejetTempResponses && d.rejetTempResponses.length > 0 && (
                      <div className="ms-4 space-y-1 border-s-2 border-muted ps-3">
                        {d.rejetTempResponses.map((r: RejetTempResponseDto, i) => (
                          <div key={i} className="text-sm">
                            <span className="text-muted-foreground">{r.auteurNom || r.utilisateurNom || t("utilisations:decisions_section.default_response_author")} :</span> {r.message}
                            {r.documentUrl && <Badge className="ms-1 text-[10px]">{t("utilisations:decisions_section.doc_badge")}</Badge>}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2 mt-2">
                      {DROITS.repondreRejetUtilisation(hasPermission) && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => { setRespondDecision(d); setRespondWithUpload(false); setResponseMsg(""); setResponseFile(null); setResponseFiles({}); }}>
                            {t("utilisations:decisions_section.respond")}
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => { setRespondDecision(d); setRespondWithUpload(true); setResponseMsg(""); setResponseFile(null); setResponseFiles({}); }}>
                            <Upload className="h-3.5 w-3.5 me-1" /> {t("utilisations:decisions_section.upload_doc")}
                          </Button>
                        </>
                      )}
                      {d.role === role && (
                        <Button size="sm" variant="outline" className="text-emerald-600" onClick={() => handleResolveRejet(d.id)}>
                          <CheckCircle2 className="h-4 w-4 me-1" /> {t("utilisations:decisions_section.mark_resolved")}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
                {visaDecisions.map(d => (
                  <div key={d.id} className="p-2 rounded border text-sm border-emerald-300 bg-emerald-50/50">
                    <div className="flex items-center gap-2">
                      <Badge variant="default" className="text-[10px]">{tTypeDecision("VISA")}</Badge>
                      <span className="text-muted-foreground">{d.utilisateurNom || d.role}</span>
                      {d.dateDecision && <span className="text-xs text-muted-foreground">{formatDate(d.dateDecision)}</span>}
                    </div>
                    {d.motifRejet && <p className="text-muted-foreground mt-1">{d.motifRejet}</p>}
                  </div>
                ))}
                {rejetDecisions.map(d => (
                  <div key={d.id} className="p-2 rounded border text-sm border-destructive/40 bg-destructive/5">
                    <div className="flex items-center gap-2">
                      <Badge variant="destructive" className="text-[10px]">{tTypeDecision("REJET")}</Badge>
                      <span className="text-muted-foreground">{d.utilisateurNom || d.role}</span>
                      {d.dateDecision && <span className="text-xs text-muted-foreground">{formatDate(d.dateDecision)}</span>}
                    </div>
                    {d.motifRejet && <p className="text-muted-foreground mt-1">{d.motifRejet}</p>}
                  </div>
                ))}
                {resolvedRejets.map(d => (
                  <div key={d.id} className="p-2 rounded border text-sm border-muted bg-muted/30">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="text-[10px]">{tTypeDecision("REJET_TEMP")}</Badge>
                      <span className="text-muted-foreground">{d.utilisateurNom || d.role}</span>
                      {d.dateDecision && <span className="text-xs text-muted-foreground">{formatDate(d.dateDecision)}</span>}
                      <Badge className="text-[10px] bg-emerald-100 text-emerald-800">{t("utilisations:decisions_section.resolved_badge")}</Badge>
                    </div>
                    {d.motifRejet && <p className="text-muted-foreground mt-1">{d.motifRejet}</p>}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Actions */}
        {(canDGDVerify || canDGDAnnoterEtViser || canDGDCorriger || !!acteurDgd || !!acteurDgi || canDGTCPDemanderCorrection || canDGTCPValiderLiquidation || canDGTCPLiquider || canDGTCPVerifyTVA || canDGTCPValideTVA || canDGTCPApurer || canRejetTemp || canReject || canDGDReVerify || canDGTCPReVerifyTVA || canEntrepriseCheque || canDGTCPTransmettre || canEntrepriseCorriger || canDGTCPEnvoyerTresor || canDGTCPQuittances || !!clotureMode || canDGIQuittance) && (
          <Card>
            <CardHeader><CardTitle className="text-base">{t("utilisations:detail.actions_section")}</CardTitle></CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-3">
                {canDGDVerify && <Button onClick={() => handleStatut("EN_VERIFICATION")} disabled={actionLoading}>{actionLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:actions.prendre_en_charge")}</Button>}
                {canDGDReVerify && <Button onClick={() => handleStatut("EN_VERIFICATION")} disabled={actionLoading}>{actionLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:actions.re_verifier")}</Button>}
                {canDGDAnnoterEtViser && (
                  <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => {
                    const init: Record<number, AffectationTaxe> = {};
                    (u.lignes || []).forEach(l => {
                      // Pré-remplissage : proposition entreprise prioritaire (nouveau flux), sinon décision existante.
                      const pref = l.affectationEntreprise ?? l.affectation;
                      if (pref) init[l.id] = pref;
                    });
                    setLiqDecisions(init);
                    setLiqMode("visa");
                    setShowLiq(true);
                  }}><Landmark className="h-4 w-4 me-2" /> {t("utilisations:actions.annoter_viser")}</Button>
                )}
                {canDGDCorriger && (
                  <Button className="bg-orange-600 hover:bg-orange-700" onClick={() => {
                    const init: Record<number, AffectationTaxe> = {};
                    (u.lignes || []).forEach(l => {
                      // Pré-remplissage : affectation en place (correction précédente), sinon proposition entreprise.
                      const pref = l.affectation ?? l.affectationEntreprise;
                      if (pref) init[l.id] = pref;
                    });
                    setLiqDecisions(init);
                    setLiqBulletinFile(null);
                    setLiqMode("correction");
                    setShowLiq(true);
                  }}><Landmark className="h-4 w-4 me-2" /> {t("utilisations:circuit_tresor.corriger_bulletin")}</Button>
                )}
                {acteurDgd && (
                  <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setEtapeDirection("validation_dgd")}>
                    <ShieldCheck className="h-4 w-4 me-2" /> {t("utilisations:etapes_directions.validation_dgd.bouton")}
                  </Button>
                )}
                {acteurDgi && (
                  <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setEtapeDirection("visa_dgi")}>
                    <ShieldCheck className="h-4 w-4 me-2" /> {t("utilisations:etapes_directions.visa_dgi.bouton")}
                  </Button>
                )}
                {canDGTCPValiderLiquidation && (
                  <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setConfirmGeste("VALIDER_LIQUIDATION_TRESOR")} disabled={actionLoading}>
                    <ShieldCheck className="h-4 w-4 me-2" /> {t("utilisations:circuit_tresor.valider_liquidation")}
                  </Button>
                )}
                {canDGTCPDemanderCorrection && (
                  <Button variant="outline" className="text-orange-700 border-orange-300" onClick={() => { setMotifCorrection(""); setShowDemandeCorrection(true); }}>
                    <Ship className="h-4 w-4 me-2" /> {t("utilisations:circuit_tresor.demander_correction")}
                  </Button>
                )}
                {canEntrepriseCheque && (
                  <Button className="bg-indigo-600 hover:bg-indigo-700" onClick={() => {
                    setChequeForm({
                      banqueNom: u.banqueNom || "",
                      numeroCheque: u.numeroCheque || "",
                      montantCheque: u.montantCheque != null ? String(u.montantCheque) : (u.totalAPayer != null ? String(u.totalAPayer) : ""),
                      dateCheque: "",
                    });
                    setShowCheque(true);
                  }}><CreditCard className="h-4 w-4 me-2" /> {t("utilisations:actions.saisir_cheque")}</Button>
                )}
                {canEntrepriseCorriger && (
                  <Button variant="outline" onClick={() => navigate(`/dashboard/utilisations?edit=${u.id}`)}>
                    <FileText className="h-4 w-4 me-2" /> {t("utilisations:correction_rejet.button")}
                  </Button>
                )}
                {canDGTCPTransmettre && (
                  <Button onClick={handleTransmettrePresident} disabled={transmissionLoading}>
                    {transmissionLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />}
                    <Send className="h-4 w-4 me-2" /> {circuitTresor ? t("utilisations:circuit_tresor.generer_transmettre") : t("utilisations:transmission_president.button")}
                  </Button>
                )}
                {canDGTCPEnvoyerTresor && (
                  <Button className="bg-sky-600 hover:bg-sky-700" onClick={handleEnvoyerTresor} disabled={envoiLoading}>
                    {envoiLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />}
                    <Ship className="h-4 w-4 me-2" /> {t("utilisations:actions.envoyer_tresor")}
                  </Button>
                )}
                {canDGTCPQuittances && (
                  <Button className="bg-teal-600 hover:bg-teal-700" onClick={() => {
                    setQuittancesForm(
                      (u.quittances && u.quittances.length > 0)
                        ? u.quittances.map(q => ({
                            numeroQuittance: q.numeroQuittance,
                            dateQuittance: q.dateQuittance ? q.dateQuittance.slice(0, 10) : "",
                            montant: q.montant,
                            referencePaiement: q.referencePaiement,
                          }))
                        : [{ numeroQuittance: "", dateQuittance: "", montant: u.totalPrisEnCharge || 0, referencePaiement: "" }]
                    );
                    setQuittancesFiles({});
                    setShowQuittances(true);
                  }}><FileText className="h-4 w-4 me-2" /> {u.quittances && u.quittances.length > 0 ? t("utilisations:actions.modifier_quittances") : t("utilisations:actions.saisir_quittances")}</Button>
                )}
                {canDGTCPVerifyTVA && <Button onClick={() => handleStatut("EN_VERIFICATION")} disabled={actionLoading}>{actionLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:actions.passer_verification")}</Button>}
                {canDGTCPReVerifyTVA && <Button onClick={() => handleStatut("EN_VERIFICATION")} disabled={actionLoading}>{actionLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:actions.re_verifier")}</Button>}
                {canDGTCPValideTVA && <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setConfirmGeste("VALIDER_TVA")} disabled={actionLoading}>{actionLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:actions.valider")}</Button>}
                {canDGTCPLiquider && <Button className="bg-blue-600 hover:bg-blue-700" onClick={() => setConfirmGeste("LIQUIDER_DOUANE")} disabled={liqLoading}>
                  {liqLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />}
                  <Landmark className="h-4 w-4 me-2" /> {t("utilisations:actions.liquider_certificat")}
                </Button>}
                {clotureMode && (
                  <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => { setClotureMotif(""); setShowCloture(true); }} disabled={clotureLoading}>
                    {clotureLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />}
                    <CheckCircle2 className="h-4 w-4 me-2" /> {t("utilisations:actions.cloturer")}
                  </Button>
                )}
                {canDGIQuittance && (
                  <Button className="bg-teal-600 hover:bg-teal-700" onClick={() => {
                    const q = u.quittanceDgi;
                    setQDgiForm({
                      numeroQuittance: q?.numeroQuittance || "",
                      dateQuittance: q?.dateQuittance ? q.dateQuittance.slice(0, 10) : "",
                      // Première saisie : préremplie avec la TVA de la demande (modifiable).
                      montant: montantQuittanceDgiInitial(u),
                    });
                    setQDgiFile(null);
                    setShowQDgi(true);
                  }}><FileText className="h-4 w-4 me-2" /> {u.quittanceDgi ? t("utilisations:quittance_dgi.modifier") : t("utilisations:quittance_dgi.deposer")}</Button>
                )}
                {canDGTCPApurer && <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setShowApur(true)}><CircleDollarSign className="h-4 w-4 me-2" /> {t("utilisations:actions.proceder_apurement")}</Button>}
                {canRejetTemp && <Button variant="outline" className="text-amber-600 border-amber-300" onClick={() => { setShowRejet(true); setRejetMotif(""); setRejetDocs([]); }}><AlertTriangle className="h-4 w-4 me-1" /> {t("utilisations:actions.rejet_temp")}</Button>}
                {canReject && <Button variant="destructive" onClick={() => { setRejetDefMotif(""); setRejetDefOpen(true); }} disabled={actionLoading}><XCircle className="h-4 w-4 me-2" /> {t("utilisations:actions.rejeter_definitivement")}</Button>}
              </div>
              {canDGTCPLiquider && (
                <p className="text-xs text-muted-foreground mt-3">
                  <Trans
                    i18nKey="utilisations:detail.actions_hint_liquidation"
                    values={{
                      hors_tva: fmtAmt((u.totalPrisEnCharge ?? 0) - (u.montantTVADouane ?? 0)),
                      tva: fmtAmt(u.montantTVADouane),
                    }}
                    components={{ strong: <strong /> }}
                  />
                </p>
              )}
              {canDGTCPValiderLiquidation && (
                <p className="text-xs text-muted-foreground mt-3">{t("utilisations:circuit_tresor.aide_instruction")}</p>
              )}
              {role === "DGD" && isDouane && (u.lignes?.length || 0) === 0 && (
                <p className="text-xs text-amber-700 mt-3">{t("utilisations:detail.actions_no_lines_hint")}</p>
              )}
            </CardContent>
          </Card>
        )}

        <DiscussionCommissionPanel contexte="UTILISATION" dossierId={u.id} dossierStatut={u.statut as string} />

        {/* Correction administrateur (ADMIN_SI) — disponible quel que soit le statut */}
        <AdminCorrectionCard
          entity="UTILISATION"
          entityId={u.id}
          fields={[
            // A120 : sur une TVA intérieure, le champ montre la TVA retenue au calcul (celle que
            // l'apurement retire du crédit), et non un montant affiché qui pourrait en différer.
            // Montant affiché et TVA retenue déjà différents (dossiers d'avant la correction) : le
            // champ part vide pour que l'un comme l'autre puisse être saisi et appliqué.
            u.type === "TVA_INTERIEURE"
              ? (() => {
                  const ecart = u.montant != null && u.montantTVAInterieure != null
                    && Number(u.montant) !== Number(u.montantTVAInterieure);
                  return {
                    key: "montant", label: t("common:admin_correction.champs.montant"), type: "number" as const,
                    value: ecart ? "" : (u.montantTVAInterieure ?? u.montant ?? ""),
                    hint: ecart
                      ? t("utilisations:admin_correction.montant_ecart", { affiche: fmtAmt(u.montant), retenu: fmtAmt(u.montantTVAInterieure) })
                      : t("utilisations:admin_correction.montant_tva"),
                  };
                })()
              : { key: "montant", label: t("common:admin_correction.champs.montant"), type: "number" as const, value: u.montant ?? "" },
            ...(u.type === "DOUANIER"
              ? [
                  {
                    key: "numerosDeclaration", label: t("common:admin_correction.champs.numeros_declaration"), type: "list" as const, value: joinNumeros(numerosDeclaration(u)),
                    hint: t("utilisations:numeros.admin_hint"),
                  },
                  { key: "numeroBulletin", label: t("common:admin_correction.champs.numero_bulletin"), type: "text" as const, value: u.numeroBulletin ?? "" },
                  { key: "dateDeclaration", label: t("common:admin_correction.champs.date_declaration"), type: "date" as const, value: u.dateDeclaration ?? "" },
                ]
              : []),
          ]}
          documents={docs}
          extraDocTypes={[...UTILISATION_DOCUMENT_TYPES]}
          docLabel={(code) => tTypeDocument(code) || code.replace(/_/g, " ")}
          onSuccess={fetchAll}
          portee={u.type === "TVA_INTERIEURE" ? t("utilisations:admin_correction.portee_tva") : undefined}
        />
      </div>



      {/* Rejet définitif : motif obligatoire (400 serveur sinon). */}
      <Dialog open={rejetDefOpen} onOpenChange={(o) => { if (!actionLoading) setRejetDefOpen(o); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("utilisations:rejet_definitif.title", { ref: displayRef(u) })}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{t("utilisations:rejet_definitif.description")}</p>
          <div className="space-y-1.5">
            <Label htmlFor="rejet-def-motif">{t("utilisations:rejet_definitif.motif")} *</Label>
            <Textarea id="rejet-def-motif" rows={3} value={rejetDefMotif} onChange={(e) => setRejetDefMotif(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejetDefOpen(false)} disabled={actionLoading}>{t("common:actions.cancel")}</Button>
            <Button variant="destructive" disabled={actionLoading || !rejetDefMotif.trim()} onClick={async () => { await handleStatut("REJETEE", rejetDefMotif.trim()); setRejetDefOpen(false); }}>
              {actionLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:rejet_definitif.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Circuit « Trésor » : validation du bulletin par la Douane, visa de la liquidation TVA par la DGI */}
      {etapeDirection && acteurEtapeOuverte && (
        <EtapeDirectionDialog
          etape={etapeDirection}
          acteur={acteurEtapeOuverte}
          utilisation={u}
          onClose={() => setEtapeDirection(null)}
          onDone={(next) => {
            setEtapeDirection(null);
            setUtil((cur) => (cur ? { ...cur, ...next } : next));
            toast({ title: tSuccess(), description: t(`utilisations:etapes_directions.${etapeDirection}.fait`) });
            void fetchAll();
          }}
        />
      )}

      {/* Correction des montants par le Président, avant l'émission (crédit déjà débité) */}
      {montantsOpen && (
        <MontantsPresidentDialog
          utilisation={u}
          onClose={() => setMontantsOpen(false)}
          onDone={(next) => {
            setMontantsOpen(false);
            setUtil((cur) => (cur ? { ...cur, ...next } : next));
            toast({ title: tSuccess(), description: t("utilisations:montants_president.done") });
            void fetchAll();
          }}
        />
      )}

      {/* Liquidation Dialog — visa DGD */}
      <Dialog open={showLiq} onOpenChange={setShowLiq}>
        <DialogContent className="sm:max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{liqMode === "correction" ? t("utilisations:circuit_tresor.correction_titre", { ref: displayRef(u) }) : t("utilisations:visa_dgd.title", { ref: displayRef(u) })}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            {liqMode === "correction" && u.motifCorrectionDgd && (
              <p className="text-sm rounded border border-orange-200 bg-orange-50 px-3 py-2 text-orange-900">
                <strong>{t("utilisations:circuit_tresor.motif_correction_titre")}</strong> {u.motifCorrectionDgd}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              {t("utilisations:visa_dgd.intro_prefix")}<strong>{t("utilisations:visa_dgd.intro_affectation")}</strong>{t("utilisations:visa_dgd.intro_middle")}
              <Badge variant="outline" className="mx-1">{t("utilisations:bulletin.affectation_au_ci")}</Badge>
              {t("utilisations:visa_dgd.intro_au_ci_note")}
              <Badge variant="outline" className="mx-1">{t("utilisations:bulletin.affectation_a_payer")}</Badge>
              {t("utilisations:visa_dgd.intro_a_payer_note")}
              <strong>{t("utilisations:visa_dgd.intro_zero")}</strong>
              {t("utilisations:visa_dgd.intro_suffix")}
            </p>
            {(!u.lignes || u.lignes.length === 0) ? (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-800">
                {t("utilisations:visa_dgd.no_lines")}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-24">{t("utilisations:visa_dgd.col_code")}</TableHead>
                    <TableHead>{t("utilisations:visa_dgd.col_name")}</TableHead>
                    <TableHead className="text-end w-36">{t("utilisations:visa_dgd.col_value_saisie")}</TableHead>
                    <TableHead className="w-40">{t("utilisations:visa_dgd.col_proposition")}</TableHead>
                    <TableHead className="text-end w-36">{t("utilisations:visa_dgd.col_value_override")}</TableHead>
                    <TableHead className="w-48">{t("utilisations:visa_dgd.col_affectation")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {u.lignes.map((l: LigneBulletinDto) => {
                    const isZero = (Number(l.valeur) || 0) === 0;
                    const propose = l.affectationEntreprise ?? null;
                    return (
                      <TableRow key={l.id}>
                        <TableCell className="font-mono text-xs">{l.code}</TableCell>
                        <TableCell className="text-sm">{l.libelle}</TableCell>
                        <TableCell className="text-end font-medium">{fmtNum(l.valeur)}</TableCell>
                        <TableCell>
                          {isZero ? (
                            <span className="text-[10px] text-muted-foreground">—</span>
                          ) : propose === "AU_CI" ? (
                            <Badge className="bg-emerald-100 text-emerald-800 text-[10px]">{t("utilisations:visa_dgd.proposition_au_ci")}</Badge>
                          ) : propose === "A_PAYER" ? (
                            <Badge className="bg-amber-100 text-amber-800 text-[10px]">{t("utilisations:visa_dgd.proposition_a_payer")}</Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px]">{t("utilisations:visa_dgd.proposition_none")}</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            className="h-8 text-xs text-end"
                            placeholder={isZero ? t("utilisations:visa_dgd.override_placeholder_zero") : t("utilisations:visa_dgd.override_placeholder")}
                            disabled={isZero}
                            value={liqValeurs[l.id] ?? ""}
                            onChange={(e) => setLiqValeurs(prev => ({ ...prev, [l.id]: e.target.value }))}
                          />
                        </TableCell>
                        <TableCell>
                          <Select
                            value={liqDecisions[l.id] || ""}
                            disabled={isZero}
                            onValueChange={(v) => setLiqDecisions(prev => ({ ...prev, [l.id]: v as AffectationTaxe }))}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder={isZero ? t("utilisations:visa_dgd.select_placeholder_zero") : t("utilisations:visa_dgd.select_placeholder")} />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="AU_CI">{t("utilisations:visa_dgd.option_au_ci")}</SelectItem>
                              <SelectItem value="A_PAYER">{t("utilisations:visa_dgd.option_a_payer")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
            {u.lignes && u.lignes.length > 0 && (
              <div className="space-y-2">
                <Label className="text-sm">{t("utilisations:visa_dgd.upload.label")}{bulletinAnnoteDepose && liqMode === "visa" ? ` — ${t("utilisations:visa_dgd.upload.optional_reannotation")}` : " *"}</Label>
                <Input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={(e) => setLiqBulletinFile(e.target.files?.[0] || null)}
                />
                {liqBulletinFile && <p className="text-xs text-muted-foreground">{t("utilisations:visa_dgd.upload.file_prefix", { name: liqBulletinFile.name })}</p>}
                {(!bulletinAnnoteDepose || liqMode === "correction") && !liqBulletinFile && <p className="text-xs text-destructive">{liqMode === "correction" ? t("utilisations:circuit_tresor.bulletin_requis") : t("utilisations:visa_dgd.upload.required")}</p>}
              </div>
            )}
            {u.lignes && u.lignes.length > 0 && (() => {
              const effVal = (l: LigneBulletinDto) => {
                const raw = liqValeurs[l.id];
                const n = raw !== undefined && raw !== "" ? Number(raw) : NaN;
                return !isNaN(n) ? n : (Number(l.valeur) || 0);
              };
              const lignesAuCi = u.lignes.filter(l => liqDecisions[l.id] === "AU_CI");
              const lignesAPayer = u.lignes.filter(l => liqDecisions[l.id] === "A_PAYER");
              const totalAuCi = lignesAuCi.reduce((s, l) => s + effVal(l), 0);
              const totalAPayer = lignesAPayer.reduce((s, l) => s + effVal(l), 0);
              const restant = u.lignes.filter(l => (Number(l.valeur) || 0) > 0 && !liqDecisions[l.id]).length;
              const codesAPayer = lignesAPayer.map(l => l.code).join(" + ");
              const codesAuCi = lignesAuCi.map(l => l.code).join(" + ");
              const today = formatDate(new Date());
              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-lg border-2 border-amber-400 bg-amber-50 p-4">
                      <p className="text-xs uppercase tracking-wide text-amber-700 font-semibold">{t("utilisations:bulletin.a_payer_box")}</p>
                      <p className="text-2xl font-bold text-amber-800 mt-1">{fmtAmt(totalAPayer)}</p>
                    </div>
                    <div className="rounded-lg border-2 border-primary bg-primary/5 p-4">
                      <p className="text-xs uppercase tracking-wide text-primary font-semibold">{t("utilisations:bulletin.au_ci_box")}</p>
                      <p className="text-2xl font-bold text-primary mt-1">{fmtAmt(totalAuCi)}</p>
                    </div>
                  </div>
                  <div className="rounded-lg border bg-muted/30 p-4 space-y-2 font-serif">
                    <p className="text-sm"><span className="font-semibold">{t("utilisations:bulletin.date_prefix", { date: today })}</span></p>
                    {totalAPayer > 0 && (
                      <p className="text-sm">
                        <span className="underline font-semibold">{t("utilisations:bulletin.a_payer_line")}</span> {codesAPayer && <>: {codesAPayer}</>} (<span className="font-semibold">{fmtAmt(totalAPayer)}</span>) — <em
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) => setLettresAPayerLiq(e.currentTarget.textContent || "")}
                          className="outline-none border-b border-dashed border-muted-foreground/40 focus:border-primary cursor-text"
                          title={t("utilisations:bulletin.edit_letters_title")}
                        >{lettresAPayerLiq ?? numberToFrenchWords(totalAPayer)}</em>
                      </p>
                    )}
                    {totalAuCi > 0 && (
                      <p className="text-sm">
                        <span className="underline font-semibold">{t("utilisations:bulletin.au_ci_line")}</span> {codesAuCi && <>: {codesAuCi}</>} (<span className="font-semibold">{fmtAmt(totalAuCi)}</span>) — <em
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) => setLettresAuCiLiq(e.currentTarget.textContent || "")}
                          className="outline-none border-b border-dashed border-muted-foreground/40 focus:border-primary cursor-text"
                          title={t("utilisations:bulletin.edit_letters_title")}
                        >{lettresAuCiLiq ?? numberToFrenchWords(totalAuCi)}</em>
                      </p>
                    )}
                  </div>
                  {restant > 0 && <div className="text-amber-700 text-xs">{t("utilisations:visa_dgd.lines_pending", { count: restant })}</div>}
                </div>
              );
            })()}
            <DialogFooter>
              <div className="flex flex-col items-start gap-2 w-full">
                {liqMode === "visa" && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2 w-full">
                    <AlertTriangle className="h-3.5 w-3.5 inline me-1" />
                    Attention : le visa est une action irréversible.
                  </p>
                )}
                <div className="flex gap-2 justify-end w-full">
                  <Button variant="outline" onClick={() => setShowLiq(false)}>{t("utilisations:visa_dgd.cancel")}</Button>
                  <Button className="bg-emerald-600 hover:bg-emerald-700" disabled={liqLoading || !u.lignes || u.lignes.length === 0 || u.lignes.some(l => (Number(l.valeur) || 0) > 0 && !liqDecisions[l.id]) || ((liqMode === "correction" || !bulletinAnnoteDepose) && !liqBulletinFile)} onClick={handleVisaDgd}>
                    {liqLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {liqMode === "correction" ? t("utilisations:circuit_tresor.renvoyer_tresor") : t("utilisations:visa_dgd.confirm")}
                  </Button>
                </div>
              </div>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Chèque Dialog */}
      <Dialog open={showCheque} onOpenChange={setShowCheque}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-indigo-500" /> {t("utilisations:cheque_dialog.title", { ref: displayRef(u) })}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {u.totalAPayer != null
                ? t("utilisations:cheque_dialog.intro_with_amount", { montant: fmtAmt(u.totalAPayer) })
                : t("utilisations:cheque_dialog.intro_no_amount")}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2"><Label>{t("utilisations:cheque_dialog.banque_label")} *</Label><Input value={chequeForm.banqueNom} onChange={e => setChequeForm(p => ({ ...p, banqueNom: e.target.value }))} placeholder={t("utilisations:cheque_dialog.banque_placeholder")} /></div>
              <div><Label>{t("utilisations:cheque_dialog.numero_label")} *</Label><Input value={chequeForm.numeroCheque} onChange={e => setChequeForm(p => ({ ...p, numeroCheque: e.target.value }))} placeholder={t("utilisations:cheque_dialog.numero_placeholder")} /></div>
              <div>
                <Label>{t("utilisations:cheque_dialog.montant_label")} *</Label>
                <Input type="number" min="0" step="0.01" value={chequeForm.montantCheque} onChange={e => setChequeForm(p => ({ ...p, montantCheque: e.target.value }))} />
                {u.totalAPayer != null && <p className="text-xs text-muted-foreground mt-1">{t("utilisations:cheque_dialog.a_payer", { montant: fmtAmt(u.totalAPayer) })}</p>}
                {chequeInferieurAPayer(chequeForm.montantCheque, u.totalAPayer) && <p role="alert" className="text-xs text-destructive mt-1">{t("utilisations:cheque_dialog.inferieur", { montant: fmtAmt(u.totalAPayer) })}</p>}
              </div>
              <div className="col-span-2"><Label>{t("utilisations:cheque_dialog.date_label")}</Label><Input type="date" value={chequeForm.dateCheque} onChange={e => setChequeForm(p => ({ ...p, dateCheque: e.target.value }))} /></div>
              <div className="col-span-2">
                <Label>{t("utilisations:cheque_dialog.upload.label")} * <span className="text-xs text-muted-foreground">{t("utilisations:cheque_dialog.upload.hint")}</span></Label>
                <Input type="file" accept="application/pdf,image/*" onChange={e => setChequeFile(e.target.files?.[0] || null)} />
                {chequeFile && <p className="text-xs text-muted-foreground mt-1">{t("utilisations:cheque_dialog.upload.size", { name: chequeFile.name, size: (chequeFile.size / 1024).toFixed(1) })}</p>}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowCheque(false); setChequeFile(null); }}>{t("utilisations:cheque_dialog.cancel")}</Button>
            <Button className="bg-indigo-600 hover:bg-indigo-700" disabled={chequeLoading || !chequeForm.banqueNom.trim() || !chequeForm.numeroCheque.trim() || !chequeForm.montantCheque || !chequeFile || chequeInferieurAPayer(chequeForm.montantCheque, u.totalAPayer)} onClick={handleSaisirCheque}>
              {chequeLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:cheque_dialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmations avec montant — validation TVA et liquidation douane (DGTCP) */}
      <ConfirmAmountDialog
        open={confirmGeste === "VALIDER_LIQUIDATION_TRESOR"}
        onOpenChange={(o) => { if (!o) setConfirmGeste(null); }}
        title={t("utilisations:circuit_tresor.confirm_validation_titre", { ref: displayRef(u) })}
        description={t("utilisations:circuit_tresor.confirm_validation_texte")}
        amountLabel={t("utilisations:circuit_tresor.confirm_validation_montant")}
        amount={fmtAmt((u.lignes || []).filter(l => (l.affectation ?? l.affectationEntreprise) === "AU_CI").reduce((s, l) => s + (Number(l.valeur) || 0), 0))}
        cancelLabel={t("utilisations:cloture_dialog.cancel")}
        confirmLabel={t("utilisations:circuit_tresor.valider_liquidation")}
        loading={actionLoading}
        onConfirm={handleValiderLiquidationTresor}
      />
      <Dialog open={showDemandeCorrection} onOpenChange={(o) => { if (!correctionLoading) setShowDemandeCorrection(o); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("utilisations:circuit_tresor.demander_correction")}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{t("utilisations:circuit_tresor.demande_correction_aide")}</p>
          <div className="space-y-1">
            <Label>{t("utilisations:circuit_tresor.motif")} *</Label>
            <Textarea value={motifCorrection} onChange={(e) => setMotifCorrection(e.target.value)} rows={4} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDemandeCorrection(false)} disabled={correctionLoading}>{t("common:actions.cancel")}</Button>
            <Button onClick={handleDemanderCorrection} disabled={!motifCorrection.trim() || correctionLoading}>
              {correctionLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />}
              {t("utilisations:circuit_tresor.envoyer_demande")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmAmountDialog
        open={confirmGeste === "VALIDER_TVA" || confirmGeste === "LIQUIDER_DOUANE"}
        onOpenChange={(o) => { if (!o) setConfirmGeste(null); }}
        title={confirmGeste === "LIQUIDER_DOUANE"
          ? t("utilisations:confirm_geste.liquider_title", { ref: displayRef(u) })
          : t("utilisations:confirm_geste.valider_title", { ref: displayRef(u) })}
        description={confirmGeste === "LIQUIDER_DOUANE"
          ? t("utilisations:confirm_geste.liquider_text")
          : t("utilisations:confirm_geste.valider_text")}
        amountLabel={confirmGeste === "LIQUIDER_DOUANE"
          ? t("utilisations:confirm_geste.liquider_amount")
          : t("utilisations:confirm_geste.valider_amount")}
        amount={fmtAmt(confirmGeste === "LIQUIDER_DOUANE" ? (u.totalPrisEnCharge ?? u.montant) : u.montant)}
        cancelLabel={t("utilisations:cloture_dialog.cancel")}
        confirmLabel={confirmGeste === "LIQUIDER_DOUANE" ? t("utilisations:actions.liquider_certificat") : t("utilisations:actions.valider")}
        loading={confirmGeste === "LIQUIDER_DOUANE" ? liqLoading : actionLoading}
        onConfirm={() => { if (confirmGeste === "LIQUIDER_DOUANE") handleLiquidationDgtcp(); else handleStatut("VALIDEE"); }}
      />

      {/* Clôture de l'utilisation — DGTCP (confirmation) ou ADMIN_SI (motif obligatoire) */}
      <Dialog open={showCloture} onOpenChange={o => { if (!clotureLoading) setShowCloture(o); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("utilisations:cloture_dialog.title", { ref: displayRef(u) })}</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">{t("utilisations:cloture_dialog.confirm_text")}</p>
            {clotureMode === "ADMIN" && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">{t("utilisations:cloture_dialog.admin_desc")}</p>
                <Label>{t("utilisations:cloture_dialog.motif_label")} *</Label>
                <Textarea value={clotureMotif} onChange={e => setClotureMotif(e.target.value)} className="min-h-[80px]" />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCloture(false)} disabled={clotureLoading}>{t("utilisations:cloture_dialog.cancel")}</Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700"
              disabled={clotureLoading || (clotureMode === "ADMIN" && !clotureMotif.trim())}
              onClick={() => handleCloturer(clotureMode === "ADMIN")}
            >
              {clotureLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:cloture_dialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quittances Dialog */}
      <Dialog open={showQuittances} onOpenChange={setShowQuittances}>
        <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><FileText className="h-5 w-5 text-teal-500" /> {t("utilisations:quittances_dialog.title", { ref: displayRef(u) })}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("utilisations:quittances_dialog.intro")}
              {u.totalPrisEnCharge != null && <> {t("utilisations:quittances_dialog.intro_expected", { montant: fmtAmt(u.totalPrisEnCharge) })}</>}
            </p>
            {quittancesForm.map((q, idx) => (
              <div key={idx} className="space-y-2 p-2 rounded border">
                <div className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-3"><Label className="text-xs">{t("utilisations:quittances_dialog.col_numero")} *</Label><Input value={q.numeroQuittance} onChange={e => setQuittancesForm(arr => arr.map((x, i) => i === idx ? { ...x, numeroQuittance: e.target.value } : x))} /></div>
                  <div className="col-span-3"><Label className="text-xs">{t("utilisations:quittances_dialog.col_date")} *</Label><Input type="date" value={q.dateQuittance} onChange={e => setQuittancesForm(arr => arr.map((x, i) => i === idx ? { ...x, dateQuittance: e.target.value } : x))} /></div>
                  <div className="col-span-2"><Label className="text-xs">{t("utilisations:quittances_dialog.col_montant")} *</Label><DecimalInput value={q.montant} onValueChange={n => setQuittancesForm(arr => arr.map((x, i) => i === idx ? { ...x, montant: n ?? 0 } : x))} /></div>
                  <div className="col-span-3"><Label className="text-xs">{t("utilisations:quittances_dialog.col_reference")}</Label><Input value={q.referencePaiement || ""} onChange={e => setQuittancesForm(arr => arr.map((x, i) => i === idx ? { ...x, referencePaiement: e.target.value } : x))} /></div>
                  <div className="col-span-1">
                    <Button variant="ghost" size="sm" onClick={() => {
                      setQuittancesForm(arr => arr.filter((_, i) => i !== idx));
                      setQuittancesFiles(prev => {
                        const next: Record<number, File | null> = {};
                        Object.entries(prev).forEach(([k, v]) => {
                          const ki = Number(k);
                          if (ki < idx) next[ki] = v;
                          else if (ki > idx) next[ki - 1] = v;
                        });
                        return next;
                      });
                    }} disabled={quittancesForm.length <= 1}>
                      <XCircle className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-12">
                    <Label className="text-xs">{t("utilisations:quittances_dialog.upload.label")}</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        type="file"
                        accept=".pdf,image/*"
                        onChange={e => setQuittancesFiles(prev => ({ ...prev, [idx]: e.target.files?.[0] || null }))}
                        className="text-xs"
                      />
                      {quittancesFiles[idx] && (
                        <span className="text-xs text-muted-foreground truncate max-w-[200px]">{quittancesFiles[idx]!.name}</span>
                      )}
                      {!quittancesFiles[idx] && q.documentNomFichier && (
                        <span className="text-xs text-muted-foreground truncate max-w-[200px]">{t("utilisations:quittances_dialog.upload.current", { name: q.documentNomFichier })}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between pt-1">
              <Button size="sm" variant="outline" onClick={() => setQuittancesForm(arr => [...arr, { numeroQuittance: "", dateQuittance: "", montant: 0, referencePaiement: "" }])}>
                {t("utilisations:quittances_dialog.add")}
              </Button>
              <p className="text-sm">{t("utilisations:quittances_dialog.total")} <span className="font-bold">{fmtAmt(quittancesForm.reduce((s, q) => s + Number(q.montant || 0), 0))}</span></p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowQuittances(false)}>{t("utilisations:quittances_dialog.cancel")}</Button>
            <Button className="bg-teal-600 hover:bg-teal-700" disabled={quittancesLoading || quittancesForm.every(q => !q.numeroQuittance.trim() || !q.dateQuittance || !(Number(q.montant) > 0))} onClick={handleSaisirQuittances}>
              {quittancesLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:quittances_dialog.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Apurement Dialog */}
      <Dialog open={showQDgi} onOpenChange={setShowQDgi}>
        <DialogContent>
          <DialogHeader><DialogTitle className="flex items-center gap-2"><FileText className="h-5 w-5 text-teal-500" /> {t("utilisations:quittance_dgi.dialog_title", { ref: displayRef(u) })}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t("utilisations:quittance_dgi.intro")}</p>
            <div><Label>{t("utilisations:quittance_dgi.numero")} *</Label><Input value={qDgiForm.numeroQuittance} onChange={e => setQDgiForm(f => ({ ...f, numeroQuittance: e.target.value }))} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>{t("utilisations:quittance_dgi.date")} *</Label><Input type="date" max={new Date().toISOString().slice(0, 10)} value={qDgiForm.dateQuittance} onChange={e => setQDgiForm(f => ({ ...f, dateQuittance: e.target.value }))} /></div>
              <div><Label>{t("utilisations:quittance_dgi.montant")} *</Label><Input type="number" min="0" step="0.01" value={qDgiForm.montant} onChange={e => setQDgiForm(f => ({ ...f, montant: e.target.value }))} /></div>
            </div>
            <div>
              <Label>{t("utilisations:quittance_dgi.fichier")} {!u.quittanceDgi && "*"}</Label>
              <Input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={e => setQDgiFile(e.target.files?.[0] || null)} />
              {!qDgiFile && u.quittanceDgi?.documentNomFichier && (
                <p className="text-xs text-muted-foreground mt-1">{t("utilisations:quittance_dgi.fichier_actuel", { name: u.quittanceDgi.documentNomFichier })}</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowQDgi(false)}>{t("utilisations:quittances_dialog.cancel")}</Button>
            <Button className="bg-teal-600 hover:bg-teal-700" onClick={handleSaisirQuittanceDgi}
              disabled={qDgiLoading || !qDgiForm.numeroQuittance.trim() || !qDgiForm.dateQuittance || !(Number(qDgiForm.montant) > 0) || (!qDgiFile && !u.quittanceDgi)}>
              {qDgiLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:quittances_dialog.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showApur} onOpenChange={setShowApur}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{t("utilisations:apurement_dialog.title", { ref: displayRef(u) })}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">{t("utilisations:apurement_dialog.intro")}</p>
            {(() => {
              // Aperçu indicatif : la TVA est retirée telle quelle du crédit intérieur ; le serveur recalcule.
              const a = apercuApurementTva(u.montantTVAInterieure, cert?.soldeTVA);
              return (
                <div className="p-3 rounded-lg border space-y-1 text-sm">
                  <div className="flex justify-between"><span>{t("utilisations:apurement_dialog.tva")}</span><span className="font-semibold">{fmtAmt(a.tva)}</span></div>
                  <div className="flex justify-between"><span>{t("utilisations:apurement_dialog.solde_avant")}</span><span>{cert ? fmtAmt(cert.soldeTVA) : "—"}</span></div>
                  <div className="flex justify-between"><span>{t("utilisations:apurement_dialog.credit_utilise")}</span><span>− {fmtAmt(a.creditUtilise)}</span></div>
                  <div className="flex justify-between"><span>{t("utilisations:apurement_dialog.paiement_entreprise")}</span><span className={a.paiementEntreprise > 0 ? "text-amber-600 font-semibold" : ""}>{fmtAmt(a.paiementEntreprise)}</span></div>
                  <div className="border-t pt-1 flex justify-between font-bold"><span>{t("utilisations:apurement_dialog.solde_apres")}</span><span>{cert ? fmtAmt(a.soldeApres) : "—"}</span></div>
                  {a.paiementEntreprise > 0 && <p className="text-xs text-amber-600 mt-1">{t("utilisations:apurement_dialog.paiement_requis", { montant: fmtAmt(a.paiementEntreprise) })}</p>}
                </div>
              );
            })()}
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowApur(false)}>{t("utilisations:apurement_dialog.cancel")}</Button>
              <Button disabled={apurLoading} onClick={handleApurement}>
                {apurLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:apurement_dialog.confirm")}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Rejet Temp Dialog */}
      <Dialog open={showRejet} onOpenChange={setShowRejet}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-amber-500" /> {t("utilisations:rejet_temp_dialog.title")}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>{t("utilisations:rejet_temp_dialog.motif_label")} *</Label>
              <Textarea placeholder={t("utilisations:rejet_temp_dialog.motif_placeholder")} value={rejetMotif} onChange={e => setRejetMotif(e.target.value)} className="min-h-[80px]" />
            </div>
            <div>
              <Label>{t("utilisations:rejet_temp_dialog.docs_label")} *</Label>
              <GedPiecesChecklist className="mt-2" processus={isDouane ? "UTILISATION_CI_EXTERIEUR" : isTVA ? "UTILISATION_CI_INTERIEUR" : null} value={rejetDocs} onChange={setRejetDocs} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRejet(false)}>{t("utilisations:rejet_temp_dialog.cancel")}</Button>
            <Button className="bg-amber-600 hover:bg-amber-700" disabled={rejetLoading || !rejetMotif.trim() || rejetDocs.length === 0} onClick={handleRejetTemp}>
              {rejetLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:rejet_temp_dialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Upload Dialog */}
      <Dialog open={showUpload} onOpenChange={setShowUpload}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("utilisations:upload_dialog.title")}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <Select value={docType} onValueChange={v => setDocType(v as TypeDocumentUtilisation)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(isDouane ? UTILISATION_DOC_TYPES_DOUANE : tvaDocTypes).map(tp => (
                  <SelectItem key={tp} value={tp}>{tTypeDocument(tp)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input type="file" onChange={e => setDocFile(e.target.files?.[0] || null)} />
            <Button onClick={handleUpload} disabled={uploading || !docFile} className="w-full">
              {uploading && <Loader2 className="h-4 w-4 animate-spin me-2" />} {t("utilisations:upload_dialog.submit")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Respond to rejet */}
      <Dialog open={respondDecision !== null} onOpenChange={() => { setRespondDecision(null); setRespondWithUpload(false); setResponseFile(null); setResponseFiles({}); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{respondWithUpload ? t("utilisations:respond_dialog.title_upload") : t("utilisations:respond_dialog.title_message")}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <Textarea placeholder={t("utilisations:respond_dialog.message_placeholder")} value={responseMsg} onChange={e => setResponseMsg(e.target.value)} />
            {respondWithUpload && respondDecision?.documentsDemandes && respondDecision.documentsDemandes.length > 0 && (
              <div className="space-y-3">
                <Label className="text-sm font-medium">{t("utilisations:respond_dialog.documents_demandes", { count: respondDecision.documentsDemandes.length })}</Label>
                {respondDecision.documentsDemandes.map(dt => {
                  const docLabel = tTypeDocument(dt) || dt.replace(/_/g, " ");
                  const file = responseFiles[dt];
                  return (
                    <div key={dt} className="p-3 rounded-lg border space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">{docLabel}</span>
                        {file && <Badge variant="outline" className="text-[10px] text-emerald-600 border-emerald-300">{t("utilisations:respond_dialog.selected")}</Badge>}
                      </div>
                      <Input
                        type="file"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                        onChange={e => {
                          const f = e.target.files?.[0];
                          setResponseFiles(prev => {
                            const next = { ...prev };
                            if (f) next[dt] = f; else delete next[dt];
                            return next;
                          });
                        }}
                      />
                      {file && <p className="text-xs text-muted-foreground flex items-center gap-1"><FileText className="h-3 w-3" /> {file.name}</p>}
                    </div>
                  );
                })}
              </div>
            )}
            {!respondWithUpload && (
              <div>
                <Label className="text-sm">{t("utilisations:respond_dialog.joindre_optional")}</Label>
                <Input type="file" className="mt-1" onChange={e => { setResponseFile(e.target.files?.[0] || null); setResponseFileType(""); }} accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png" />
                {responseFile && (respondDecision?.documentsDemandes?.length ?? 0) > 1 && (
                  <div className="mt-2 space-y-1">
                    <Label className="text-sm">{t("utilisations:respond_dialog.type_piece")} *</Label>
                    <Select value={responseFileType} onValueChange={setResponseFileType}>
                      <SelectTrigger><SelectValue placeholder={t("utilisations:respond_dialog.type_piece_placeholder")} /></SelectTrigger>
                      <SelectContent>
                        {(respondDecision?.documentsDemandes || []).map((dt) => (
                          <SelectItem key={dt} value={dt}>{tTypeDocument(dt) || dt.replace(/_/g, " ")}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {responseFile && (
                  <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                    <FileText className="h-3 w-3" /> {responseFile.name}
                  </p>
                )}
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => { setRespondDecision(null); setRespondWithUpload(false); setResponseFile(null); setResponseFiles({}); }}>{t("utilisations:respond_dialog.cancel")}</Button>
              <Button
                disabled={(!respondWithUpload && !!responseFile && (respondDecision?.documentsDemandes?.length ?? 0) > 1 && !responseFileType) || responding || (!responseMsg.trim() && !responseFile && Object.keys(responseFiles).length === 0) || (respondWithUpload && respondDecision?.documentsDemandes?.length ? Object.keys(responseFiles).length === 0 : false)}
                onClick={handleRespondRejet}
              >
                {responding && <Loader2 className="h-4 w-4 animate-spin me-2" />}
                {respondWithUpload && Object.keys(responseFiles).length > 1 ? t("utilisations:respond_dialog.send_n", { count: Object.keys(responseFiles).length }) : t("utilisations:respond_dialog.send")}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
      <PresidentSignDialog<UtilisationCreditDto>
        open={cuSignOpen}
        onOpenChange={setCuSignOpen}
        title={t("utilisations:certificat_utilisation.emettre")}
        filename={`certificat-utilisation-${u.id}.pdf`}
        prepare={async () => {
          // Réserver le numéro (statut inchangé) pour l'imprimer sur le modèle ; le certificat
          // est émis par le serveur au dépôt du document signé. Serveur non redéployé (404/405) :
          // repli sur l'ancienne émission directe.
          const u2 = await utilisationCreditApi.reserverNumeroCertificatUtilisation(utilId).catch((e) => {
            if (isRouteUnavailable(e)) return utilisationCreditApi.emettreCertificatUtilisation(utilId);
            throw e;
          });
          const fresh = await utilisationCreditApi.getById(utilId).catch(() => u2);
          return {
            ...u, ...fresh,
            numeroCertificatUtilisation: fresh?.numeroCertificatUtilisation || u2?.numeroCertificatUtilisation,
            lignes: fresh?.lignes?.length ? fresh.lignes : u.lignes,
          } as UtilisationCreditDto;
        }}
        generate={(apposition, prepared) => generateCuPdf(prepared || u, { apposition, save: false })}
        upload={async (file, mode) => { await utilisationCreditApi.uploadDocument(utilId, "CERTIFICAT_UTILISATION", file, mode); }}
        onDone={fetchAll}
      />
      <Dialog open={cuAdminOpen} onOpenChange={(o) => { if (!cuAdminLoading) setCuAdminOpen(o); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("utilisations:certificat_utilisation.admin_title")}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{t("utilisations:certificat_utilisation.admin_desc")}</p>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("utilisations:certificat_utilisation.admin_motif")} *</Label>
              <Textarea value={cuAdminMotif} onChange={(e) => setCuAdminMotif(e.target.value)} rows={3} />
            </div>
            <div className="space-y-1">
              <Label>{t("utilisations:certificat_utilisation.admin_file")}</Label>
              <Input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => setCuAdminFile(e.target.files?.[0] || null)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCuAdminOpen(false)} disabled={cuAdminLoading}>{t("common:actions.cancel")}</Button>
            <Button onClick={handleCuAdmin} disabled={!cuAdminMotif.trim() || cuAdminLoading}>
              {cuAdminLoading && <Loader2 className="h-4 w-4 animate-spin me-2" />}
              {t("utilisations:certificat_utilisation.admin_submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
};

export default UtilisationDetail;
