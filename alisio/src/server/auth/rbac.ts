import type { Role } from "@/generated/prisma/enums";

/**
 * RBAC: permissões derivam EXCLUSIVAMENTE do papel persistido no banco.
 */
export const PERMISSIONS = [
  "account:manage",
  "admin:access",
  "admin:dashboard",
  "admin:customers",
  "admin:customers.block",
  "admin:bookings",
  "admin:bookings.manage",
  "admin:catalog",
  "admin:promotions",
  "admin:finance",
  "admin:refunds",
  "admin:marketing",
  "admin:support",
  "admin:suppliers",
  "admin:settings",
  "admin:users.roles",
  "admin:audit",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const CUSTOMER: Permission[] = ["account:manage"];
const STAFF: Permission[] = [...CUSTOMER, "admin:access", "admin:dashboard"];

const MATRIX: Record<Role, Permission[]> = {
  CUSTOMER,
  SUPPORT: [...STAFF, "admin:customers", "admin:bookings", "admin:support"],
  OPERATIONS: [...STAFF, "admin:customers", "admin:bookings", "admin:bookings.manage", "admin:catalog", "admin:support", "admin:suppliers"],
  FINANCE: [...STAFF, "admin:bookings", "admin:finance", "admin:refunds", "admin:customers"],
  MARKETING: [...STAFF, "admin:promotions", "admin:marketing", "admin:catalog"],
  ADMIN: [...PERMISSIONS],
};

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = Object.fromEntries(
  Object.entries(MATRIX).map(([role, perms]) => [role, new Set(perms)]),
) as unknown as Record<Role, ReadonlySet<Permission>>;

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export const ROLE_LABELS: Record<Role, string> = {
  CUSTOMER: "Cliente",
  SUPPORT: "Atendimento",
  OPERATIONS: "Operações",
  FINANCE: "Financeiro",
  MARKETING: "Marketing",
  ADMIN: "Administrador",
};
