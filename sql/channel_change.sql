-- Last 7 days compared with the 7 days before, per channel.
SELECT channel,
       ROUND(SUM(CASE WHEN date > date(:today, '-7 days') THEN revenue ELSE 0 END), 2) AS revenue_now,
       ROUND(SUM(CASE WHEN date <= date(:today, '-7 days') THEN revenue ELSE 0 END), 2) AS revenue_before,
       SUM(CASE WHEN date > date(:today, '-7 days') THEN units ELSE 0 END) AS units_now,
       SUM(CASE WHEN date <= date(:today, '-7 days') THEN units ELSE 0 END) AS units_before
FROM sales
WHERE date > date(:today, '-14 days')
GROUP BY channel
ORDER BY revenue_now DESC;
