-- Ad spend and ad sales per product and channel in the last :days days.
SELECT ads.channel, ads.sku, products.name, products.price, products.unit_cost,
       ROUND(SUM(spend), 2) AS spend,
       SUM(clicks) AS clicks,
       ROUND(SUM(ad_sales), 2) AS ad_sales
FROM ads
JOIN products ON products.sku = ads.sku
WHERE date > date(:today, '-' || :days || ' days') AND date <= :today
GROUP BY ads.channel, ads.sku
ORDER BY spend DESC;
