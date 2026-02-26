const express = require("express");
const pool = require("./dbpg.js");
const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT scno, consumer, "group", "desc", value
      FROM cons_var
      ORDER BY scno;
    `);

    const rows = result.rows;
    if (rows.length === 0) {
      return res.status(404).json({ message: "No data found" });
    }

    const consumerMap = new Map();

    for (const row of rows) {
      const { scno, consumer, group, desc, value } = row;

      if (!consumerMap.has(scno)) {
        consumerMap.set(scno, {
          Consumer: consumer,
          SCNO: scno,
          high: {},
          low: {},
          average: {}
        });
      }

      const obj = consumerMap.get(scno);

      const numericDescs = [
        "avg_consumption",
        "percent_increase_from_avg",
        "percent_decrease_from_avg",
        "consumption"
      ];

      const parsedValue = numericDescs.includes(desc)
        ? parseFloat(value)
        : value;

      if (group === "high") {
        obj.high[desc] = parsedValue;
      } else if (group === "low") {
        obj.low[desc] = parsedValue;
      } else if (group === "average") {
        obj.average[desc] = parsedValue;
      }
    }

    const finalResponse = Array.from(consumerMap.values()).map(c => ({
      Consumer: c.Consumer,
      SCNO: c.SCNO,
      high: c.high && Object.keys(c.high).length ? c.high : null,
      low: c.low && Object.keys(c.low).length ? c.low : null,
      average: c.average && Object.keys(c.average).length ? c.average : null
    }));

    return res.json(finalResponse);

  } catch (err) {
    console.error("Error fetching consumer variations:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
