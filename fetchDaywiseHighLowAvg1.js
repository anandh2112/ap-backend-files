const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalTS(ts) {
    const d = new Date(ts);
    const pad = (n) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

router.get('/', async (req, res) => {
    try {
        const { scno, date } = req.query;
        if (!scno || !date) {
            return res.status(400).json({ message: 'Missing scno or date' });
        }

        const query = `SELECT ts, wh_imp
                       FROM ht_blp_combined
                       WHERE scno = $1 AND ts::date = $2
                       ORDER BY ts ASC;`;

        const result = await pool.query(query, [scno, date]);
        const rows = result.rows;

        if (rows.length === 0) {
            return res.status(404).json({ message: 'No readings found for the given date' });
        }

        const whMap = new Map();
        for (const row of rows) {
            const formattedTs = formatLocalTS(row.ts);
            whMap.set(formattedTs, row.wh_imp);
        }

        const pad = (n) => n.toString().padStart(2, '0');
        const hourlyConsumption = [];

        for (let hour = 0; hour < 24; hour++) {
            const key = `${date} ${pad(hour)}:00:00`;
            const val = whMap.get(key);

            if (val !== undefined) {
                hourlyConsumption.push({
                    hour: `${pad(hour)}:00`,
                    consumption: val,
                });
            }
        }

        if (hourlyConsumption.length === 0) {
            return res.status(404).json({ message: 'No hourly consumption data available' });
        }

        const high = hourlyConsumption.reduce((a, b) => b.consumption > a.consumption ? b : a);
        const low = hourlyConsumption.reduce((a, b) => b.consumption < a.consumption ? b : a);
        const totalConsumption = hourlyConsumption.reduce((sum, entry) => sum + entry.consumption, 0);
        const avgConsumption = totalConsumption / hourlyConsumption.length;

        const highKWh = high.consumption / 1000;
        const lowKWh = low.consumption / 1000;
        const avgKWh = avgConsumption / 1000;

        const percentIncrease = ((high.consumption - avgConsumption) / avgConsumption) * 100;
        const percentDecrease = ((avgConsumption - low.consumption) / avgConsumption) * 100;

        const response = {
            high: {
                hour: high.hour,
                consumption: parseFloat(highKWh.toFixed(2)),
                percent_increase_from_avg: parseFloat(percentIncrease.toFixed(2))
            },
            low: {
                hour: low.hour,
                consumption: parseFloat(lowKWh.toFixed(2)),
                percent_decrease_from_avg: parseFloat(percentDecrease.toFixed(2))
            },
            average: {
                consumption: parseFloat(avgKWh.toFixed(2))
            }
        };

        return res.json(response);
    } catch (error) {
        console.error('Error calculating high/low/avg:', error);
        res.status(500).json({ message: 'Internal Server Error' });
    }
});

module.exports = router;
