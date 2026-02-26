const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

router.get('/', async (req, res) => {
    try {
        const query = `
            WITH aggregated AS (
                SELECT
                    scno,
                    CASE
                        WHEN EXTRACT(HOUR FROM ts) BETWEEN 6 AND 9
                          OR EXTRACT(HOUR FROM ts) BETWEEN 18 AND 21 THEN 'Peak'
                        WHEN EXTRACT(HOUR FROM ts) BETWEEN 0 AND 5
                          OR EXTRACT(HOUR FROM ts) BETWEEN 10 AND 14 THEN 'Off-Peak'
                        ELSE 'Normal'
                    END AS tariff_bucket,
                    SUM(wh_imp) AS total_wh
                FROM ht_blp_combined
                GROUP BY scno, tariff_bucket
            ),
            ranked AS (
                SELECT scno, tariff_bucket, total_wh,
                       ROW_NUMBER() OVER (PARTITION BY scno ORDER BY total_wh DESC) AS rnk
                FROM aggregated
            )
            SELECT tariff_bucket, COUNT(*) AS consumer_count
            FROM ranked
            WHERE rnk = 1
            GROUP BY tariff_bucket;
        `;

        const result = await pool.query(query);
        const rows = result.rows;

        const tariffCounts = { 'Peak': 0, 'Off-Peak': 0, 'Normal': 0 };
        let totalConsumers = 0;

        for (const row of rows) {
            const bucket = row.tariff_bucket;
            const count = parseInt(row.consumer_count, 10);
            tariffCounts[bucket] = count;
            totalConsumers += count;
        }

        const tariffPercentages = {};
        for (const [bucket, count] of Object.entries(tariffCounts)) {
            tariffPercentages[bucket] = totalConsumers > 0
                ? ((count / totalConsumers) * 100).toFixed(2) + '%'
                : '0.00%';
        }

        return res.json({
            TotalConsumers: totalConsumers,
            HighConsumptionTariffCounts: tariffCounts,
            HighConsumptionTariffPercentages: tariffPercentages
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal Server Error' });
    }
});

module.exports = router;
