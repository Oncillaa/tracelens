// Fictional event stream. No records are taken from real systems.
const run = [
  [0, "info", "release", "Deployment window opened"],
  [4, "debug", "build", "Manifest read from local cache"],
  [9, "info", "release", "Container image staged"],
  [15, "info", "api", "Readiness probe passed"],
  [18, "info", "worker", "Queue consumer attached"],
  [26, "debug", "api", "Feature map loaded"],
  [31, "info", "worker", "Batch 01 accepted"],
  [34, "warn", "worker", "Queue lag exceeded 200 ms"],
  [36, "warn", "worker", "Retry scheduled for batch 02"],
  [37, "error", "cache", "Read deadline exceeded"],
  [38, "error", "worker", "Batch 02 paused: cache unavailable"],
  [39, "error", "api", "Readiness probe timed out"],
  [41, "warn", "release", "Rollout held at 20 percent"],
  [43, "debug", "cache", "Checking replica health"],
  [47, "info", "cache", "Replica promoted"],
  [54, "info", "worker", "Batch 02 resumed"],
  [61, "debug", "api", "Sample request traced"],
  [63, "info", "api", "Readiness probe passed"],
  [70, "info", "release", "Traffic restored"],
  [74, "info", "release", "Deployment window closed"],
];
export const demoText =
  run
    .map(([seconds, level, service, message], i) =>
      JSON.stringify({
        timestamp: new Date(
          Date.UTC(2026, 1, 18, 14, 32, seconds),
        ).toISOString(),
        level,
        service,
        message,
        ...(i === 16
          ? {
              request: {
                method: "GET",
                path: "/ready",
                authorization: "DEMO_VALUE_ONLY",
                email: "demo@example.invalid",
              },
            }
          : {}),
      }),
    )
    .join("\n") + "\n";
