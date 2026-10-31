-- Correction manuelle d'un statut (lieu fermé, fiche erronée) : la collecte ne l'écrase plus.
alter table events add column status_lock event_status;

-- Musée d'histoire de Ouidah : fermé pour travaux, OpenStreetMap ne le signale pas (retour client du 28/10/2026).
-- `cancelled` le retire de search_events, donc de la liste et du plan.
update events
set status_lock = 'cancelled', status = 'cancelled'
where id = 'c5938d6c-a358-4888-98cf-81fffb2f9181';
