-- Units in the last 7 days and in the 28 days before that, per product and channel.
SELECT products.sku, products.name, channels.channel,
       COALESCE(SUM(CASE WHEN sales.date > date(:today, '-7 days') THEN units END), 0) AS units_now,
       COALESCE(SUM(CASE WHEN sales.date <= date(:today, '-7 days') THEN units END), 0) AS units_before
FROM products
CROSS JOIN (SELECT DISTINCT channel FROM sales) AS channels
LEFT JOIN sales ON sales.sku = products.sku AND sales.channel = channels.channel
  AND sales.date > date(:today, '-35 days')
GROUP BY products.sku, channels.channel;
