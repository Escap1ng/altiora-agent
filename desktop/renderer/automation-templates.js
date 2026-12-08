export const AUTOMATION_TEMPLATES = [
  { key: "onlineLog", cron: "0 1 * * *", allow: [] },
  { key: "security", cron: "0 10 * * 1", allow: [] },
  { key: "hotspots", cron: "0 9 */3 * *", allow: [] },
  { key: "branches", cron: "0 16 1 * *", allow: [] },
  { key: "lunch", cron: "30 12 * * 1-5", allow: [] },
  { key: "competitor", cron: "0 10 * * 1", allow: [] },
  { key: "sync", cron: "0 9 * * *", allow: [] },
  { key: "inspect", cron: "30 8 * * *", allow: [] },
];