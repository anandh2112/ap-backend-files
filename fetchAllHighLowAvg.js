const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalTS(ts) {
    const d = new Date(ts);
    const pad = (n) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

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
        const pad = (n) => n.toString().padStart(2, '0');

        const result = await pool.query(`
            SELECT scno, short_name, ts, wh_imp
            FROM ht_blp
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

        const finalResponse = [];

        for (const consumer of consumerMap.values()) {
            const { scno, short_name, readings } = consumer;

            const whMap = new Map();
            for (const row of readings) {
                const formattedTs = formatLocalTS(row.ts);
                whMap.set(formattedTs, row.wh_imp);
            }

            const dateSet = new Set(readings.map(r => {
                const d = new Date(r.ts);
                return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
            }));
            const dateList = Array.from(dateSet);
            const totalDays = dateList.length;

            const allHourlySums = new Map();

            for (const day of dateList) {
                for (let hour = 0; hour < 24; hour++) {
                    const halfHourKey = `${day} ${pad(hour)}:30:00`;
                    let nextHourKey;

                    const dayIndex = dateList.indexOf(day);
                    if (hour === 23) {
                        if (dayIndex === dateList.length - 1) continue;
                        const nextDay = dateList[dayIndex + 1];
                        nextHourKey = `${nextDay} 00:00:00`;
                    } else {
                        nextHourKey = `${day} ${pad(hour + 1)}:00:00`;
                    }

                    const val1 = whMap.get(halfHourKey);
                    const val2 = whMap.get(nextHourKey);
                    const v1 = val1 ?? 0;
                    const v2 = val2 ?? 0;

                    if (val1 !== undefined || val2 !== undefined) {
                        const existing = allHourlySums.get(hour) || 0;
                        allHourlySums.set(hour, existing + (v1 + v2));
                    }
                }
            }

            const hourlyAverages = [];
            for (let hour = 0; hour < 24; hour++) {
                const total = allHourlySums.get(hour) || 0;
                const avg = total / totalDays;
                hourlyAverages.push({
                    hour: `${pad(hour)}:00`,
                    avg_consumption: parseFloat(avg.toFixed(2))
                });
            }

            const totalOfHourlyAverages = hourlyAverages.reduce((sum, e) => sum + e.avg_consumption, 0);
            const overallHourlyAvg = totalOfHourlyAverages / 24;

            const high = hourlyAverages.reduce((a, b) => (b.avg_consumption > a.avg_consumption ? b : a));
            const low = hourlyAverages.reduce((a, b) => (b.avg_consumption < a.avg_consumption ? b : a));

            const percentIncrease = ((high.avg_consumption - overallHourlyAvg) / overallHourlyAvg) * 100;
            const percentDecrease = ((overallHourlyAvg - low.avg_consumption) / overallHourlyAvg) * 100;

            const avgConsumptionKWh = parseFloat((overallHourlyAvg / 1000).toFixed(2));

            if (avgConsumptionKWh === 0) {
                finalResponse.push({
                    Consumer: short_name,
                    SCNO: scno,
                    high: null,
                    low: null,
                    average: null
                });
                continue;
            }

            finalResponse.push({
                Consumer: short_name,
                SCNO: scno,
                high: {
                    hour: high.hour,
                    avg_consumption: parseFloat((high.avg_consumption / 1000).toFixed(2)),
                    percent_increase_from_avg: parseFloat(percentIncrease.toFixed(2)),
                    category: getHighCategory(percentIncrease)
                },
                low: {
                    hour: low.hour,
                    avg_consumption: parseFloat((low.avg_consumption / 1000).toFixed(2)),
                    percent_decrease_from_avg: parseFloat(percentDecrease.toFixed(2)),
                    category: getLowCategory(percentDecrease)
                },
                average: {
                    consumption: avgConsumptionKWh
                }
            });
        }

        return res.json(finalResponse);

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal Server Error' });
    }
});

module.exports = router;
