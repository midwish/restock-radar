-- Rank products by units in the last 28 days and show how the rank moved.
WITH periods AS (
  SELECT sku,
         CASE WHEN date > date(:today, '-28 days') THEN 2 ELSE 1 END AS period,
         SUM(units) AS units,
         SUM(revenue) AS revenue
  FROM sales
  WHERE date > date(:today, '-56 days')
  GROUP BY sku, period
),
ranked AS (
  SELECT sku, period, units, revenue,
         RANK() OVER (PARTITION BY period ORDER BY units DESC) AS place
  FROM periods
),
compared AS (
  SELECT *,
         LAG(place) OVER (PARTITION BY sku ORDER BY period) AS place_before,
         LAG(units) OVER (PARTITION BY sku ORDER BY period) AS units_before
  FROM ranked
)
SELECT compared.sku, products.name, units, units_before, ROUND(revenue, 2) AS revenue, place, place_before
FROM compared
JOIN products ON products.sku = compared.sku
WHERE period = 2
ORDER BY place, compared.sku;
