import { useEffect, useState } from "react";
import { RowNumberHead, RowNumberCell } from "@/components/ui/row-number";
import { useTranslation } from "react-i18next";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import { auditLogApi, AuditLogDto, PageAuditLogDto } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePageTitle } from "@/hooks/usePageTitle";
import { formatDateTime } from "@/i18n/format";
import { summarizeAuditSnapshot } from "@/lib/auditSnapshot";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarChart3, Search, RefreshCw, Loader2, ChevronLeft, ChevronRight, ShieldAlert } from "lucide-react";

const ACTION_COLORS: Record<string, string> = {
  CREATE: "bg-green-100 text-green-800",
  UPDATE: "bg-blue-100 text-blue-800",
  DELETE: "bg-red-100 text-red-800",
  ADMIN_CORRECTION: "bg-amber-100 text-amber-900 border border-amber-300",
  LOGIN: "bg-green-100 text-green-800",
  LOGIN_ECHEC: "bg-red-100 text-red-800",
  LOGOUT: "bg-slate-100 text-slate-800",
};

const ACTIONS_ACTIVITE = ["CREATE", "UPDATE", "DELETE", "ADMIN_CORRECTION"] as const;
const ACTIONS_CONNEXION = ["LOGIN", "LOGIN_ECHEC", "LOGOUT"] as const;
type Vue = "activite" | "connexions";

/** Adresse de l'appelant, rangée dans l'instantané d'une ligne de connexion. */
const adresseDe = (snapshot: unknown): string | null => {
  if (!snapshot) return null;
  try {
    const d = (typeof snapshot === "string" ? JSON.parse(snapshot) : snapshot) as { adresse?: unknown };
    return typeof d?.adresse === "string" ? d.adresse : null;
  } catch {
    return null;
  }
};

