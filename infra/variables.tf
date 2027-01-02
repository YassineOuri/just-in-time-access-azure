variable "subscription_id" {
  type        = string
  description = "Subscription where the infrastructure is created"
}

variable "tenant_id" {
  type        = string
  description = "Entra ID tenant (TENANT_ID app setting)"
}

variable "api_client_id" {
  type        = string
  description = "Application (client) ID of the just-in-time-api registration (API_CLIENT_ID app setting)"
}

variable "resource_group_name" {
  type    = string
  default = "just-in-time-access-rg"
}

variable "location" {
  type    = string
  default = "France Central"
}

variable "function_app_name" {
  type        = string
  default     = "func-jit-api"
  description = "Globally unique; the API is served at https://<name>.azurewebsites.net"
}

variable "storage_account_name" {
  type        = string
  default     = "stjit"
  description = "Globally unique, 3-24 lowercase letters and digits"
}

variable "cors_allowed_origins" {
  type        = list(string)
  default     = ["http://localhost:5173"]
  description = "Origins (scheme://host[:port], no path, no trailing slash) allowed to call the API from a browser"
}

variable "requestable_subscription_ids" {
  type        = list(string)
  description = "Subscriptions users can request access to; the API identity gets Reader and conditional RBAC Administrator on each"
}

variable "cosmos_account_name" {
  type        = string
  default     = "cosmos-jit"
  description = "Globally unique, 3-44 lowercase letters, digits and hyphens; the endpoint is https://<name>.documents.azure.com"
}

variable "service_bus_namespace_name" {
  type        = string
  default     = "sb-jit"
  description = "Globally unique, 6-50 letters, digits and hyphens, starting with a letter and not ending with a hyphen; the host is <name>.servicebus.windows.net"
}

variable "service_bus_queue_name" {
  type        = string
  default     = "jit-requests"
  description = "Queue the API publishes new requests to; the notification function reads its name from the SERVICE_BUS_QUEUE_NAME app setting"
}
