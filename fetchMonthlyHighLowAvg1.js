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

        const pad = (n) => n.toString().padStart(2, '0');

        const targetDate = new Date(date);
        const dateList = [];
        for (let i = 29; i >= 0; i--) {
            const d = new Date(targetDate);
            d.setDate(d.getDate() - i);
            dateList.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
        }

        const placeholders = dateList.map((_, i) => `$${i + 2}`).join(',');
        const query = `
            SELECT ts, wh_imp
            FROM ht_blp_combined
            WHERE scno = $1
              AND ts::date IN (${placeholders})
            ORDER BY ts ASC;
        `;

        const result = await pool.query(query, [scno, ...dateList]);
        const rows = result.rows;

        if (rows.length === 0) {
            return res.status(404).json({ message: 'No readings found for the given date range' });
        }

        const whMap = new Map();
        for (const row of rows) {
            const formattedTs = formatLocalTS(row.ts);
            whMap.set(formattedTs, row.wh_imp);
        }

        const monthlyHourlySums = new Map();

        for (const day of dateList) {
            for (let hour = 0; hour < 24; hour++) {
                const tsKey = `${day} ${pad(hour)}:00:00`;
                const val = whMap.get(tsKey) ?? 0;

                const existing = monthlyHourlySums.get(hour) || 0;
                monthlyHourlySums.set(hour, existing + val);
            }
        }

        const hourlyArray = [];
        for (let hour = 0; hour < 24; hour++) {
            hourlyArray.push({
                hour: `${pad(hour)}:00`,
                consumption: monthlyHourlySums.get(hour) || 0,
            });
        }

        if (hourlyArray.length === 0) {
            return res.status(404).json({ message: 'No hourly data found for the month' });
        }

        const high = hourlyArray.reduce((a, b) => (b.consumption > a.consumption ? b : a));
        const low = hourlyArray.reduce((a, b) => (b.consumption < a.consumption ? b : a));

        const totalConsumption = hourlyArray.reduce((sum, e) => sum + e.consumption, 0);
        const avgConsumption = totalConsumption / hourlyArray.length;

        const highKWh = high.consumption / 1000;
        const lowKWh = low.consumption / 1000;
        const avgKWh = avgConsumption / 1000;

        const percentIncrease = ((high.consumption - avgConsumption) / avgConsumption) * 100;
        const percentDecrease = ((avgConsumption - low.consumption) / avgConsumption) * 100;

        const response = {
            high: {
                hour: high.hour,
                consumption: parseFloat(highKWh.toFixed(2)),
                percent_increase_from_avg: parseFloat(percentIncrease.toFixed(2)),
            },
            low: {
                hour: low.hour,
                consumption: parseFloat(lowKWh.toFixed(2)), 
                percent_decrease_from_avg: parseFloat(percentDecrease.toFixed(2)),
            },
            average: {
                consumption: parseFloat(avgKWh.toFixed(2)), 
            },
        };

        return res.json(response);

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal Server Error' });
    }
});

module.exports = router;
