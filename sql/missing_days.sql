-- Days in the last :days days where a channel has no rows at all.
-- Only checks channels that normally sell every day, so Faire is skipped.
WITH RECURSIVE calendar (day) AS (
  SELECT date(:today, '-' || (:days - 1) || ' days')
  UNION ALL
  SELECT date(day, '+1 day') FROM calendar WHERE day < :today
),
daily_channels AS (
  SELECT channel
  FROM sales
  GROUP BY channel
  HAVING COUNT(DISTINCT date) >= 0.97 * (julianday(MAX(date)) - julianday(MIN(date)) + 1)
)
SELECT daily_channels.channel, calendar.day
FROM daily_channels
CROSS JOIN calendar
LEFT JOIN sales ON sales.channel = daily_channels.channel AND sales.date = calendar.day
WHERE sales.date IS NULL
ORDER BY calendar.day;
