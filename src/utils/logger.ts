export const DEBUG_LOGS = process.env.DEBUG_LOGS === 'true' || false;

export function warn(...args: any[]) {
  if (DEBUG_LOGS) {
    // eslint-disable-next-line no-console
    console.warn(...args);
  }
}

export function debug(...args: any[]) {
  if (DEBUG_LOGS) {
    // eslint-disable-next-line no-console
    console.debug(...args);
  }
}

const logger = { warn, debug };
export default logger;
