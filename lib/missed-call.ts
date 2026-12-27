import type { Business } from "./types";

/**
 * Never Miss a Call: the flow, with the phone company left out. No provider account exists and none may be opened
 * without Anthony, so provider() is always null and nothing is ever called or texted.
 * To switch it on: connect a provider here, send `text` from the business's own number, and allow "calls" in canGoLive.
 */
export type PhoneProvider = { sendText(to: string, body: string): Promise<void> };
export const provider = (): PhoneProvider | null => null;

export function missedCallPlan(b: Pick<Business, "name">) {
  return {
    text: `Hi, this is ${b.name}. Sorry we missed you. How can we help? Reply here and we'll get right back to you.`,
    steps: ["Someone calls and nobody can pick up.", "They get this text right away.", "What they write back lands with the owner, with their number.", "The owner answers. If they do nothing, they get one reminder."],
    ready: provider() !== null,
  };
}
