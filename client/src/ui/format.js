export const scopeName = (scope) => scope.split("/").pop();

export const formatDate = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
