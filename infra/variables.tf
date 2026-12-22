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
