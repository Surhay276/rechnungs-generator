-- 011_abo_bestand: Tarife, die vor Phase H von Hand in companies.plan gesetzt wurden, bleiben erhalten.
-- Ab Phase H berechnet server/abo/plan.js companies.plan aus Abo, Testphase und users.plan_manual
-- des Inhabers. Damit ein von Hand gesetztes Plus/Pro nicht beim ersten Neuberechnen verloren geht,
-- wird es hier einmalig als fester Tarif des Inhabers übernommen (höchster Tarif seiner Firmen).
UPDATE users u
   SET u.plan_manual = (
     SELECT CASE WHEN SUM(c.plan = 'pro') > 0 THEN 'pro' ELSE 'plus' END
       FROM companies c
      WHERE c.owner_user_id = u.id AND c.plan <> 'free')
 WHERE u.plan_manual IS NULL
   AND EXISTS (SELECT 1 FROM companies c2 WHERE c2.owner_user_id = u.id AND c2.plan <> 'free');
