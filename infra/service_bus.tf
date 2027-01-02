resource "azurerm_servicebus_namespace" "jit" {
  name                = var.service_bus_namespace_name
  location            = azurerm_resource_group.rg.location
  resource_group_name = azurerm_resource_group.rg.name
  sku                 = "Basic"
  local_auth_enabled  = false
}

resource "azurerm_servicebus_queue" "access_requests" {
  name                                 = var.service_bus_queue_name
  namespace_id                         = azurerm_servicebus_namespace.jit.id
  max_delivery_count                   = 10
  dead_lettering_on_message_expiration = true
}
