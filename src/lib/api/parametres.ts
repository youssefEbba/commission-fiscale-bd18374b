import { apiFetch } from "./client";
import type { ParametreDto, ParametresPublics } from "./reporting";
export const parametrePublicApi = {
  get: () => apiFetch<ParametresPublics>("/public/parametres", { noAuth: true, skipAuthRedirect: true }),
};

export const parametreApi = {
  list: () => apiFetch<ParametreDto[]>("/parametres"),
  update: (cle: string, valeur: string) =>
    apiFetch<ParametreDto>(`/parametres/${encodeURIComponent(cle)}`, { method: "PUT", body: { valeur } }),
};

/** Un texte de document réécrit par la Commission ; une clé absente = texte d'origine. */
export interface TexteDocumentDto {
  cle: string;
  valeur: string;
  dateModification?: string | null;
  modifiePar?: string | null;
}

/** Longueur maximale d'un texte de document (contrôlée aussi par le serveur). */
export const TEXTE_DOCUMENT_MAX = 2000;

export const texteDocumentApi = {
  list: () => apiFetch<TexteDocumentDto[]>("/textes-documents"),
  update: (cle: string, valeur: string) =>
    apiFetch<TexteDocumentDto>(`/textes-documents/${encodeURIComponent(cle)}`, { method: "PUT", body: { valeur } }),
  retablir: (cle: string) =>
    apiFetch<void>(`/textes-documents/${encodeURIComponent(cle)}`, { method: "DELETE" }),
};