const AuditLogs = () => {
  const { t } = useTranslation();
  usePageTitle("audit:page.title");
  const { toast } = useToast();
  const [data, setData] = useState<PageAuditLogDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [searchUser, setSearchUser] = useState("");
  const [filterAction, setFilterAction] = useState("ALL");
  const { hasPermission } = useAuth();
  const voitActivite = hasPermission("security.audit.view");
  const voitConnexions = hasPermission("security.logins.view");
  const [vue, setVue] = useState<Vue>(voitActivite || !voitConnexions ? "activite" : "connexions");
  const actionsDeLaVue: readonly string[] = vue === "connexions" ? ACTIONS_CONNEXION : ACTIONS_ACTIVITE;

  // Libellés affichés pour les actions d'audit ; les codes restent inchangés côté API.
  const tAuditAction = (action: string): string =>
    [...ACTIONS_ACTIVITE, ...ACTIONS_CONNEXION].includes(action as never) ? t(`audit:actions.${action}`) : action;

  const fetchLogs = async (p = page) => {
    setLoading(true);
    try {
      const filtres = {
        page: p,
        size: 20,
        username: searchUser || undefined,
        action: filterAction !== "ALL" ? filterAction : undefined,
      };
      const result = vue === "connexions" ? await auditLogApi.getConnexions(filtres) : await auditLogApi.getAll(filtres);
      setData(result);
    } catch {
      toast({
        title: t("audit:toast.load_error_title"),
        description: t("audit:toast.load_error_description"),
        variant: "destructive",
      });
    } finally { setLoading(false); }
  };

  useEffect(() => { fetchLogs(); }, [page, filterAction, vue]);

  const changerDeVue = (v: string) => {
    setVue(v as Vue);
    setFilterAction("ALL");
    setPage(0);
  };

  const handleSearch = () => { setPage(0); fetchLogs(0); };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <BarChart3 className="h-6 w-6 text-primary" />
              {t("audit:page.title")}
            </h1>
            <p className="text-muted-foreground text-sm mt-1">{t("audit:page.subtitle")}</p>
          </div>
          <Button variant="outline" onClick={() => fetchLogs()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 me-2 ${loading ? "animate-spin" : ""}`} />
            {t("audit:actions.refresh")}
          </Button>
        </div>

        {voitActivite && voitConnexions && (
          <Tabs value={vue} onValueChange={changerDeVue}>
            <TabsList>
              <TabsTrigger value="activite">{t("audit:vues.activite")}</TabsTrigger>
              <TabsTrigger value="connexions">{t("audit:vues.connexions")}</TabsTrigger>
            </TabsList>
          </Tabs>
        )}

        <div className="flex flex-wrap gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={t("audit:list.search_placeholder")}
              aria-label={t("audit:list.search_placeholder")}
              value={searchUser}
              onChange={(e) => setSearchUser(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              className="ps-9"
            />
          </div>
          <Select value={filterAction} onValueChange={(v) => { setFilterAction(v); setPage(0); }}>
            <SelectTrigger className="w-40" aria-label={t("audit:table.action")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">{t("audit:actions.all")}</SelectItem>
              {actionsDeLaVue.map((a) => (
                <SelectItem key={a} value={a}>{tAuditAction(a)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Card>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow><RowNumberHead />
                      <TableHead>{t("audit:table.date")}</TableHead>
                      <TableHead>{t("audit:table.user")}</TableHead>
                      <TableHead>{t("audit:table.action")}</TableHead>
                      <TableHead>{vue === "connexions" ? t("audit:table.adresse") : t("audit:table.entity")}</TableHead>
                      <TableHead>{t("audit:table.motif")}</TableHead>
                      <TableHead>{t("audit:table.details")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(!data || data.content.length === 0) ? (
                      <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">{t("audit:list.empty")}</TableCell></TableRow>
                    ) : data.content.map((log, rowIdx) => (
                      <TableRow
                        key={log.id}
                        className={log.action === "ADMIN_CORRECTION" ? "bg-amber-50/60 dark:bg-amber-950/10" : undefined}
                      >
                        <RowNumberCell n={data.number * data.size + rowIdx + 1} />
                        <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                          {formatDateTime(log.timestamp ?? log.dateAction)}
                        </TableCell>
                        {/* Username brut depuis l'API — non traduisible */}
                        <TableCell className="font-medium">{log.username}</TableCell>
                        <TableCell>
                          <Badge className={`text-xs gap-1 ${ACTION_COLORS[log.action] || ""}`}>
                            {log.action === "ADMIN_CORRECTION" && <ShieldAlert className="h-3 w-3" />}
                            {tAuditAction(log.action)}
                          </Badge>
                        </TableCell>
                        {/* Référence lisible du dossier ; à défaut, code JPA brut (non traduit) + identifiant */}
                        <TableCell className="text-muted-foreground">
                          {vue === "connexions" ? (adresseDe(log.objectSnapshot) ?? t("audit:table.empty_cell")) : log.entityReference
                            ? <span className="font-medium text-foreground" title={log.entityType}>{log.entityReference}</span>
                            : <>{log.entityType}{log.entityId ? ` #${log.entityId}` : ""}</>}
                        </TableCell>
                        {/* Motif saisi (corrections et substitutions administrateur notamment) */}
                        <TableCell className="text-sm max-w-xs">
                          {log.motif ? (
                            <span className="block font-medium text-amber-900 dark:text-amber-300 whitespace-pre-wrap break-words" title={log.motif}>
                              {log.motif}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">{t("audit:table.empty_cell")}</span>
                          )}
                        </TableCell>
                        {(() => {
                          const resume = vue === "connexions" ? null : summarizeAuditSnapshot(log.objectSnapshot) || log.details || null;
                          return (
                            <TableCell className="text-sm text-muted-foreground max-w-sm">
                              {resume ? <span className="line-clamp-2 break-words" title={resume}>{resume}</span> : t("audit:table.empty_cell")}
                            </TableCell>
                          );
                        })()}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {data && data.totalPages > 1 && (
                  <div className="flex items-center justify-between p-4 border-t border-border">
                    <span className="text-sm text-muted-foreground">
                      {t("audit:pagination.summary", {
                        current: data.number + 1,
                        total: data.totalPages,
                        count: data.totalElements,
                      })}
                    </span>
                    <div className="flex gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={data.number === 0}
                        onClick={() => setPage(data.number - 1)}
                        aria-label={t("audit:pagination.previous")}
                      >
                        <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={data.number >= data.totalPages - 1}
                        onClick={() => setPage(data.number + 1)}
                        aria-label={t("audit:pagination.next")}
                      >
                        <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
};

export default AuditLogs;
