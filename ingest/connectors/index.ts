import type { Connector } from "../types";
import { openagenda } from "./openagenda";
import { osmPlaces } from "./osm-places";
import { parisOpenData } from "./paris-opendata";
import { ticketmaster } from "./ticketmaster";
import { WEB_CONNECTORS } from "./web-events";

// Ajouter une source : créer un fichier qui exporte un Connector, puis l'ajouter ici.
// Ordre = priorité de fusion (la première source qui crée un événement fixe son titre).
// Les zones (villes) viennent de la table `cities`, créées à la demande par l'appli.
// Eventbrite et Facebook (Apify + Claude, payants) débranchés le 14/12 sur décision de Manassé : pas de dépense pour le moment.
// Le code reste dans ./eventbrite et ./facebook ; pour les rebrancher, les rajouter ici et remettre APIFY_TOKEN et ANTHROPIC_API_KEY.
export const CONNECTORS: Connector[] = [parisOpenData, openagenda, ticketmaster, ...WEB_CONNECTORS];

/** Lieux permanents : rafraîchis moins souvent (tous les PLACES_REFRESH_DAYS jours). */
export const PLACE_CONNECTORS: Connector[] = [osmPlaces];
export const PLACES_REFRESH_DAYS = 7;
