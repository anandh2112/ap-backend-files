const pool = require('./dbpg.js');
const moment = require('moment');

function getTariffBucket(hour) {
  if ((hour >= 6 && hour < 10) || (hour >= 18 && hour < 22)) return 'Peak';
  if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 'Off-Peak';
  return 'Normal';
}

async function computeTODRatios() {
  try {
    console.log("Fetching data from ht_blp...");
    const res = await pool.query(`
      SELECT scno AS consumer_id, ts, wh_imp 
      FROM ht_blp 
      WHERE wh_imp IS NOT NULL
    `);

    const rows = res.rows;
    console.log(`Fetched ${rows.length} rows`);

    const consumers = {};

    rows.forEach(row => {
      const { consumer_id, ts, wh_imp } = row;

      // Convert Wh to kWh
      const kWh = (Number(wh_imp) || 0) / 1000;

      // Adjust timestamp back by 30 minutes
      const adjustedTime = moment(ts).subtract(30, 'minutes');
      const hour = adjustedTime.hour();

      const bucket = getTariffBucket(hour);

      if (!consumers[consumer_id]) {
        consumers[consumer_id] = { Peak: 0, Normal: 0, 'Off-Peak': 0 };
      }

      consumers[consumer_id][bucket] += kWh;
    });

    console.log("\nConsumer-wise TOD Consumption (in kWh):");
    console.log("-----------------------------------------------------------");
    console.log("Consumer_ID | Peak(kWh) | Normal(kWh) | Off-Peak(kWh) | Ratio (Peak:Normal:OffPeak)");
    console.log("-----------------------------------------------------------");

    for (const [id, data] of Object.entries(consumers)) {
      const peak = data.Peak.toFixed(2);
      const normal = data.Normal.toFixed(2);
      const offpeak = data['Off-Peak'].toFixed(2);

      console.log(`${id} | ${peak} | ${normal} | ${offpeak} | ${peak}:${normal}:${offpeak}`);
    }

    await pool.end();
    console.log("\n✅ Done!");
  } catch (err) {
    console.error("❌ Error:", err);
  }
}

computeTODRatios();

