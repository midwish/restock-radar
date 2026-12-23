-- Revenue and units per week and channel, for the last :weeks weeks.
-- 'weekday 0' moves to Sunday, and '-6 days' moves back to that week's Monday.
WITH weekly AS (
  SELECT date(date, 'weekday 0', '-6 days') AS week,
         channel,
         SUM(units) AS units,
         SUM(revenue) AS revenue
  FROM sales
  GROUP BY week, channel
)
SELECT week, channel, units, ROUND(revenue, 2) AS revenue
FROM weekly
WHERE week > date(:today, 'weekday 0', '-6 days', '-' || (:weeks * 7) || ' days')
ORDER BY week, channel;
