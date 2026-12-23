-- Units sold per product per day, all channels together.
SELECT date, sku, SUM(units) AS units
FROM sales
GROUP BY date, sku
ORDER BY date, sku;
