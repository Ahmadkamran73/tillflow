import { describe, expect, it } from "vitest";
import { pollSeconds } from "@/lib/jobs/boss";

describe("pollSeconds", () => {
  it("keeps the fast default locally", () => {
    expect(pollSeconds({} as NodeJS.ProcessEnv)).toBeUndefined();
  });
  it("polls every 15 seconds on staging and production", () => {
    expect(pollSeconds({ NEXT_PUBLIC_APP_ENV: "staging" } as unknown as NodeJS.ProcessEnv)).toBe(
      15,
    );
    expect(pollSeconds({ NEXT_PUBLIC_APP_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toBe(
      15,
    );
  });
  it("lets JOBS_POLL_SECONDS override, ignoring bad values", () => {
    expect(pollSeconds({ JOBS_POLL_SECONDS: "60" } as unknown as NodeJS.ProcessEnv)).toBe(60);
    expect(
      pollSeconds({
        JOBS_POLL_SECONDS: "0.1",
        NEXT_PUBLIC_APP_ENV: "staging",
      } as unknown as NodeJS.ProcessEnv),
    ).toBe(15);
  });
});
