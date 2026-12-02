import { payloads, type EventType, type Role } from "./domain";

const sellerActions = new Set<EventType>([
  "sale",
  "payment",
  "receipt",
  "return",
  "bread_count",
  "damage",
]);

const bakeryPages = new Set(["batches", "inventory", "reports", "receipts"]);

export function canRecord(role: Role, type: EventType) {
  if (role === "seller") return sellerActions.has(type);
  if (type === "resolution") return role === "owner";
  return type !== "return";
}

export function canAccessPage(role: Role, route: string) {
  const page = route.replace(/^\//, "").split(/[?#]/, 1)[0];
  if (page === "admin") return role === "owner";
  if (bakeryPages.has(page)) return role !== "seller";
  return !Object.hasOwn(payloads, page) || canRecord(role, page as EventType);
}
