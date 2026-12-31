import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { LoginResponse } from "@/lib/api";
import { endSession, SESSION_ENDED_EVENT } from "@/lib/session";

export type AppRole = "PRESIDENT" | "DGD" | "DGTCP" | "DGI" | "DGB" | "ADMIN_SI" | "AUTORITE_CONTRACTANTE" | "ENTREPRISE" | "AUTORITE_UPM" | "AUTORITE_UEP" | "SOUS_TRAITANT" | "COMMISSION_RELAIS";

// Permissions granulaires par rôle
const ROLE_PERMISSIONS_BASE: Record<AppRole, string[]> = {
  PRESIDENT: ["modification.view", "modification.president.queue.view", "modification.president.validate", "modification.president.reject", "transfert.president.validate", "transfert.president.reject", "mise_en_place.annuler", "mise_en_place.visa", "mise_en_place.rejet_temp", "mise_en_place.generer_certificat", "mise_en_place.valider_president", "convention.activate", "convention.update", "bailleur.update", "autorite.create", "autorite.update", "autorite.delete", "rattachement.validate", "parametre.manage"],
  DGI: ["convention.validate", "convention.reject", "transfert.dgi.visa", "mise_en_place.annuler", "mise_en_place.visa", "mise_en_place.rejet_temp", "utilisation.interieur.dgi.decision"],
  DGTCP: ["modification.view", "modification.dgtcp.queue.view", "modification.dgtcp.analyze", "modification.dgtcp.propose", "transfert.dgtcp.update", "mise_en_place.annuler", "mise_en_place.visa", "mise_en_place.rejet_temp", "mise_en_place.montants", "mise_en_place.dgtcp.validate", "mise_en_place.dgtcp.reject", "mise_en_place.ouvrir", "convention.activate", "utilisation.dgtcp.cloturer"],
  DGB: ["convention.validate", "convention.reject"],
  DGD: ["transfert.dgd.visa", "mise_en_place.visa", "mise_en_place.rejet_temp", "utilisation.douane.dgd.quittance.visa"],
  AUTORITE_CONTRACTANTE: ["modification.view", "modification.submit", "modification.document.upload", "convention.activate", "convention.update", "convention.annuler", "delegue.list", "delegue.update", "delegue.disable", "mise_en_place.annuler", "mise_en_place.creer", "mise_en_place.soumettre"],
  ENTREPRISE: ["modification.view", "modification.submit", "modification.document.upload", "transfert.submit", "transfert.annuler", "transfert.entreprise.rejet.repondre"],
  ADMIN_SI: ["modification.view", "modification.admin_override", "parametre.manage", "autorite.create", "autorite.update", "autorite.delete", "convention.update", "bailleur.update", "archive.import", "utilisation.admin_override"],
  AUTORITE_UPM: ["convention.activate", "convention.update", "convention.annuler"],
  AUTORITE_UEP: ["convention.activate", "convention.update", "convention.annuler"],
  SOUS_TRAITANT: [],
  COMMISSION_RELAIS: [
    "commission.relais.list.entreprises",
    "commission.relais.list.autorites",
    "commission.relais.impersonate.entreprise",
    "commission.relais.impersonate.autorite",
    "commission.relais.release",
  ],
};

// Repli (JWT sans permissions) :
// - `reporting.view` : tous les rôles sauf COMMISSION_RELAIS (non impersonant) ;
// - `feedback.submit` : tous sauf ADMIN_SI et COMMISSION_RELAIS ;
// - référentiels, valeurs de référence et satisfaction : ADMIN_SI et Président.
const ADMIN_EXTRA = ["reporting.reference.manage", "referentiel.secteur.manage", "feedback.enquete.manage", "feedback.dashboard.view"];
const ROLE_PERMISSIONS: Record<AppRole, string[]> = Object.fromEntries(
  Object.entries(ROLE_PERMISSIONS_BASE).map(([r, perms]) => {
    if (r === "COMMISSION_RELAIS") return [r, perms];
    const extra = [
      "reporting.view",
      // SeedRbac : création d'un représentant et d'un groupement.
      ...(["AUTORITE_CONTRACTANTE", "PRESIDENT"].includes(r) ? ["delegue.create"] : []),
      ...(["AUTORITE_CONTRACTANTE", "AUTORITE_UPM", "AUTORITE_UEP", "DGI", "ADMIN_SI", "PRESIDENT"].includes(r) ? ["groupement.create"] : []),
      // Reprise 2026 : rattacher les entités manquantes des crédits repris.
      ...(["DGTCP", "PRESIDENT", "ADMIN_SI"].includes(r) ? ["archive.rattacher"] : []),
      ...(r === "ADMIN_SI" ? [] : ["feedback.submit"]),
      ...(r === "ADMIN_SI" || r === "PRESIDENT" ? ADMIN_EXTRA : []),
    ];
    return [r, [...perms, ...extra]];
  }),
) as Record<AppRole, string[]>;

interface AuthUser {
  token: string;
  userId: number;
  username: string;
  /** Rôle effectif tel que vu par les contrôles métier (ex: ENTREPRISE en impersonation). */
  role: AppRole;
  /** Rôle natif du compte en base (utile pour COMMISSION_RELAIS qui change de role effectif). */
  nativeRole: AppRole;
  nomComplet: string;
  autoriteContractanteId?: number;
  entrepriseId?: number;
  permissions?: string[];
  /** True quand l'utilisateur agit en mode commission relais sur une autre entité. */
  impersonating?: boolean;
  actingEntrepriseId?: number;
  actingAutoriteContractanteId?: number;
  /** Libellé de la cible (rempli côté front lors du choix). */
  actingTargetLabel?: string;
}

