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
        const pad = (n) => n.toString().padStart(2, '0');

        const result = await pool.query(`
            SELECT scno, short_name, ts, wh_imp
            FROM ht_blp_combined
            ORDER BY scno, ts ASC;
        `);

        const rows = result.rows;
        if (rows.length === 0) {
            return res.status(404).json({ message: 'No consumers found' });
        }

        const consumerMap = new Map();
        for (const row of rows) {
            const key = row.scno;
            if (!consumerMap.has(key)) {
                consumerMap.set(key, { scno: row.scno, short_name: row.short_name, readings: [] });
            }
            consumerMap.get(key).readings.push(row);
        }

        const percentIncreaseList = [];
        const percentDecreaseList = [];

        for (const consumer of consumerMap.values()) {
            const { readings } = consumer;

            const dailyHourlyMap = new Map();
            for (const row of readings) {
                const d = new Date(row.ts);
                const dateKey = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
                const hour = d.getHours();

                if (!dailyHourlyMap.has(dateKey)) dailyHourlyMap.set(dateKey, new Map());
                dailyHourlyMap.get(dateKey).set(hour, row.wh_imp);
            }

            const hourlySums = Array(24).fill(0);
            const hourlyCounts = Array(24).fill(0);

            for (const [date, hoursMap] of dailyHourlyMap.entries()) {
                for (let hr = 0; hr < 24; hr++) {
                    if (hoursMap.has(hr)) {
                        hourlySums[hr] += hoursMap.get(hr);
                        hourlyCounts[hr] += 1;
                    }
                }
            }

            const hourlyAverages = hourlySums.map((sum, hr) => {
                const count = hourlyCounts[hr];
                return count > 0 ? parseFloat((sum / count).toFixed(2)) : 0;
            });

            const overallAvg = hourlyAverages.reduce((sum, val) => sum + val, 0) / 24;
            if (overallAvg === 0) continue;

            const high = Math.max(...hourlyAverages);
            const low = Math.min(...hourlyAverages);

            const percentIncrease = ((high - overallAvg) / overallAvg) * 100;
            const percentDecrease = ((overallAvg - low) / overallAvg) * 100;

            if (!isNaN(percentIncrease)) percentIncreaseList.push(percentIncrease);
            if (!isNaN(percentDecrease)) percentDecreaseList.push(percentDecrease);
        }

        const increaseBuckets = {
            "0%-25%": 0,
            "25%-50%": 0,
            "50%-100%": 0,
            "100%-150%": 0,
            "150%_and_above": 0
        };

        const decreaseBuckets = {
            "0%-20%": 0,
            "20%-40%": 0,
            "40%-60%": 0,
            "60%-80%": 0,
            "80%-100%": 0
        };

        percentIncreaseList.forEach(p => {
            if (p <= 25) increaseBuckets["0%-25%"]++;
            else if (p <= 50) increaseBuckets["25%-50%"]++;
            else if (p <= 100) increaseBuckets["50%-100%"]++;
            else if (p <= 150) increaseBuckets["100%-150%"]++;
            else increaseBuckets["150%_and_above"]++;
        });

        percentDecreaseList.forEach(p => {
            if (p <= 20) decreaseBuckets["0%-20%"]++;
            else if (p <= 40) decreaseBuckets["20%-40%"]++;
            else if (p <= 60) decreaseBuckets["40%-60%"]++;
            else if (p <= 80) decreaseBuckets["60%-80%"]++;
            else decreaseBuckets["80%-100%"]++;
        });

        return res.json({
            percent_increase_from_avg: increaseBuckets,
            percent_decrease_from_avg: decreaseBuckets
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal Server Error' });
    }
});

module.exports = router;
