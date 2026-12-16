// ================================
// Configuration centralisée des URLs API
// ================================

const NGROK_ORIGIN = "https://stateless-dryadic-marylouise.ngrok-free.dev";

/** En `npm run dev`, le proxy Vite relaie /api et /ws vers le backend local. */
const localDev = import.meta.env.DEV;

/** Backend principal (Spring Boot) */
export const API_BASE = localDev ? "/api" : `${NGROK_ORIGIN}/api`;

/**
 * WebSocket backend (URL absolue exigée par le constructeur WebSocket). En développement, le /ws du
 * serveur Vite qui sert la page, quel que soit son port (5173, ou le suivant si 5173 est pris).
 */
export const wsDeveloppement = (loc: Pick<Location, "protocol" | "host">) =>
  `${loc.protocol === "https:" ? "wss" : "ws"}://${loc.host}/ws`;
export const WS_BASE = localDev && typeof window !== "undefined"
  ? wsDeveloppement(window.location)
  : `${NGROK_ORIGIN.replace(/^https/, "wss")}/ws`;

/**
 * Service IA (Python / FastAPI) : son adresse se règle à l'installation, par VITE_AI_SERVICE_URL.
 * Sans valeur, le service est réputé absent : la page « Simulation » et son menu sont masqués, et le
 * dépôt d'une demande ne l'appelle pas. L'adresse « http://localhost:3000 », autrefois écrite ici en
 * dur, visait l'ordinateur de l'utilisateur : la simulation ne pouvait marcher que chez le développeur.
 */
export const AI_SERVICE_BASE: string = String(import.meta.env.VITE_AI_SERVICE_URL ?? "").trim().replace(/\/+$/, "");
export const AI_SERVICE_ACTIF = AI_SERVICE_BASE !== "";

/** Headers communs pour ngrok */
export const NGROK_HEADERS = {
  "ngrok-skip-browser-warning": "true",
} as const;