interface AuthContextType {
  user: AuthUser | null;
  login: (data: LoginResponse) => void;
  /** Remplace le token courant après impersonate ou release. */
  applyImpersonation: (data: LoginResponse, targetLabel?: string) => void;
  logout: () => void;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isCommissionRelais: boolean;
  isImpersonating: boolean;
  hasRole: (roles: AppRole[]) => boolean;
  hasPermission: (permission: string) => boolean;
}

const ADMIN_ROLES: AppRole[] = ["PRESIDENT", "ADMIN_SI"];

/**
 * En prise de relais, l'entité du compte « commission_relais » est vide : l'entité
 * représentée (acting*) tient lieu d'entité du compte, comme le fait le serveur.
 * Hors relais, seules les entités du compte sont retenues.
 */
export function resolveEntityIds(input: {
  impersonating: boolean;
  autoriteContractanteId?: number;
  entrepriseId?: number;
  actingAutoriteContractanteId?: number;
  actingEntrepriseId?: number;
}): { autoriteContractanteId?: number; entrepriseId?: number } {
  if (!input.impersonating) {
    return { autoriteContractanteId: input.autoriteContractanteId, entrepriseId: input.entrepriseId };
  }
  return {
    autoriteContractanteId: input.actingAutoriteContractanteId ?? input.autoriteContractanteId,
    entrepriseId: input.actingEntrepriseId ?? input.entrepriseId,
  };
}

function getStoredUser(): AuthUser | null {
  try {
    const stored = localStorage.getItem("auth_user");
    if (stored) return JSON.parse(stored);
  } catch {
    localStorage.removeItem("auth_user");
    localStorage.removeItem("auth_token");
  }
  return null;
}

// Conserve la même instance de contexte lors du rechargement à chaud (évite « useAuth must be used within AuthProvider »).
const AuthContext: React.Context<AuthContextType | null> =
  ((globalThis as any).__authContext ??= createContext<AuthContextType | null>(null));

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthUser | null>(getStoredUser);

  const decodeJwt = (token: string): Record<string, unknown> | null => {
    try { return JSON.parse(atob(token.split(".")[1])); } catch { return null; }
  };

  const buildUser = (data: LoginResponse, previous?: AuthUser | null, targetLabel?: string): AuthUser => {
    const payload = decodeJwt(data.token) ?? {};
    let permissions = data.permissions;
    if (!permissions && Array.isArray((payload as any).permissions)) {
      permissions = (payload as any).permissions as string[];
    }
    const impersonating = Boolean((data as any).impersonating ?? (payload as any).impersonating);
    const actingEntrepriseId = (data as any).actingEntrepriseId ?? (payload as any).actingEntrepriseId;
    const actingAutoriteContractanteId = (data as any).actingAutoriteContractanteId ?? (payload as any).actingAutoriteContractanteId;
    // nativeRole: priority to existing native role (preserved across impersonations), else current role
    const nativeRole = (previous?.nativeRole as AppRole) || (data.role as AppRole);
    const entityIds = resolveEntityIds({
      impersonating,
      autoriteContractanteId: data.autoriteContractanteId,
      entrepriseId: data.entrepriseId,
      actingAutoriteContractanteId,
      actingEntrepriseId,
    });
    return {
      token: data.token,
      userId: data.userId,
      username: data.username,
      role: data.role as AppRole,
      nativeRole,
      nomComplet: data.nomComplet,
      autoriteContractanteId: entityIds.autoriteContractanteId,
      entrepriseId: entityIds.entrepriseId,
      permissions,
      impersonating,
      actingEntrepriseId,
      actingAutoriteContractanteId,
      actingTargetLabel: impersonating ? (targetLabel ?? previous?.actingTargetLabel) : undefined,
    };
  };

  const persist = (authUser: AuthUser) => {
    localStorage.setItem("auth_token", authUser.token);
    localStorage.setItem("auth_user", JSON.stringify(authUser));
    setUser(authUser);
  };

  const login = (data: LoginResponse) => {
    persist(buildUser(data, null));
  };

  const applyImpersonation = (data: LoginResponse, targetLabel?: string) => {
    persist(buildUser(data, user, targetLabel));
  };

  // Déconnexion volontaire : le serveur est prévenu (sans attente), la session
  // locale est effacée ; l'appelant gère la navigation.
  const logout = () => {
    endSession({ reason: "logout", redirect: false });
    setUser(null);
  };

  // Fin de session déclenchée ailleurs (401, mot de passe changé) : vider le contexte.
  useEffect(() => {
    const onEnded = () => setUser(null);
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
  }, []);

  const isAdmin = !!user && ADMIN_ROLES.includes(user.nativeRole ?? user.role);
  const isCommissionRelais = !!user && (user.nativeRole ?? user.role) === "COMMISSION_RELAIS";
  const isImpersonating = !!user?.impersonating;
  const hasRole = (roles: AppRole[]) => !!user && roles.includes(user.role);
  const hasPermission = (permission: string) => {
    if (!user) return false;
    // Prefer JWT permissions if available
    if (user.permissions && user.permissions.length > 0) {
      return user.permissions.includes(permission);
    }
    // Fallback to hardcoded role permissions
    const perms = ROLE_PERMISSIONS[user.role] || [];
    return perms.includes(permission);
  };

  return (
    <AuthContext.Provider value={{ user, login, applyImpersonation, logout, isAuthenticated: !!user, isAdmin, isCommissionRelais, isImpersonating, hasRole, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};
