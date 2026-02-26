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

        const nextDate = new Date(date);
        nextDate.setDate(nextDate.getDate() + 1);
        const pad = (n) => n.toString().padStart(2, '0');
        const formattedNextDate = `${nextDate.getFullYear()}-${pad(nextDate.getMonth() + 1)}-${pad(nextDate.getDate())}`;

        const query = `SELECT ts, wh_imp 
                       FROM ht_blp 
                       WHERE scno = $1 AND ts::date IN ($2,$3)
                       ORDER BY ts ASC;`;

        const result = await pool.query(query, [scno, date, formattedNextDate]);
        const rows = result.rows;

        if (rows.length === 0) {
            return res.status(404).json({ message: 'No readings found for the given date' });
        }

        const whMap = new Map();
        for (const row of rows) {
            const formattedTs = formatLocalTS(row.ts);
            whMap.set(formattedTs, row.wh_imp);
        }

        const hourlyConsumption = [];
        for (let hour = 0; hour < 24; hour++) {
            const halfHourKey = `${date} ${pad(hour)}:30:00`;
            let nextHourKey;

            if (hour === 23) {
                nextHourKey = `${formattedNextDate} 00:00:00`;
            } else {
                nextHourKey = `${date} ${pad(hour + 1)}:00:00`;
            }

            const val1 = whMap.get(halfHourKey);
            const val2 = whMap.get(nextHourKey);

            const v1 = val1 ?? 0;
            const v2 = val2 ?? 0;

            if (val1 !== undefined || val2 !== undefined) {
                hourlyConsumption.push({
                    hour: `${pad(hour)}:00`,
                    consumption: v1 + v2,
                });
            }
        }

        if (hourlyConsumption.length === 0) {
            return res.status(404).json({ message: 'No hourly consumption data available' });
        }

        const high = hourlyConsumption.reduce((a, b) =>
            b.consumption > a.consumption ? b : a
        );

        const low = hourlyConsumption.reduce((a, b) =>
            b.consumption < a.consumption ? b : a
        );

        const totalConsumption = hourlyConsumption.reduce(
            (sum, entry) => sum + entry.consumption,
            0
        );

        const avgConsumption = totalConsumption / hourlyConsumption.length;

        // --- Convert Wh → kWh for the outputs ---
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
