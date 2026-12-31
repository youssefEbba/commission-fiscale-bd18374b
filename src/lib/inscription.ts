/**
 * Règles de la demande d'inscription publique, contrôlées avant l'envoi pour un message clair.
 * Mêmes règles que le serveur (CreateDemandeRattachementRequest, DemandeRattachementService,
 * SignatureFichier) : le serveur reste juge, et son message s'affiche tel quel s'il refuse.
 */

export const MOT_DE_PASSE_MIN = 8;
export const MOT_DE_PASSE_MAX = 72;
/** 10 Mo par justificatif. */
export const TAILLE_MAX_JUSTIFICATIF = 10 * 1024 * 1024;

export type ErreurMotDePasse = "trop_court" | "trop_long" | null;

export const erreurMotDePasse = (mdp: string): ErreurMotDePasse =>
  mdp.length < MOT_DE_PASSE_MIN ? "trop_court" : mdp.length > MOT_DE_PASSE_MAX ? "trop_long" : null;

/** Nouvelle entreprise : le NIF la relie à ses crédits d'impôt, il est obligatoire. */
export const nifManquant = (typeEntite: string | null, entiteNouvelle: boolean, nif: string) =>
  entiteNouvelle && typeEntite === "ENTREPRISE" && !nif.trim();

type TypeFichier = "PDF" | "IMAGE" | "WORD" | "EXCEL";

const TYPE_PAR_EXTENSION: Record<string, TypeFichier> = {
  pdf: "PDF", png: "IMAGE", jpg: "IMAGE", jpeg: "IMAGE", gif: "IMAGE", bmp: "IMAGE", webp: "IMAGE",
  doc: "WORD", docx: "WORD", xls: "EXCEL", xlsx: "EXCEL",
};

const extension = (nom: string) => (nom.includes(".") ? nom.slice(nom.lastIndexOf(".") + 1).toLowerCase() : "");

/** Le contenu (premiers octets) est bien celui que l'extension annonce : un fichier renommé est refusé. */
export function signatureReconnue(nom: string, tete: Uint8Array): boolean {
  const debut = Array.from(tete, (b) => String.fromCharCode(b)).join("");
  switch (extension(nom)) {
    case "pdf": return debut.includes("%PDF-"); // quelques octets tolérés avant l'en-tête
    case "png": return debut.startsWith("\u0089PNG");
    case "jpg": case "jpeg": return debut.startsWith("\u00FF\u00D8\u00FF");
    case "gif": return debut.startsWith("GIF8");
    case "bmp": return debut.startsWith("BM");
    case "webp": return debut.startsWith("RIFF") && debut.startsWith("WEBP", 8);
    case "docx": case "xlsx": return debut.startsWith("PK");
    case "doc": case "xls": return debut.startsWith("\u00D0\u00CF\u0011\u00E0");
    default: return false;
  }
}

async function lireTete(file: File): Promise<Uint8Array> {
  const morceau = file.slice(0, 1024);
  if (typeof morceau.arrayBuffer === "function") return new Uint8Array(await morceau.arrayBuffer());
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(morceau);
  });
}

export type ErreurJustificatif = "format" | "taille" | "contenu";

/** Contrôle d'un justificatif : format attendu par la pièce, 10 Mo au plus, contenu conforme à l'extension. */
export async function controlerJustificatif(file: File, typesAutorises?: readonly string[] | null): Promise<ErreurJustificatif | null> {
  const type = TYPE_PAR_EXTENSION[extension(file.name)];
  if (!type || (typesAutorises?.length && !typesAutorises.includes(type))) return "format";
  if (file.size > TAILLE_MAX_JUSTIFICATIF) return "taille";
  try {
    return signatureReconnue(file.name, await lireTete(file)) ? null : "contenu";
  } catch {
    return "contenu";
  }
}
