export const ASSIGNABLE_ROLES = [
  { id: "acdd72a7-3385-48ef-bd42-f606fba81ae7", name: "Reader", maxHours: 8 },
  { id: "de139f84-1756-47ae-9be6-808fbbe84772", name: "Website Contributor", maxHours: 4 },
  { id: "b24988ac-6180-42a0-ab88-20f7382dd24c", name: "Contributor", maxHours: 4 },
];

export function findAssignableRole(roleId) {
  if (typeof roleId !== "string") return undefined;
  return ASSIGNABLE_ROLES.find((role) => role.id === roleId.toLowerCase());
}
