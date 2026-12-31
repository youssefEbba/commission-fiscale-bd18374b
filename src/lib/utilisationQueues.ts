/**
 * Files rapides de la liste des utilisations — mêmes dossiers que la main courante.
 * « Dossiers à contrôler » (DGTCP) : TVA « Demandée » ou « À recontrôler », douane « Chèque saisi ».
 * Circuit « Trésor » (note du 23/12/2026) : la douane n'arrive à la DGTCP qu'une fois le bulletin
 * validé par la Douane (« En vérification ») ; avant, elle est dans la file « À valider » de la DGD.
 * La TVA validée par la DGTCP attend le visa de la DGI (file « À viser »).
 */
export interface UtilisationQueueItem {
  type?: string | null;
  statut?: string | null;
  circuitTresor?: boolean | null;
}

const attente = (u: UtilisationQueueItem) => u.statut === "DEMANDEE" || u.statut === "A_RECONTROLER";

export const isUtilisationAControler = (u: UtilisationQueueItem): boolean =>
  (u.type === "TVA_INTERIEURE" && attente(u)) ||
  (u.type === "DOUANIER" && u.circuitTresor === true && u.statut === "EN_VERIFICATION") ||
  (u.type === "DOUANIER" && u.statut === "CHEQUE_SAISI");

/** Circuit « Trésor », DGD : bulletins à valider (dépôt, ou retour après un rejet temporaire résolu). */
export const isUtilisationAValiderDgd = (u: UtilisationQueueItem): boolean =>
  u.type === "DOUANIER" && u.circuitTresor === true && attente(u);

/** Circuit « Trésor », DGI : liquidations de TVA à viser. */
export const isUtilisationAViserDgi = (u: UtilisationQueueItem): boolean =>
  u.type === "TVA_INTERIEURE" && u.circuitTresor === true && u.statut === "VALIDEE";
