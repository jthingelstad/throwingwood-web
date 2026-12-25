import { analyzeReport } from "./report.ts";

self.onmessage = ({ data }: { data?: any }) => {
  try {
    self.postMessage({ report: analyzeReport(data) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
