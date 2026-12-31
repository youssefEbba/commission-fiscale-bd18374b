import type { AppRole } from "@/contexts/AuthContext";

/**
 * Réclamation sur une demande de correction (P2) : la DGTCP seule l'accepte ou la rejette
 * (note de service du 23/12/2026). Le Président détient encore la permission mais reçoit un 403.
 */
export const peutTraiterReclamation = (hasRole: (roles: AppRole[]) => boolean): boolean => hasRole(["DGTCP"]);
