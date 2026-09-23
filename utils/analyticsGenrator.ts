import { Model } from "mongoose";

interface MonthData {
  month: string;
  count: number;
  startDate: Date;
  endDate: Date;
}

// Only ever calls countDocuments(), so the document shape is irrelevant --
// accepting Model<any> avoids coupling this to every model's exact
// Document/_id typing (which differs, e.g. IUser's string _id vs the
// mongoose default ObjectId).
export async function generateLast12MonthsData(
  model: Model<any>
): Promise<MonthData[]> {
  const last12Months: MonthData[] = [];
  const currentDate = new Date();

  for (let i = 11; i >= 0; i--) {
    const startDate = new Date(Date.UTC(currentDate.getFullYear(), currentDate.getMonth() - i, 1));
    const endDate = new Date(Date.UTC(currentDate.getFullYear(), currentDate.getMonth() - i + 1, 0));
    endDate.setUTCHours(23, 59, 59, 999); // Ensure it captures the entire month

    last12Months.push({
      month: startDate.toLocaleDateString("default", { month: "short", year: "numeric" }),
      count: 0,
      startDate,
      endDate
    });
  }

  // Fetch counts in parallel
  const counts = await Promise.all(
    last12Months.map(({ startDate, endDate }) =>
      model.countDocuments({ createdAt: { $gte: startDate, $lt: endDate } })
    )
  );

  last12Months.forEach((entry, index) => (entry.count = counts[index]));

  return last12Months;
}

export type AnalyticsRange =
  | "this_week"
  | "this_month"
  | "last_3_months"
  | "last_6_months"
  | "last_year"
  | "last_3_years"
  | "last_5_years";

interface RangeBucket {
  name: string;
  count: number;
}

// Buckets are grouped by day for short ranges (week/month), by month for
// mid ranges (3/6/12 months), and by year for multi-year ranges -- daily
// buckets over 3+ years would be thousands of near-empty bars.
export async function generateAnalyticsDataByRange(
  model: Model<any>,
  range: AnalyticsRange = "last_year"
): Promise<RangeBucket[]> {
  const now = new Date();
  const buckets: { name: string; startDate: Date; endDate: Date }[] = [];

  const pushDayBuckets = (days: number) => {
    for (let i = days - 1; i >= 0; i--) {
      const startDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      const endDate = new Date(startDate);
      endDate.setUTCHours(23, 59, 59, 999);
      buckets.push({
        name: startDate.toLocaleDateString("default", { month: "short", day: "numeric" }),
        startDate,
        endDate,
      });
    }
  };

  const pushMonthBuckets = (months: number) => {
    for (let i = months - 1; i >= 0; i--) {
      const startDate = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i, 1));
      const endDate = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i + 1, 0));
      endDate.setUTCHours(23, 59, 59, 999);
      buckets.push({
        name: startDate.toLocaleDateString("default", { month: "short", year: "numeric" }),
        startDate,
        endDate,
      });
    }
  };

  const pushYearBuckets = (years: number) => {
    for (let i = years - 1; i >= 0; i--) {
      const year = now.getFullYear() - i;
      buckets.push({
        name: String(year),
        startDate: new Date(Date.UTC(year, 0, 1)),
        endDate: new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999)),
      });
    }
  };

  switch (range) {
    case "this_week":
      pushDayBuckets(7);
      break;
    case "this_month":
      pushDayBuckets(now.getDate());
      break;
    case "last_3_months":
      pushMonthBuckets(3);
      break;
    case "last_6_months":
      pushMonthBuckets(6);
      break;
    case "last_3_years":
      pushYearBuckets(3);
      break;
    case "last_5_years":
      pushYearBuckets(5);
      break;
    case "last_year":
    default:
      pushMonthBuckets(12);
      break;
  }

  const counts = await Promise.all(
    buckets.map(({ startDate, endDate }) =>
      model.countDocuments({ createdAt: { $gte: startDate, $lte: endDate } })
    )
  );

  return buckets.map((bucket, index) => ({ name: bucket.name, count: counts[index] }));
}
