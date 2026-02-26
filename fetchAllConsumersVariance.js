const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function getHighCategory(percentIncrease) {
    if (percentIncrease < 25) return "very_low";
    if (percentIncrease < 50) return "low";
    if (percentIncrease < 100) return "medium";
    if (percentIncrease < 150) return "high";
    return "very_high";
}

function getLowCategory(percentDecrease) {
    if (percentDecrease < 20) return "very_low";
    if (percentDecrease < 40) return "low";
    if (percentDecrease < 60) return "medium";
    if (percentDecrease < 80) return "high";
    return "very_high";
}

router.get('/', async (req, res) => {
    try {

        const result = await pool.query(`
            SELECT scno, ts, avg
            FROM var_all
            ORDER BY scno, ts ASC;
        `);

        const rows = result.rows;

        if (rows.length === 0) {
            return res.status(404).json({ message: 'No consumers found' });
        }

        const consumerMap = new Map();

        // Group by consumer
        for (const row of rows) {
            if (!consumerMap.has(row.scno)) {
                consumerMap.set(row.scno, []);
            }
            consumerMap.get(row.scno).push(row);
        }

        const categoryCount = {
            high_category: { very_low: 0, low: 0, medium: 0, high: 0, very_high: 0 },
            low_category: { very_low: 0, low: 0, medium: 0, high: 0, very_high: 0 }
        };

        for (const [scno, readings] of consumerMap.entries()) {

            const hourlyValues = [];

            for (const row of readings) {
                hourlyValues.push(Number(row.avg));
            }

            if (hourlyValues.length === 0) continue;

            const overallAvg =
                hourlyValues.reduce((a, b) => a + b, 0) / hourlyValues.length;

            if (overallAvg === 0) continue;

            const high = Math.max(...hourlyValues);
            const low = Math.min(...hourlyValues);

            const percentIncrease =
                ((high - overallAvg) / overallAvg) * 100;

            const percentDecrease =
                ((overallAvg - low) / overallAvg) * 100;

            const highCategory = getHighCategory(percentIncrease);
            const lowCategory = getLowCategory(percentDecrease);

            categoryCount.high_category[highCategory]++;
            categoryCount.low_category[lowCategory]++;
        }

        return res.json(categoryCount);

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal Server Error' });
    }
});

module.exports = router;
