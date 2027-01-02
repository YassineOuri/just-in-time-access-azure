data "azurerm_subscription" "requestable" {
  for_each        = toset(var.requestable_subscription_ids)
  subscription_id = each.value
}

resource "azurerm_role_assignment" "api_reader" {
  for_each             = data.azurerm_subscription.requestable
  scope                = each.value.id
  role_definition_name = "Reader"
  principal_id         = azurerm_function_app_flex_consumption.api.identity[0].principal_id
}

locals {
  jit_assignable_role_ids = [
    "acdd72a7-3385-48ef-bd42-f606fba81ae7",
    "de139f84-1756-47ae-9be6-808fbbe84772",
    "b24988ac-6180-42a0-ab88-20f7382dd24c",
  ]
  jit_role_id_set = join(", ", local.jit_assignable_role_ids)
}

resource "azurerm_role_assignment" "api_rbac_admin" {
  for_each             = data.azurerm_subscription.requestable
  scope                = each.value.id
  role_definition_name = "Role Based Access Control Administrator"
  principal_id         = azurerm_function_app_flex_consumption.api.identity[0].principal_id
  condition_version    = "2.0"
  condition            = <<-EOT
    (
     (
      !(ActionMatches{'Microsoft.Authorization/roleAssignments/write'})
     )
     OR
     (
      @Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${local.jit_role_id_set}}
      AND
      @Request[Microsoft.Authorization/roleAssignments:PrincipalType] ForAnyOfAnyValues:StringEqualsIgnoreCase {'User'}
     )
    )
    AND
    (
     (
      !(ActionMatches{'Microsoft.Authorization/roleAssignments/delete'})
     )
     OR
     (
      @Resource[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${local.jit_role_id_set}}
      AND
      @Resource[Microsoft.Authorization/roleAssignments:PrincipalType] ForAnyOfAnyValues:StringEqualsIgnoreCase {'User'}
     )
    )
  EOT
}

resource "azurerm_cosmosdb_sql_role_assignment" "api_data_contributor" {
  resource_group_name = azurerm_resource_group.rg.name
  account_name        = azurerm_cosmosdb_account.jit.name
  role_definition_id  = "${azurerm_cosmosdb_account.jit.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002"
  principal_id        = azurerm_function_app_flex_consumption.api.identity[0].principal_id
  scope               = azurerm_cosmosdb_account.jit.id
}

resource "azurerm_role_assignment" "api_service_bus_sender" {
  scope                = azurerm_servicebus_queue.access_requests.id
  role_definition_name = "Azure Service Bus Data Sender"
  principal_id         = azurerm_function_app_flex_consumption.api.identity[0].principal_id
}

resource "azurerm_role_assignment" "api_service_bus_receiver" {
  scope                = azurerm_servicebus_queue.access_requests.id
  role_definition_name = "Azure Service Bus Data Receiver"
  principal_id         = azurerm_function_app_flex_consumption.api.identity[0].principal_id
}
