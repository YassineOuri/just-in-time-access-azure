export async function armResponse(context, load) {
  try {
    return { jsonBody: await load() };
  } catch (e) {
    if (e.statusCode === 403 || e.statusCode === 404) {
      context.warn(`Azure Resource Manager ${e.statusCode}: ${e.message}`);
      return { status: 404, jsonBody: { error: "not_found" } };
    }
    context.error(`Azure Resource Manager call failed: ${e.message}`);
    return { status: 502, jsonBody: { error: "azure_unavailable" } };
  }
}
