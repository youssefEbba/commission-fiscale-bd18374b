/**
 * Files rapides de la liste des utilisations — mêmes dossiers que la main courante.
 * « Dossiers à contrôler » (DGTCP) : TVA « Demandée » ou « À recontrôler », douane « Chèque saisi ».
 * Circuit « Trésor » : la douane « Demandée » ou « À recontrôler » aussi, la DGTCP l'instruisant seule.
 */
export interface UtilisationQueueItem {
  type?: string | null;
  statut?: string | null;
  circuitTresor?: boolean | null;
}

export const isUtilisationAControler = (u: UtilisationQueueItem): boolean =>
  ((u.type === "TVA_INTERIEURE" || (u.type === "DOUANIER" && u.circuitTresor === true))
    && (u.statut === "DEMANDEE" || u.statut === "A_RECONTROLER")) ||
  (u.type === "DOUANIER" && u.statut === "CHEQUE_SAISI");
