resource "azurerm_storage_account" "func" {
  name                     = var.storage_account_name
  resource_group_name      = azurerm_resource_group.rg.name
  location                 = azurerm_resource_group.rg.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
}

resource "azurerm_storage_container" "deployments" {
  name                  = "deployments"
  storage_account_id    = azurerm_storage_account.func.id
  container_access_type = "private"
}

resource "azurerm_service_plan" "func" {
  name                = "asp-jit-api"
  resource_group_name = azurerm_resource_group.rg.name
  location            = azurerm_resource_group.rg.location
  os_type             = "Linux"
  sku_name            = "FC1"
}

data "azurerm_client_config" "current" {}

resource "azurerm_function_app_flex_consumption" "api" {
  name                = var.function_app_name
  resource_group_name = azurerm_resource_group.rg.name
  location            = azurerm_resource_group.rg.location
  service_plan_id     = azurerm_service_plan.func.id

  storage_container_type      = "blobContainer"
  storage_container_endpoint  = "${azurerm_storage_account.func.primary_blob_endpoint}${azurerm_storage_container.deployments.name}"
  storage_authentication_type = "StorageAccountConnectionString"
  storage_access_key          = azurerm_storage_account.func.primary_access_key

  runtime_name           = "node"
  runtime_version        = "22"
  maximum_instance_count = 40
  instance_memory_in_mb  = 2048

  identity {
    type = "SystemAssigned"
  }

  app_settings = {
    TENANT_ID                                     = data.azurerm_client_config.current.tenant_id
    API_CLIENT_ID                                 = var.api_client_id
    AzureWebJobsStorage                           = azurerm_storage_account.func.primary_connection_string
    PROTECTED_RESOURCE_GROUP_IDS                  = azurerm_resource_group.rg.id
    COSMOS_ENDPOINT                               = azurerm_cosmosdb_account.jit.endpoint
    ServiceBusConnection__fullyQualifiedNamespace = "${azurerm_servicebus_namespace.jit.name}.servicebus.windows.net"
    SERVICE_BUS_QUEUE_NAME                        = azurerm_servicebus_queue.access_requests.name
  }

  site_config {
    application_insights_connection_string = azurerm_application_insights.api.connection_string

    cors {
      allowed_origins = var.cors_allowed_origins
    }
  }
}

output "function_app_name" {
  value = azurerm_function_app_flex_consumption.api.name
}

output "function_app_hostname" {
  value = azurerm_function_app_flex_consumption.api.default_hostname
}
