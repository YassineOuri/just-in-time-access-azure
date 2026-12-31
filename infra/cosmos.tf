resource "azurerm_cosmosdb_account" "jit" {
  name                         = var.cosmos_account_name
  resource_group_name          = azurerm_resource_group.rg.name
  location                     = azurerm_resource_group.rg.location
  offer_type                   = "Standard"
  kind                         = "GlobalDocumentDB"
  local_authentication_enabled = false
  free_tier_enabled            = true

  consistency_policy {
    consistency_level = "Session"
  }

  geo_location {
    location          = azurerm_resource_group.rg.location
    failover_priority = 0
  }
}

resource "azurerm_cosmosdb_sql_database" "jit" {
  name                = "jit"
  resource_group_name = azurerm_resource_group.rg.name
  account_name        = azurerm_cosmosdb_account.jit.name
  throughput          = 1000
}

resource "azurerm_cosmosdb_sql_container" "requests" {
  name                = "requests"
  resource_group_name = azurerm_resource_group.rg.name
  account_name        = azurerm_cosmosdb_account.jit.name
  database_name       = azurerm_cosmosdb_sql_database.jit.name
  partition_key_paths = ["/requesterId"]
}
