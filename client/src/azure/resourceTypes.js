const TYPE_LABELS = {
  "microsoft.web/sites": "App Service",
  "microsoft.web/serverfarms": "App Service plan",
  "microsoft.web/staticsites": "Static Web App",
  "microsoft.web/connections": "API connection",
  "microsoft.storage/storageaccounts": "Storage account",
  "microsoft.keyvault/vaults": "Key Vault",
  "microsoft.sql/servers": "SQL server",
  "microsoft.sql/servers/databases": "SQL database",
  "microsoft.dbforpostgresql/flexibleservers": "PostgreSQL flexible server",
  "microsoft.dbformysql/flexibleservers": "MySQL flexible server",
  "microsoft.documentdb/databaseaccounts": "Cosmos DB account",
  "microsoft.cache/redis": "Azure Cache for Redis",
  "microsoft.compute/virtualmachines": "Virtual machine",
  "microsoft.compute/virtualmachinescalesets": "VM scale set",
  "microsoft.compute/disks": "Managed disk",
  "microsoft.compute/snapshots": "Disk snapshot",
  "microsoft.compute/availabilitysets": "Availability set",
  "microsoft.network/virtualnetworks": "Virtual network",
  "microsoft.network/networkinterfaces": "Network interface",
  "microsoft.network/networksecuritygroups": "Network security group",
  "microsoft.network/publicipaddresses": "Public IP address",
  "microsoft.network/loadbalancers": "Load balancer",
  "microsoft.network/applicationgateways": "Application gateway",
  "microsoft.network/privateendpoints": "Private endpoint",
  "microsoft.network/privatednszones": "Private DNS zone",
  "microsoft.network/dnszones": "DNS zone",
  "microsoft.network/bastionhosts": "Bastion",
  "microsoft.network/azurefirewalls": "Firewall",
  "microsoft.network/frontdoors": "Front Door (classic)",
  "microsoft.cdn/profiles": "Front Door / CDN profile",
  "microsoft.containerservice/managedclusters": "Kubernetes service (AKS)",
  "microsoft.containerregistry/registries": "Container registry",
  "microsoft.app/containerapps": "Container App",
  "microsoft.app/managedenvironments": "Container Apps environment",
  "microsoft.containerinstance/containergroups": "Container instance",
  "microsoft.servicebus/namespaces": "Service Bus namespace",
  "microsoft.eventhub/namespaces": "Event Hubs namespace",
  "microsoft.eventgrid/topics": "Event Grid topic",
  "microsoft.eventgrid/systemtopics": "Event Grid system topic",
  "microsoft.logic/workflows": "Logic App",
  "microsoft.apimanagement/service": "API Management",
  "microsoft.insights/components": "Application Insights",
  "microsoft.insights/actiongroups": "Action group",
  "microsoft.insights/metricalerts": "Metric alert",
  "microsoft.alertsmanagement/smartdetectoralertrules": "Smart detector alert",
  "microsoft.operationalinsights/workspaces": "Log Analytics workspace",
  "microsoft.managedidentity/userassignedidentities": "Managed identity",
  "microsoft.cognitiveservices/accounts": "Azure AI services",
  "microsoft.search/searchservices": "AI Search",
  "microsoft.datafactory/factories": "Data Factory",
  "microsoft.automation/automationaccounts": "Automation account",
  "microsoft.recoveryservices/vaults": "Recovery Services vault",
  "microsoft.signalrservice/signalr": "SignalR",
  "microsoft.portal/dashboards": "Dashboard",
};

const SITE_KINDS = [
  ["workflowapp", "Logic App (Standard)"],
  ["functionapp", "Function App"],
  ["app", "Web App"],
];

function fallbackLabel(type) {
  return type
    .split("/")
    .pop()
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
}

export function resourceTypeLabel(type, kind = "") {
  const key = type.toLowerCase();
  if (key === "microsoft.web/sites") {
    const kinds = kind.toLowerCase().split(",");
    const match = SITE_KINDS.find(([value]) => kinds.includes(value));
    if (match) return match[1];
  }
  return TYPE_LABELS[key] ?? fallbackLabel(type);
}
