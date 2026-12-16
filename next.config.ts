import type { NextConfig } from "next";

const config: NextConfig = {
  // topics.txt is read at run time, so it has to ship with both server functions.
  outputFileTracingIncludes: {
    "/api/cron": ["./topics.txt"],
    "/": ["./topics.txt"],
  },
};

export default config;
