import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { ChevronsUpDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check, CheckCircle2, Copy, Eye, EyeOff, Loader2, Paperclip, Search, Send } from "lucide-react";
import logo from "@/assets/logo.svg";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  rattachementPublicApi, RATTACHEMENT_ROLES, typeEntiteForRole, formatApiErrorMessage,
  type RattachementRole, type EntitePubliqueDto, type DocumentRequirementDto, type DemandeRattachementDto,
} from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { usePageTitle } from "@/hooks/usePageTitle";
import { controlerJustificatif, erreurMotDePasse, nifManquant } from "@/lib/inscription";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher";

const ACCEPT: Record<string, string> = { PDF: ".pdf", IMAGE: ".png,.jpg,.jpeg,.gif,.bmp,.webp", WORD: ".doc,.docx", EXCEL: ".xls,.xlsx" };

/**
 * Demande de rattachement publique : la personne décrit qui elle est, choisit (ou décrit) l'entité,
 * joint ses justificatifs. Aucune entité ni aucun compte n'est créé ici : c'est l'approbation du Président ou de l'administrateur.
 */
const Register = () => {
  const { t } = useTranslation(["auth", "rattachement", "common"]);
  usePageTitle("auth:register.title");
  const { toast } = useToast();

  const [form, setForm] = useState({ nomComplet: "", email: "", telephone: "", username: "", password: "", confirmPassword: "" });
  const [role, setRole] = useState<RattachementRole | "">("");
  const [showPassword, setShowPassword] = useState(false);

  const [q, setQ] = useState("");
  const [results, setResults] = useState<EntitePubliqueDto[]>([]);
  const [searching, setSearching] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [entite, setEntite] = useState<EntitePubliqueDto | null>(null);
  const [absente, setAbsente] = useState(false);
  const [nouvelle, setNouvelle] = useState({ entiteNom: "", entiteSigle: "", entiteNif: "", entiteAdresse: "", entiteActivite: "", entiteMinistereTutelle: "" });

  const [pieces, setPieces] = useState<DocumentRequirementDto[]>([]);
  const [piecesError, setPiecesError] = useState(false);
  const [files, setFiles] = useState<Record<string, File>>({});
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<DemandeRattachementDto | null>(null);
  const [copied, setCopied] = useState(false);

  const typeEntite = role ? typeEntiteForRole(role) : null;

  useEffect(() => {
    rattachementPublicApi.getPieces()
      .then((p) => setPieces([...p].sort((a, b) => (a.ordreAffichage ?? 0) - (b.ordreAffichage ?? 0))))
      .catch(() => setPiecesError(true));
  }, []);

  // Changer de qualité peut changer le type d'entité : on repart d'une sélection vide
  // et on vide les champs propres à l'autre type (le serveur refuse un mélange).
  useEffect(() => {
    setEntite(null); setResults([]); setQ("");
    setNouvelle((p) => typeEntite === "ENTREPRISE"
      ? { ...p, entiteSigle: "", entiteMinistereTutelle: "" }
      : { ...p, entiteNif: "", entiteActivite: "" });
  }, [typeEntite]);

  useEffect(() => {
    if (!typeEntite || absente || entite) { setResults([]); return; }
    const h = setTimeout(() => {
      setSearching(true);
      rattachementPublicApi.searchEntites(typeEntite, q.trim())
        .then(setResults).catch(() => setResults([])).finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(h);
  }, [q, typeEntite, absente, entite]);

  const update = (k: keyof typeof form, v: string) => setForm((p) => ({ ...p, [k]: v }));
  const err = (description: string) => toast({ title: t("register.errors.title"), description, variant: "destructive" });
  const pieceLabel = (p: DocumentRequirementDto) => p.libelle || p.codeDocument || p.typeDocument || "";
  const pieceCode = (p: DocumentRequirementDto) => p.codeDocument || p.typeDocument || "";
  const formatsPiece = (p: DocumentRequirementDto) => (p.typesAutorises?.length ? p.typesAutorises : ["PDF", "IMAGE"]).join(", ");

  /** Message clair si le justificatif sera refusé (format, 10 Mo, contenu renommé) ; null s'il convient. */
  const verifierFichier = async (p: DocumentRequirementDto, file: File): Promise<string | null> => {
    const erreur = await controlerJustificatif(file, p.typesAutorises);
    return erreur ? t(`register.errors.fichier_${erreur}`, { nom: file.name, formats: formatsPiece(p) }) : null;
  };

  const choisirFichier = async (p: DocumentRequirementDto, file: File | undefined) => {
    const code = pieceCode(p);
    setFiles((prev) => { const n = { ...prev }; if (file) n[code] = file; else delete n[code]; return n; });
    const message = file ? await verifierFichier(p, file) : null;
    setFileErrors((prev) => { const n = { ...prev }; if (message) n[code] = message; else delete n[code]; return n; });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const mdp = erreurMotDePasse(form.password);
    if (mdp) return err(t(mdp === "trop_court" ? "register.errors.password_too_short" : "register.errors.password_too_long"));
    if (form.password !== form.confirmPassword) return err(t("register.errors.passwords_dont_match"));
    if (!role || !typeEntite) return err(t("register.errors.qualite_required"));
    if (absente ? !nouvelle.entiteNom.trim() : !entite) return err(absente ? t("register.errors.entite_nom_required") : t("register.errors.entite_required"));
    if (nifManquant(typeEntite, absente, nouvelle.entiteNif)) return err(t("register.errors.nif_required"));
    const missing = pieces.find((p) => p.obligatoire && !files[pieceCode(p)]);
    if (missing) return err(t("register.errors.piece_required", { label: pieceLabel(missing) }));
    for (const p of pieces) {
      const file = files[pieceCode(p)];
      const message = file ? await verifierFichier(p, file) : null;
      if (message) return err(message);
    }

    setLoading(true);
    try {
      const fields: Record<string, string | undefined> = {
        username: form.username.trim(), password: form.password, nomComplet: form.nomComplet.trim(),
        email: form.email.trim(), telephone: form.telephone.trim(), roleDemande: role, typeEntite,
        ...(absente
          ? Object.fromEntries(
              (typeEntite === "ENTREPRISE"
                ? (["entiteNom", "entiteNif", "entiteAdresse", "entiteActivite"] as const)
                : (["entiteNom", "entiteSigle", "entiteAdresse", "entiteMinistereTutelle"] as const)
              ).map((k) => [k, nouvelle[k].trim()]))
          : { entiteId: String(entite!.id) }),
      };
      const res = await rattachementPublicApi.submit(fields, files);
      setDone(res);
      window.scrollTo({ top: 0 });
    } catch (e2) {
      err(formatApiErrorMessage(e2, t("register.errors.submit_failed")));
    } finally {
      setLoading(false);
    }
  };

  const copyRef = async () => {
    if (!done?.reference) return;
    try { await navigator.clipboard.writeText(done.reference); setCopied(true); toast({ title: t("register.done.copied") }); setTimeout(() => setCopied(false), 2000); } catch { /* noop */ }
  };

  const header = useMemo(() => (
    <>
      <div className="flex items-center justify-between">
        <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
          {t("back_home")}
        </Link>
        <LanguageSwitcher variant="compact" />
      </div>
      <div className="text-center">
        <Link to="/" className="inline-flex items-center gap-2">
          <img src={logo} alt={t("brand.name")} className="h-12 w-12" />
          <div className="text-start leading-tight">
            <span className="block text-xl font-bold text-foreground">{t("common:app.ministry")}</span>
            <span className="block text-base font-semibold text-foreground/80">{t("brand.name")}</span>
            <span className="block text-xs font-medium text-accent tracking-wider uppercase">{t("brand.country")}</span>
          </div>
        </Link>
      </div>
    </>
  ), [t]);

  if (done) {
    return (
      <div className="relative min-h-screen flex items-center justify-center bg-background px-4 py-12 overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -top-24 -start-24 h-80 w-80 rounded-full bg-primary/10 blur-3xl" />
          <div className="absolute -bottom-24 -end-24 h-80 w-80 rounded-full bg-accent/10 blur-3xl" />
        </div>
        <div className="relative w-full max-w-lg space-y-8">
          {header}
          <div className="rounded-xl border border-border bg-card p-8 shadow-lg space-y-6 text-center">
            <CheckCircle2 className="h-12 w-12 text-primary mx-auto" />
            <h1 className="text-2xl font-bold text-foreground">{t("register.done.title")}</h1>
            <div className="rounded-lg border-2 border-accent bg-accent/10 p-5 space-y-3">
              <p className="text-sm text-muted-foreground">{t("register.done.reference_label")}</p>
              <p className="text-3xl font-bold tracking-wider text-foreground font-mono break-all" dir="ltr">{done.reference || "—"}</p>
              <Button type="button" variant="outline" size="sm" onClick={copyRef}>
                {copied ? <Check className="h-4 w-4 me-1" /> : <Copy className="h-4 w-4 me-1" />}{t("register.done.copy")}
              </Button>
              <p className="text-xs text-muted-foreground">{t("register.done.keep")}</p>
            </div>
            <div className="text-start space-y-2">
              <p className="font-semibold text-foreground">{t("register.done.next_title")}</p>
              <ol className="list-decimal ps-5 space-y-1 text-sm text-muted-foreground">
                <li>{t("register.done.next_1")}</li>
                <li>{t("register.done.next_2", { email: done.email || form.email })}</li>
                <li>{t("register.done.next_3")}</li>
              </ol>
            </div>
            <Button asChild className="w-full"><Link to="/">{t("register.done.back_home")}</Link></Button>
            <Button asChild variant="outline" className="w-full">
              <Link to={`/suivi?${new URLSearchParams({ ...(done.reference ? { ref: done.reference } : {}), ...((done.email || form.email) ? { email: done.email || form.email } : {}) }).toString()}`}>{t("register.done.track")}</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen flex items-center justify-center bg-background px-4 py-12 overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-24 -start-24 h-80 w-80 rounded-full bg-primary/10 blur-3xl" />
        <div className="absolute -bottom-24 -end-24 h-80 w-80 rounded-full bg-accent/10 blur-3xl" />
      </div>
      <div className="relative w-full max-w-xl space-y-8">
        {header}
        <form onSubmit={handleSubmit} className="rounded-xl border border-border bg-card p-8 shadow-lg space-y-8">
          <div className="text-center">
            <h1 className="text-2xl font-bold text-foreground mb-2">{t("register.title")}</h1>
            <p className="text-sm text-muted-foreground">{t("register.subtitle")}</p>
          </div>

          {/* 1. Entité */}
          <section className="space-y-4">
            <h2 className="flex items-center gap-2 font-semibold text-foreground border-b border-border pb-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">1</span>
              {t("register.section_entite")}
            </h2>
            <div className="space-y-2">
              <Label>{t("register.qualite")} *</Label>
              <Select value={role} onValueChange={(v) => setRole(v as RattachementRole)}>
                <SelectTrigger><SelectValue placeholder={t("register.qualite_placeholder")} /></SelectTrigger>
                <SelectContent>
                  {RATTACHEMENT_ROLES.map((r) => <SelectItem key={r} value={r}>{t(`rattachement:roles.${r}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {typeEntite && (
              <>
                {!absente && (
                  entite ? (
                    <div className="flex items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/5 p-3">
                      <div>
                        <p className="text-xs text-muted-foreground">{t("register.entite_selected")} — {t(`rattachement:type_entite.${typeEntite}`)}</p>
                        <p className="font-medium text-foreground">{entite.nom}</p>
                      </div>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setEntite(null)}>{t("register.entite_change")}</Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label>{t("register.entite_search")} *</Label>
                      <Popover open={listOpen} onOpenChange={setListOpen}>
                        <PopoverTrigger asChild>
                          <Button type="button" variant="outline" role="combobox" aria-expanded={listOpen} className="w-full justify-between font-normal text-muted-foreground">
                            {t("register.entite_search_placeholder")}
                            <ChevronsUpDown className="h-4 w-4 opacity-50" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                          <Command shouldFilter={false}>
                            <CommandInput value={q} onValueChange={setQ} placeholder={t("register.entite_search_placeholder")} />
                            <CommandList>
                              {searching ? (
                                <div className="flex justify-center p-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
                              ) : (
                                <>
                                  <CommandEmpty>{t("register.entite_none")}</CommandEmpty>
                                  <CommandGroup>
                                    {results.map((r) => (
                                      <CommandItem key={r.id} value={String(r.id)} onSelect={() => { setEntite(r); setListOpen(false); }}>
                                        {r.nom}
                                      </CommandItem>
                                    ))}
                                  </CommandGroup>
                                </>
                              )}
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                    </div>
                  )
                )}

                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox checked={absente} onCheckedChange={(c) => { setAbsente(!!c); setEntite(null); }} />
                  {t("register.entite_absente")}
                </label>

                {absente && (
                  <div className="space-y-3 rounded-md border border-border bg-muted/30 p-4">
                    <p className="text-xs text-muted-foreground">{t("register.entite_absente_hint")}</p>
                    <div className="space-y-1"><Label>{t("register.e_nom")} *</Label><Input value={nouvelle.entiteNom} onChange={(e) => setNouvelle((p) => ({ ...p, entiteNom: e.target.value }))} required /></div>
                    {typeEntite === "ENTREPRISE" ? (
                      <div className="space-y-1">
                        <Label htmlFor="entiteNif">{t("register.e_nif")} *</Label>
                        <Input id="entiteNif" value={nouvelle.entiteNif} onChange={(e) => setNouvelle((p) => ({ ...p, entiteNif: e.target.value }))} required />
                        <p className="text-xs text-muted-foreground">{t("register.e_nif_hint")}</p>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <Label>{t("register.e_sigle")}</Label>
                        <Input value={nouvelle.entiteSigle} onChange={(e) => setNouvelle((p) => ({ ...p, entiteSigle: e.target.value }))} />
                        <p className="text-xs text-muted-foreground">{t("register.e_sigle_hint")}</p>
                      </div>
                    )}
                    <div className="space-y-1"><Label>{t("register.e_adresse")}</Label><Input value={nouvelle.entiteAdresse} onChange={(e) => setNouvelle((p) => ({ ...p, entiteAdresse: e.target.value }))} /></div>
                    {typeEntite === "ENTREPRISE"
                      ? <div className="space-y-1"><Label>{t("register.e_activite")}</Label><Input value={nouvelle.entiteActivite} onChange={(e) => setNouvelle((p) => ({ ...p, entiteActivite: e.target.value }))} /></div>
                      : <div className="space-y-1"><Label>{t("register.e_ministere")}</Label><Input value={nouvelle.entiteMinistereTutelle} onChange={(e) => setNouvelle((p) => ({ ...p, entiteMinistereTutelle: e.target.value }))} /></div>}
                  </div>
                )}
              </>
            )}
          </section>

          {/* 2. Personne */}
          <section className="space-y-4">
            <h2 className="flex items-center gap-2 font-semibold text-foreground border-b border-border pb-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">2</span>
              {t("register.section_compte")}
            </h2>
            <div className="space-y-1"><Label htmlFor="nomComplet">{t("register.nom_complet")} *</Label><Input id="nomComplet" value={form.nomComplet} onChange={(e) => update("nomComplet", e.target.value)} autoComplete="name" required /></div>
            <div className="space-y-1">
              <Label htmlFor="email">{t("register.email")} *</Label>
              <Input id="email" type="email" value={form.email} onChange={(e) => update("email", e.target.value)} autoComplete="email" inputMode="email" required />
              <p className="text-xs text-muted-foreground">{t("register.email_hint")}</p>
            </div>
            <div className="space-y-1"><Label htmlFor="tel">{t("register.telephone")}</Label><Input id="tel" type="tel" value={form.telephone} onChange={(e) => update("telephone", e.target.value)} autoComplete="tel" inputMode="tel" /></div>
            <div className="space-y-1"><Label htmlFor="reg-username">{t("register.username")} *</Label><Input id="reg-username" value={form.username} onChange={(e) => update("username", e.target.value)} autoComplete="username" required /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="pwd">{t("register.password")} *</Label>
                <div className="relative">
                  <Input id="pwd" type={showPassword ? "text" : "password"} value={form.password} onChange={(e) => update("password", e.target.value)} autoComplete="new-password" required className="pe-10" />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-label={t("login.toggle_password_show")}>
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="pwd2">{t("register.confirm_password")} *</Label>
                <Input id="pwd2" type={showPassword ? "text" : "password"} value={form.confirmPassword} onChange={(e) => update("confirmPassword", e.target.value)} autoComplete="new-password" required
                  aria-invalid={!!form.confirmPassword && form.password !== form.confirmPassword} />
                {form.confirmPassword && form.password !== form.confirmPassword && (
                  <p className="text-xs text-destructive">{t("register.errors.passwords_dont_match")}</p>
                )}
                {form.confirmPassword && form.password === form.confirmPassword && !erreurMotDePasse(form.password) && (
                  <p className="flex items-center gap-1 text-xs text-primary"><Check className="h-3 w-3" />{t("register.passwords_match")}</p>
                )}
              </div>
            </div>
            {form.password && erreurMotDePasse(form.password) && (
              <p className="text-xs text-muted-foreground">{t(erreurMotDePasse(form.password) === "trop_court" ? "register.errors.password_too_short" : "register.errors.password_too_long")}</p>
            )}
          </section>

          {/* 3. Justificatifs */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 font-semibold text-foreground border-b border-border pb-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">3</span>
              {t("register.section_pieces")}
            </h2>
            {piecesError && <p className="text-sm text-destructive">{t("register.pieces_error")}</p>}
            {pieces.map((p) => {
              const code = pieceCode(p);
              const f = files[code];
              const accept = (p.typesAutorises || []).map((x) => ACCEPT[x]).filter(Boolean).join(",");
              return (
                <div key={code} className={`rounded-md border p-3 space-y-2 ${p.obligatoire ? "border-accent" : "border-border"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">{pieceLabel(p)}</span>
                    <Badge variant={p.obligatoire ? "default" : "secondary"}>{p.obligatoire ? t("register.obligatoire") : t("register.facultatif")}</Badge>
                  </div>
                  <label className="flex items-center gap-2 text-sm cursor-pointer text-primary hover:underline">
                    <Paperclip className="h-4 w-4" />
                    <span className="truncate">{f ? f.name : t("register.choose_file")}</span>
                    <input type="file" className="sr-only" accept={accept || undefined}
                      onChange={(e) => { void choisirFichier(p, e.target.files?.[0]); }} />
                  </label>
                  {fileErrors[code] && <p role="alert" className="text-xs text-destructive">{fileErrors[code]}</p>}
                  {!!p.typesAutorises?.length && <p className="text-xs text-muted-foreground">{t("register.formats", { formats: p.typesAutorises.join(", ") })}</p>}
                </div>
              );
            })}
          </section>

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 me-2 animate-spin" /> : <Send className="h-4 w-4 me-2 rtl:rotate-180" />}
            {loading ? t("register.submitting") : t("register.submit")}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            {t("register.have_account")}{" "}
            <Link to="/login" className="text-primary hover:underline font-medium">{t("register.login")}</Link>
          </p>
        </form>
      </div>
    </div>
  );
};

export default Register;
