// Per-card state owned by the Bot. Host adapters must check private delivery
// separately and validate their own protocol before creating an actor's slot.
import { planForm } from "./planner.ts";

export type Policy = { scope: string; requesterOnly?: string };
export type Member = { scope: string; actor: string; authorized: boolean };
const lifetime = 15 * 60 * 1000;

function identity(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= 256;
}

export async function botForm<Draft extends object>(definition: unknown, policy: Policy) {
  const { scope, requesterOnly } = policy;
  if (
    Object.keys(policy).some((key) => key !== "scope" && key !== "requesterOnly") ||
    !identity(scope) ||
    (requesterOnly !== undefined && !identity(requesterOnly))
  ) throw new Error("Invalid Bot form policy");
  const form = await planForm(definition);
  // A consumed slot remains unavailable even if the public card is reopened.
  const slots = new Map<string, Draft | null>();
  const expires = Date.now() + lifetime;
  let closed = false;
  function close() {
    closed = true;
    slots.clear();
    clearTimeout(timer);
  }
  const timer = setTimeout(close, lifetime);
  timer.unref();

  function draftFor(member: Member, start?: () => Draft): Draft | undefined {
    if (closed || Date.now() >= expires) {
      close();
      return;
    }
    const { actor } = member;
    if (member.authorized !== true || member.scope !== scope || !identity(actor)) return;
    if (requesterOnly && requesterOnly !== actor) return;
    if (!slots.has(actor) && start && slots.size < 100) slots.set(actor, start());
    return slots.get(actor) ?? undefined;
  }
  return {
    form, draftFor, close,
    cancel(actor: string) { slots.delete(actor); },
    consume(actor: string) { slots.set(actor, null); },
  };
}
