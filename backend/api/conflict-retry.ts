// DynamoDB cancels a transaction with `TransactionConflict` when another request touches
// one of its items at the same moment; nothing it held is written. The api's
// transactions (accounts-store.ts `atomic` and `countOnce`, dynamo-store.ts
// `keepShare`) try such a one again, CONFLICT_TRIES times in all, waiting a random
// moment that doubles each time (up to 25, 50, 100, 200 ms), and then give the last
// error to their caller. `attempt` builds and sends the transaction afresh each time,
// so a condition on the clock is read again.
export const CONFLICT_TRIES = 5;

export const conflicted = (error: any) =>
  Boolean(
    error?.CancellationReasons?.some(
      (r: { Code: string }) => r?.Code === "TransactionConflict",
    ),
  );

const jitter = (n: number) =>
  new Promise((resolve) => setTimeout(resolve, Math.random() * 25 * 2 ** n));

export async function retryConflicts(
  attempt: (...args: any[]) => any,
  { wait = jitter }: { wait?: (...args: any[]) => any } = {},
) {
  for (let n = 0; ; n++)
    try {
      return await attempt();
    } catch (error) {
      if (n < CONFLICT_TRIES - 1 && conflicted(error)) {
        await wait(n);
        continue;
      }
      throw error;
    }
}
